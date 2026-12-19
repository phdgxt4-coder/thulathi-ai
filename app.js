import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, collection, query, orderBy, limit,
  onSnapshot, addDoc, updateDoc, deleteDoc, getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js";
import { faceSVG } from "./faces.js";
import {
  PROVIDERS, DEFAULT_PERSONAS, providerById, personaSystemPrompt, buildMessages,
  COORDINATOR_PROMPT, parseCoordinator, ask, threadToText, extractNote, memoryBlock,
  parseTools, searchWeb, toolResultText, TOOL_HELP
} from "./logic.js?v=6";

/* ================= أدوات صغيرة ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

function inlineMd(s){
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, "<code>$1</code>");
  t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  t = t.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<i>$2</i>");
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  return t;
}

function mdText(chunk){
  const lines = chunk.split("\n");
  let html = "", list = null;
  const closeList = () => { if(list){ html += "</" + list + ">"; list = null; } };
  for(const rawLine of lines){
    const line = rawLine.replace(/\s+$/, "");
    if(!line.trim()){ closeList(); continue; }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if(h){ closeList(); const lvl = Math.min(h[1].length + 2, 6); html += "<h" + lvl + ">" + inlineMd(h[2]) + "</h" + lvl + ">"; continue; }
    if(/^(-{3,}|\*{3,})$/.test(line.trim())){ closeList(); html += "<hr>"; continue; }
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    if(ul){ if(list !== "ul"){ closeList(); html += "<ul>"; list = "ul"; } html += "<li>" + inlineMd(ul[1]) + "</li>"; continue; }
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if(ol){ if(list !== "ol"){ closeList(); html += "<ol>"; list = "ol"; } html += "<li>" + inlineMd(ol[1]) + "</li>"; continue; }
    const q = line.match(/^\s*>\s?(.*)$/);
    if(q){ closeList(); html += "<blockquote>" + inlineMd(q[1]) + "</blockquote>"; continue; }
    closeList();
    html += "<p>" + inlineMd(line) + "</p>";
  }
  closeList();
  return html;
}

function mdToHtml(raw){
  const blocks = String(raw || "").split(/```/);
  let out = "";
  for(let i = 0; i < blocks.length; i++){
    if(i % 2 === 1){
      const body = blocks[i].replace(/^\n/, "");
      const nl = body.indexOf("\n");
      const lang = nl > -1 ? body.slice(0, nl).trim() : "";
      const code = nl > -1 ? body.slice(nl + 1) : body;
      out += '<div class="codeblock"><div class="cb-head"><span>' + esc(lang || "code") +
        '</span><button class="cb-copy" type="button">نسخ</button></div><pre><code>' +
        esc(code.replace(/\n$/, "")) + "</code></pre></div>";
    }else{
      out += mdText(blocks[i]);
    }
  }
  return out;
}

let toastTimer = null;
function toast(msg){
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

function status(msg){
  const el = $("status");
  if(!msg){ el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.textContent = msg;
}

/* ================= الإعدادات على الجهاز ================= */
const LS = "thulathi.v1";
let settings = { provider: "zynex", keys: {}, models: {}, customBase: "" };
try{
  const saved = JSON.parse(localStorage.getItem(LS) || "null");
  if(saved && typeof saved === "object") settings = Object.assign(settings, saved);
}catch(e){}
function saveSettings(){ localStorage.setItem(LS, JSON.stringify(settings)); }
function currentProvider(){ return providerById(settings.provider); }
function currentKey(){ return String(settings.keys[settings.provider] || "").trim(); }
function currentModel(){
  return String(settings.models[settings.provider] || "").trim() || currentProvider().model || "";
}
function currentBase(){
  const p = currentProvider();
  return p.custom ? String(settings.customBase || "").trim() : p.base;
}

/* ================= Firebase ================= */
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let uid = null;
let me = null;
let personas = [];
let roomCfg = { mode: "auto", who: ["max"] };
let allowedProviders = [];
let msgs = [];
let notes = [];
let unsubNotes = null;
let drafts = [];
let unsubMsgs = null;
let busy = false;
let authMode = "in";

/* ================= الدخول ================= */
const AUTH_ERRORS = {
  "auth/invalid-email": "البريد مش مكتوب صح.",
  "auth/missing-password": "اكتب كلمة السر.",
  "auth/weak-password": "كلمة السر ضعيفة، ٦ حروف على الأقل.",
  "auth/email-already-in-use": "البريد ده معمول بيه حساب قبل كده. دوس «دخول».",
  "auth/invalid-credential": "البريد أو كلمة السر مش صح.",
  "auth/wrong-password": "كلمة السر مش صح.",
  "auth/user-not-found": "مفيش حساب بالبريد ده.",
  "auth/too-many-requests": "محاولات كتير. استنى شوية وجرب تاني.",
  "auth/network-request-failed": "النت قطع. جرب تاني.",
  "auth/operation-not-allowed": "تسجيل الدخول بالبريد مش مفعّل في المشروع.",
  "auth/unauthorized-domain": "الدومين ده مش مسموح في إعدادات Firebase Auth."
};
function authError(e){
  return AUTH_ERRORS[(e && e.code) || ""] || ((e && e.message) || "حصل خطأ.");
}

document.querySelectorAll(".seg-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    authMode = btn.dataset.mode;
    document.querySelectorAll(".seg-btn").forEach(b => b.classList.toggle("on", b === btn));
    $("authBtn").textContent = authMode === "in" ? "ادخل" : "إنشاء حساب";
    $("pass").autocomplete = authMode === "in" ? "current-password" : "new-password";
    $("authErr").textContent = "";
  });
});

$("authForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  const email = $("email").value.trim();
  const pass = $("pass").value;
  $("authBtn").disabled = true;
  $("authErr").textContent = "";
  try{
    if(authMode === "in"){
      await signInWithEmailAndPassword(auth, email, pass);
    }else{
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await setDoc(doc(db, "users", cred.user.uid), {
        email: email, role: "user", disabled: false, createdAt: Date.now()
      });
    }
  }catch(e){
    $("authErr").textContent = authError(e);
  }finally{
    $("authBtn").disabled = false;
  }
});

$("logoutBtn").addEventListener("click", () => { closeSheets(); signOut(auth); });

onAuthStateChanged(auth, async user => {
  if(!user){
    uid = null; me = null; personas = []; msgs = []; drafts = [];
    if(unsubMsgs){ unsubMsgs(); unsubMsgs = null; }
    if(unsubNotes){ unsubNotes(); unsubNotes = null; }
    notes = [];
    $("appView").hidden = true;
    $("authView").hidden = false;
    return;
  }
  uid = user.uid;
  try{
    let snap = await getDoc(doc(db, "users", uid));
    if(!snap.exists()){
      await setDoc(doc(db, "users", uid), {
        email: user.email || "", role: "user", disabled: false, createdAt: Date.now()
      });
      snap = await getDoc(doc(db, "users", uid));
    }
    me = snap.data() || {};
  }catch(e){
    $("authView").hidden = false;
    $("appView").hidden = true;
    $("authErr").textContent = "مش قادر أقرا حسابك: " + ((e && e.message) || "خطأ") + " — تأكد إن قواعد Firestore اتنشرت.";
    return;
  }
  if(me.disabled === true){
    $("authView").hidden = false;
    $("appView").hidden = true;
    $("authErr").textContent = "حسابك متوقف. كلم الأدمن.";
    await signOut(auth);
    return;
  }
  $("authView").hidden = true;
  $("appView").hidden = false;
  await boot();
});

/* ================= تحميل الغرفة ================= */
async function boot(){
  $("whoLine").innerHTML = esc(me.email || "") +
    ' <span class="badge' + (me.role === "admin" ? " admin" : "") + '">' +
    (me.role === "admin" ? "أدمن" : "مستخدم") + "</span><br>المعرّف: " + esc(uid);
  $("adminRow").hidden = me.role !== "admin";

  await loadPersonas();
  await loadConfig();
  watchThread();
  watchMemory();
}

async function loadPersonas(){
  try{
    const snap = await getDocs(query(collection(db, "personas"), orderBy("order")));
    personas = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  }catch(e){
    personas = [];
  }
  if(!personas.length && me && me.role === "admin"){
    $("seedBtn").hidden = false;
  }
  renderPersonaBar();
  renderHeaderFaces();
}

async function loadConfig(){
  try{
    const snap = await getDoc(doc(db, "config", "app"));
    const cfg = snap.exists() ? snap.data() : {};
    allowedProviders = Array.isArray(cfg.allowedProviders) ? cfg.allowedProviders : [];
    if(cfg.room && cfg.room.mode) roomCfg = { mode: cfg.room.mode, who: cfg.room.who || ["max"] };
  }catch(e){ /* الافتراضي */ }
  renderProviders();
}

function enabledPersonas(){
  const list = personas.length ? personas : DEFAULT_PERSONAS;
  return list.filter(p => p.enabled !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
}

function personaById(id){
  return personas.find(p => p.id === id) || DEFAULT_PERSONAS.find(p => p.id === id) || { id, name: id, color: "#888" };
}

function renderHeaderFaces(){
  const box = $("headFaces");
  if(!box) return;
  box.innerHTML = "";
  enabledPersonas().forEach(p => {
    const s = document.createElement("span");
    s.className = "hf";
    s.innerHTML = faceSVG(p.face || p.id, p.color || "#888", 26);
    s.title = p.name + " — " + (p.specialty || "");
    box.appendChild(s);
  });
}

function renderPersonaBar(){
  const bar = $("personaBar");
  bar.innerHTML = "";
  enabledPersonas().forEach(p => {
    const el = document.createElement("div");
    el.className = "pill";
    el.innerHTML = faceSVG(p.face || p.id, p.color || "#888", 26) + "<b>" +
      esc(p.name) + "</b> " + esc(p.specialty || "");
    bar.appendChild(el);
  });
}

/* ================= مزوّد كل شخصية ================= */
function personaEndpoint(p){
  const prov = providerById((p && p.provider) || settings.provider);
  const rawBase = (p && p.base) ? p.base : (prov.custom ? settings.customBase : prov.base);
  const base = String(rawBase || "").trim();
  const model = String((p && p.model) || prov.model || "").trim();
  const key = String(settings.keys[prov.id] || "").trim();
  return { provider: prov, base, model, key };
}

function personaProviderLine(){
  return enabledPersonas().map(p => {
    const ep = personaEndpoint(p);
    return esc(p.name) + " ← " + esc(ep.provider.name) + (ep.model ? " (" + esc(ep.model) + ")" : "");
  }).join(" · ");
}

/* ================= المحادثة ================= */
function threadCol(){
  return collection(db, "users", uid, "threads", "main", "messages");
}

function memoryCol(){
  return collection(db, "users", uid, "memory");
}

function watchMemory(){
  if(unsubNotes) unsubNotes();
  unsubNotes = onSnapshot(query(memoryCol(), orderBy("ts", "desc"), limit(50)), snap => {
    notes = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    renderNotes();
  }, () => { notes = []; renderNotes(); });
}

function renderNotes(){
  const box = $("memList");
  const cnt = $("memCount");
  if(cnt) cnt.textContent = String(notes.length);
  if(!box) return;
  if(!notes.length){ box.innerHTML = '<p class="hint">لسه مفيش حاجة محفوظة. أي شخصية لما تتعلم حاجة بتسجّلها هنا، والتلاتة بيقروا منها.</p>'; return; }
  box.innerHTML = "";
  notes.slice(0, 12).forEach(n => {
    const p = personaById(n.persona);
    const row = document.createElement("div");
    row.className = "note";
    row.innerHTML = '<span class="dot" style="background:' + esc(p.color || "#888") + '"></span><b>' +
      esc(n.name || p.name) + "</b> " + esc(n.text || "");
    box.appendChild(row);
  });
}

function watchThread(){
  if(unsubMsgs) unsubMsgs();
  unsubMsgs = onSnapshot(query(threadCol(), orderBy("ts")), snap => {
    msgs = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    drafts = drafts.filter(d => !(d.persistedId && msgs.some(m => m.id === d.persistedId)));
    render();
  }, err => {
    toast("مش قادر أقرا المحادثة: " + (err.message || ""));
  });
}

function bubbleNode(m, isDraft){
  const wrap = document.createElement("div");
  const mine = m.role === "user";
  wrap.className = "msg " + (mine ? "user" : "ai");
  if(!mine){
    const head = document.createElement("div");
    head.className = "speaker";
    const p = personaById(m.persona);
    head.innerHTML = faceSVG(p.face || p.id, m.color || p.color || "#888", 22) +
      '<b style="color:' + esc(m.color || p.color || "#ccc") + '">' + esc(m.name || p.name) + "</b>";
    wrap.appendChild(head);
  }
  const b = document.createElement("div");
  b.className = "bubble";
  if(m.tool && m.tool.type === "search"){
    const chip = document.createElement("div");
    chip.className = "tool-chip";
    chip.textContent = "🔎 بحث: " + (m.tool.query || "");
    b.appendChild(chip);
  }
  if(isDraft && !m.text){
    b.insertAdjacentHTML("beforeend", '<span class="typing"><i></i><i></i><i></i></span>');
  }else{
    b.insertAdjacentHTML("beforeend", mdToHtml(m.text));
  }
  if(m.tool && m.tool.type === "code"){
    const box = document.createElement("div");
    box.className = "codeblock";
    box.innerHTML = '<div class="cb-head"><span>js</span><button class="cb-copy" type="button">نسخ</button></div><pre><code>' +
      esc(m.tool.code || "") + '</code></pre><div class="cb-out">الناتج:\n' + esc(m.tool.output || "(مفيش ناتج)") + "</div>";
    b.appendChild(box);
  }
  wrap.appendChild(b);
  wrap._body = b;
  return wrap;
}

let stick = true;
function nearBottom(){
  const chat = $("chat");
  return chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90;
}
function scrollDown(force){
  const chat = $("chat");
  if(force || stick) chat.scrollTop = chat.scrollHeight;
}

function render(){
  const chat = $("chat");
  const atBottom = nearBottom();
  chat.innerHTML = "";
  if(!msgs.length && !drafts.length){
    const e = document.createElement("div");
    e.className = "empty";
    e.innerHTML = "<b>الغرفة فاضية.</b><br>اكتب أي حاجة: سؤال برمجة، شرح درس، أو تنظيم شغل.<br>المنسّق بيختار مين يرد حسب التخصص.";
    chat.appendChild(e);
    return;
  }
  const all = msgs.concat(drafts);
  all.forEach(m => {
    const node = bubbleNode(m, !!m.__draft);
    if(m.__draft) m.__node = node;
    chat.appendChild(node);
  });
  if(atBottom) chat.scrollTop = chat.scrollHeight;
}

function updateDraft(d){
  if(!d.__node) return;
  d.__node._body.innerHTML = mdToHtml(d.text);
  scrollDown(false);
}

/* ================= أدوات ================= */
function runJS(code, timeoutMs){
  return new Promise(resolve => {
    const src = "onmessage=function(e){var out=[];function log(){var a=[].slice.call(arguments).map(function(x){try{return typeof x==='object'?JSON.stringify(x):String(x)}catch(_){return String(x)}});out.push(a.join(' '))}console.log=log;console.info=log;console.error=log;var r;try{r=eval(e.data)}catch(err){out.push('خطأ: '+(err&&err.message))}if(r!==undefined)out.push('الناتج: '+String(r));postMessage(out.join('\\n'))};";
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const w = new Worker(url);
    const t = setTimeout(() => { try{ w.terminate(); }catch(e){} resolve({ ok:false, output:"الوقت خلص (٣ ثواني) والكود اتوقف." }); }, timeoutMs || 3000);
    w.onmessage = e => { clearTimeout(t); try{ w.terminate(); }catch(_){} resolve({ ok:true, output:String(e.data || "") }); };
    w.onerror = e => { clearTimeout(t); try{ w.terminate(); }catch(_){} resolve({ ok:false, output:"خطأ: " + (e.message || "الكود ماشتغلش") }); };
    w.postMessage(code);
  });
}

async function runTool(call){
  if(call.type === "search"){
    const results = await searchWeb(call.query);
    return { type:"search", query: call.query, results };
  }
  const r = await runJS(call.code);
  return { type:"code", code: call.code, output: r.output };
}

/* ================= الإرسال ================= */
async function chooseSpeakers(text){
  const ids = enabledPersonas().map(p => p.id);
  if(!ids.length) return [];
  if(roomCfg.mode === "all") return ids;
  if(roomCfg.mode === "fixed"){
    const picked = (roomCfg.who || []).filter(id => ids.indexOf(id) >= 0);
    return picked.length ? picked : [ids[0]];
  }
  const firstP = enabledPersonas()[0];
  const ep = firstP ? personaEndpoint(firstP) : { provider: currentProvider(), base: currentBase(), model: currentModel(), key: currentKey() };
  const key = ep.key || currentKey();
  if(!key) return [ids.indexOf("max") >= 0 ? "max" : ids[0]];
  const tail = msgs.slice(-6).map(m => (m.role === "user" ? "المستخدم" : (m.name || "شخصية")) + ": " + String(m.text || "").slice(0, 400)).join("\n");
  try{
    const out = await ask(ep.provider, key, [
      { role: "system", content: COORDINATOR_PROMPT },
      { role: "user", content: "آخر كلام في الغرفة:\n" + (tail || "(لسه فاضية)") + "\n\nالرسالة الجديدة: " + text }
    ], null, { base: ep.base, model: ep.model, temperature: 0, maxTokens: 80 });
    return parseCoordinator(out.text, ids);
  }catch(e){
    return [ids.indexOf("max") >= 0 ? "max" : ids[0]];
  }
}

async function send(){
  const input = $("input");
  const text = input.value.trim();
  if(!text || busy) return;
  const anyKey = enabledPersonas().some(p => personaEndpoint(p).key);
  if(!anyKey){
    openSheet("settingsSheet");
    toast("حط مفتاح المزوّد الأول، مرة واحدة على الجهاز ده.");
    return;
  }
  busy = true;
  $("sendBtn").disabled = true;
  input.value = "";
  autosize(input);
  const history = msgs.slice();
  history.push({ role: "user", persona: null, name: "أنا", text });

  try{
    const ref = await addDoc(threadCol(), { role: "user", persona: null, name: "أنا", text, uid, ts: Date.now() });
    history[history.length - 1].id = ref.id;

    status("المنسّق بيشوف مين يرد…");
    const who = await chooseSpeakers(text);

    for(const id of who){
      const p = personaById(id);
      const ep = personaEndpoint(p);
      if(!ep.key){
        toast("مفتاح " + ep.provider.name + " مش موجود على الجهاز ده. افتح الإعدادات وحطه، وبعدها ابعت تاني.");
        status("");
        continue;
      }
      const draft = { persona: p.id, name: p.name, color: p.color, text: "", __draft: true };
      drafts.push(draft);
      stick = true;
      render();
      status(p.name + " بيكتب…");

      const toolsOn = (p.allowSearch === true) || (p.allowCode === true);
      const sysPrompt = personaSystemPrompt(p, enabledPersonas()) + memoryBlock(notes, 12, 1200) + (toolsOn ? TOOL_HELP : "");
      const apiMsgs = buildMessages(sysPrompt, history, { group: true, selfId: p.id, window: 24 });
      let out;
      try{
        out = await ask(ep.provider, ep.key, apiMsgs, t => { draft.text = t; updateDraft(draft); },
          { base: ep.base, model: ep.model, temperature: 0.5 });
      }catch(e){
        draft.text = "⚠️ " + (e && e.message ? e.message : "حصل خطأ.");
        updateDraft(draft);
        status("");
        await new Promise(r => setTimeout(r, 1200));
        drafts = drafts.filter(d => d !== draft);
        render();
        continue;
      }
      const parsed = extractNote(out.text || "");
      let toolInfo = null;
      const first = parseTools(out.text || "", { search: p.allowSearch === true, code: p.allowCode === true });
      if(first.calls.length){
        status("بينفّذ الأداة…");
        toolInfo = await runTool(first.calls[0]);
        const toolMsgs = apiMsgs.concat([
          { role:"assistant", content: out.text || "" },
          { role:"user", content: toolResultText(toolInfo) }
        ]);
        out = await ask(ep.provider, ep.key, toolMsgs, t => { draft.text = t; updateDraft(draft); },
          { base: ep.base, model: ep.model, temperature: 0.4 });
      }

      const parsedNote = extractNote(out.text || "");
      let finalText = (parsedNote.text || "").trim();
      if(!finalText) finalText = "(مردتش بحاجة)";
      if(out.finish === "length") finalText += "\n\n(الرد اتقطع عند حد الطول.)";
      for(const n of parsedNote.notes){
        try{
          await addDoc(memoryCol(), { text: n, name: p.name, persona: p.id, ts: Date.now(), uid });
        }catch(e){ /* لو القواعد رفضت منسجلهاش */ }
      }
      draft.text = finalText;
      updateDraft(draft);
      // معرّف ثابت للرد: نفس الرسالة تتحفظ مرة واحدة بس مهما حصل تكرار
      const replyId = ref.id + "_" + p.id;
      const docData = {
        role: "assistant", persona: p.id, name: p.name, color: p.color, text: finalText, uid, ts: Date.now()
      };
      if(toolInfo) docData.tool = toolInfo;
      await setDoc(doc(threadCol(), replyId), docData);
      drafts = drafts.filter(d => d !== draft);
      render();
      history.push({ role: "assistant", persona: p.id, name: p.name, text: finalText });
    }
  }catch(e){
    toast((e && e.message) || "حصل خطأ في الإرسال.");
  }finally{
    busy = false;
    $("sendBtn").disabled = false;
    status("");
    render();
  }
}

function autosize(el){
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 140) + "px";
}

$("input").addEventListener("input", ev => autosize(ev.target));
const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
$("input").addEventListener("keydown", ev => {
  if(ev.key === "Enter" && !ev.shiftKey && !coarse){ ev.preventDefault(); send(); }
});
$("sendBtn").addEventListener("click", send);

/* ================= تصدير ================= */
$("exportBtn").addEventListener("click", () => {
  const txt = threadToText(msgs, enabledPersonas()) || "الغرفة فاضية.";
  const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "thulathi-" + new Date().toISOString().slice(0, 10) + ".txt";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  closeSheets();
});

/* ================= نسخ الكود + التمرير ================= */
$("chat").addEventListener("click", ev => {
  const btn = ev.target.closest(".cb-copy");
  if(!btn) return;
  const block = btn.closest(".codeblock");
  const code = block ? block.querySelector("code") : null;
  if(!code) return;
  const text = code.innerText;
  const done = () => { btn.textContent = "اتنسخ"; setTimeout(() => { btn.textContent = "نسخ"; }, 1600); };
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  }else{
    fallbackCopy(text, done);
  }
});

function fallbackCopy(text, done){
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try{ document.execCommand("copy"); done(); }catch(e){ toast("مش قادر أنسخ، علم على الكود وانسخه بإيدك."); }
  ta.remove();
}

$("chat").addEventListener("scroll", () => { stick = nearBottom(); });

/* ================= الوضع الليلي والنهاري ================= */
const THEME_KEY = "thulathi.theme";
function applyTheme(mode){
  document.documentElement.setAttribute("data-theme", mode);
  try{ localStorage.setItem(THEME_KEY, mode); }catch(e){}
  const btn = $("themeBtn");
  if(btn) btn.textContent = mode === "light" ? "🌙" : "☀️";
}
(function initTheme(){
  let saved = null;
  try{ saved = localStorage.getItem(THEME_KEY); }catch(e){}
  applyTheme(saved || "dark");
})();

/* ================= الشرائح ================= */
function openSheet(id){
  document.querySelectorAll(".sheet").forEach(s => { if(s.id !== id) s.hidden = true; });
  $(id).hidden = false;
  if(id === "adminSheet") fillAdmin();
  if(id === "settingsSheet") syncSettings();
}
function closeSheets(){ document.querySelectorAll(".sheet").forEach(s => { s.hidden = true; }); }

$("menuBtn").addEventListener("click", () => openSheet("menuSheet"));
$("memToggle").addEventListener("click", () => {
  const list = $("memList");
  list.hidden = !list.hidden;
  $("memToggle").classList.toggle("open", !list.hidden);
  if(!list.hidden) renderNotes();
});
$("themeBtn").addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  applyTheme(cur === "light" ? "dark" : "light");
});
document.addEventListener("click", ev => {
  const closer = ev.target.closest("[data-close]");
  if(closer){ closeSheets(); return; }
  const opener = ev.target.closest("[data-open]");
  if(opener){ openSheet(opener.dataset.open); return; }
  if(ev.target.classList && ev.target.classList.contains("sheet")) closeSheets();
});
document.addEventListener("keydown", ev => { if(ev.key === "Escape") closeSheets(); });

/* ================= الإعدادات ================= */
function isAdminUser(){ return !!(me && me.role === "admin"); }

/* المستخدم العادي مش بيشوف مزوّد ولا مفتاح ولا موديل: كل حاجة بتمشي على بروكسي ZYNEX */
function renderProviders(){
  const box = $("providers");
  if(!box) return;
  const normal = !isAdminUser();
  ["apiKey","modelId","customBase","saveSettings"].forEach(id => {
    const el = $(id);
    if(el){ const wrap = el.closest("label") || el; wrap.hidden = normal; }
  });
  const note = $("provNote");
  if(normal){
    settings.provider = "zynex";
    settings.customBase = "";
    saveSettings();
    box.innerHTML = '<div style="color:#8b95a7;font-size:13px;line-height:1.7">ZYNEX — مفيش مفتاح ولا اختيار مزوّد. اكتب وبس.</div>';
    if(note) note.innerHTML = '<span style="color:#6f7a8d">الردود بتيجي من محرك ZYNEX.</span>';
    return;
  }
  box.innerHTML = "";
  visibleProviders().forEach(p => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "prov" + (settings.provider === p.id ? " on" : "");
    b.textContent = p.name;
    b.addEventListener("click", () => {
      settings.provider = p.id;
      saveSettings();
      renderProviders();
      syncSettings();
    });
    box.appendChild(b);
  });
  if(allowedProviders.length && allowedProviders.indexOf(settings.provider) < 0){
    settings.provider = visibleProviders()[0].id;
    saveSettings();
    renderProviders();
  }
}

function visibleProviders(){
  if(!allowedProviders.length) return PROVIDERS;
  const list = PROVIDERS.filter(p => allowedProviders.indexOf(p.id) >= 0);
  return list.length ? list : PROVIDERS;
}

function syncSettings(){
  const p = currentProvider();
  $("customBase").value = settings.customBase || "";
  $("customBase").parentElement.hidden = !p.custom;
  $("modelId").value = settings.models[p.id] || "";
  $("modelId").placeholder = p.model || "اسم الموديل";
  $("apiKey").value = settings.keys[p.id] || "";
  $("provNote").innerHTML = esc(p.note || "") +
    (p.keyUrl ? ' — <a href="' + esc(p.keyUrl) + '" target="_blank" rel="noopener" style="color:#f6b93b">هات مفتاح من هنا</a>' : "") +
    '<br><span style="color:#6f7a8d">كل شخصية بتستخدم مزوّدها: ' + personaProviderLine() + "</span>";
}

$("saveSettings").addEventListener("click", () => {
  const p = currentProvider();
  settings.customBase = $("customBase").value.trim();
  settings.models[p.id] = $("modelId").value.trim();
  settings.keys[p.id] = $("apiKey").value.trim();
  saveSettings();
  toast("اتحفظ على الجهاز ده.");
  closeSheets();
});

/* ================= لوحة الإدارة ================= */
document.querySelectorAll(".tab").forEach(t => {
  t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach(x => x.classList.toggle("on", x === t));
    const name = t.dataset.tab;
    ["personas", "room", "memory", "users", "prov"].forEach(k => {
      const body = $("tab" + k.charAt(0).toUpperCase() + k.slice(1));
      if(body) body.hidden = k !== name;
    });
    if(name === "users") loadUsers();
    if(name === "prov") loadRouterList();
    if(name === "memory") loadMemoryAdmin();
  });
});

async function fillAdmin(){
  if(me.role !== "admin") return;
  renderPersonaEditors();
  renderRoomAdmin();
  renderProvToggles();
}

function renderPersonaEditors(){
  const box = $("personaEditors");
  box.innerHTML = "";
  if(!personas.length){
    box.innerHTML = '<p class="hint">مفيش شخصيات في قاعدة البيانات. دوس «تهيئة الشخصيات الافتراضية».</p>';
    $("seedBtn").hidden = false;
    return;
  }
  $("seedBtn").hidden = true;
  personas.slice().sort((a, b) => (a.order || 0) - (b.order || 0)).forEach(p => {
    const card = document.createElement("div");
    card.className = "pcard";
    card.innerHTML =
      '<h4><span class="dot" style="background:' + esc(p.color || "#888") + '"></span>' + esc(p.name) + "</h4>" +
      '<div class="grid2">' +
        '<label class="fld"><span>الاسم</span><input data-f="name" type="text" value="' + esc(p.name || "") + '"></label>' +
        '<label class="fld"><span>التخصص</span><input data-f="specialty" type="text" value="' + esc(p.specialty || "") + '"></label>' +
      "</div>" +
      '<div class="grid2">' +
        '<label class="fld"><span>اللون</span><input data-f="color" type="color" value="' + esc(p.color || "#888888") + '" style="height:42px;padding:4px"></label>' +
        '<label class="fld"><span>الترتيب</span><input data-f="order" type="number" value="' + Number(p.order || 0) + '"></label>' +
      "</div>" +
      '<div class="grid2">' +
        '<label class="fld"><span>المزوّد</span><select data-f="provider" class="sel">' +
          PROVIDERS.map(x => '<option value="' + esc(x.id) + '"' + ((p.provider || "google") === x.id ? " selected" : "") + ">" + esc(x.name) + "</option>").join("") +
        "</select></label>" +
        '<label class="fld"><span>الموديل</span><input data-f="model" type="text" dir="ltr" value="' + esc(p.model || "") + '" placeholder="' + esc(providerById(p.provider || "google").model || "اسم الموديل") + '"></label>' +
      "</div>" +
      '<label class="fld"><span>عنوان الـ API (اختياري، بدل عنوان المزوّد)</span><input data-f="base" type="text" dir="ltr" value="' + esc(p.base || "") + '" placeholder="' + esc(providerById(p.provider || "google").base) + '"></label>' +
      '<label class="fld"><span>التعريف (system prompt)</span><textarea data-f="systemPrompt" class="sys">' + esc(p.systemPrompt || "") + "</textarea></label>" +
      '<label class="fld"><span>القيود والصلاحيات (فاضية = مفيش قيود)</span><textarea data-f="constraints" class="sys" style="min-height:64px" placeholder="سيبه فاضي ومفيش حاجة ممنوعة">' + esc(p.constraints || "") + "</textarea></label>" +
      '<div class="grid2">' +
        '<label class="check-list" style="display:block"><input type="checkbox" data-f="enabled"' + (p.enabled !== false ? " checked" : "") + "> مفعّلة</label>" +
        '<label class="check-list" style="display:block"><input type="checkbox" data-f="allowSearch"' + (p.allowSearch === true ? " checked" : "") + "> تبحث في النت</label>" +
      "</div>" +
      '<label class="check-list" style="display:block;margin-top:8px"><input type="checkbox" data-f="allowCode"' + (p.allowCode === true ? " checked" : "") + "> تشغّل كود</label>" +
      '<button class="btn primary" type="button" data-save="' + esc(p.id) + '" style="margin-top:10px">حفظ ' + esc(p.name) + "</button>";
    card.querySelector("[data-save]").addEventListener("click", async ev => {
      const btn = ev.currentTarget;
      const data = {};
      card.querySelectorAll("[data-f]").forEach(inp => {
        const f = inp.dataset.f;
        if(f === "order") data.order = Number(inp.value || 0);
        else if(f === "enabled") data.enabled = inp.checked;
        else if(f === "allowSearch") data.allowSearch = inp.checked;
        else if(f === "allowCode") data.allowCode = inp.checked;
        else data[f] = inp.value;
      });
      btn.disabled = true;
      try{
        await setDoc(doc(db, "personas", p.id), data, { merge: true });
        await loadPersonas();
        renderPersonaEditors();
        toast("اتحفظ. التغيير شغال دلوقتي لكل المستخدمين.");
      }catch(e){
        toast("مش قادر أحفظ: " + ((e && e.message) || "خطأ"));
      }finally{
        btn.disabled = false;
      }
    });
    box.appendChild(card);
  });
}

$("seedBtn").addEventListener("click", async () => {
  try{
    for(const p of DEFAULT_PERSONAS){
      await setDoc(doc(db, "personas", p.id), p, { merge: true });
    }
    await setDoc(doc(db, "config", "app"), {
      allowedProviders: PROVIDERS.map(p => p.id),
      room: { mode: "auto", who: ["max"] }
    }, { merge: true });
    await loadPersonas();
    await loadConfig();
    renderPersonaEditors();
    toast("الشخصيات جاهزة.");
  }catch(e){
    toast("مش قادر: " + ((e && e.message) || "خطأ"));
  }
});

function renderRoomAdmin(){
  const box = $("roomModes");
  box.querySelectorAll("input[name=roomMode]").forEach(r => { r.checked = r.value === roomCfg.mode; });
  const who = $("fixedWho");
  who.innerHTML = "";
  enabledPersonas().forEach(p => {
    const label = document.createElement("label");
    label.innerHTML = '<input type="checkbox" value="' + esc(p.id) + '"' + ((roomCfg.who || []).indexOf(p.id) >= 0 ? " checked" : "") + "> " + esc(p.name) + " — " + esc(p.specialty || "");
    who.appendChild(label);
  });
  who.hidden = roomCfg.mode !== "fixed";
  box.querySelectorAll("input[name=roomMode]").forEach(r => {
    r.onchange = () => { who.hidden = r.value !== "fixed" || !r.checked; };
  });
}

$("saveRoom").addEventListener("click", async () => {
  const mode = (document.querySelector("input[name=roomMode]:checked") || {}).value || "auto";
  const who = Array.from($("fixedWho").querySelectorAll("input:checked")).map(i => i.value);
  try{
    await setDoc(doc(db, "config", "app"), { room: { mode, who } }, { merge: true });
    roomCfg = { mode, who };
    toast("اتحفظ.");
  }catch(e){
    toast("مش قادر أحفظ: " + ((e && e.message) || "خطأ"));
  }
});

/* ====== قائمة المحرّكات (أدمن فقط): ترتيب الفشل الاحتياطي ====== */
const ROUTER_URL = "https://thulathi-ai.vercel.app";

async function loadRouterList(){
  const box = $("routerList");
  if(!box) return;
  box.innerHTML = '<p class="hint">بيحمّل…</p>';
  let data;
  try{
    const r = await fetch(ROUTER_URL + "/health", { cache: "no-store" });
    data = await r.json();
  }catch(e){
    box.innerHTML = '<p class="hint">مش قادر أوصل للراوتر دلوقتي.</p>';
    return;
  }
  const order = (data && data.order) || [];
  box.innerHTML = "";
  order.forEach((p, i) => {
    const row = document.createElement("div");
    row.className = "prov";
    row.style.cssText = "display:flex;align-items:center;gap:10px;justify-content:space-between;margin:6px 0;padding:10px;cursor:default";
    const state = p.disabled ? "موقوف" : (p.configured ? "جاهز" : "من غير مفتاح");
    row.innerHTML = '<span style="flex:1">' + (i+1) + ". <b>" + esc(p.label) + "</b> — " + esc(p.model || "") +
      ' <span style="color:' + (p.configured && !p.disabled ? "#4ade80" : "#8b95a7") + '">' + state + "</span></span>";
    const up = document.createElement("button");
    up.type = "button"; up.className = "btn"; up.textContent = "▲";
    up.disabled = i === 0;
    up.onclick = () => moveRouter(i, -1, order);
    const down = document.createElement("button");
    down.type = "button"; down.className = "btn"; down.textContent = "▼";
    down.disabled = i === order.length - 1;
    down.onclick = () => moveRouter(i, 1, order);
    row.appendChild(up); row.appendChild(down);
    box.appendChild(row);
  });
}

async function moveRouter(i, dir, order){
  const ids = order.map(p => p.id);
  const j = i + dir;
  if(j < 0 || j >= ids.length) return;
  const t = ids[i]; ids[i] = ids[j]; ids[j] = t;
  try{
    const r = await fetch(ROUTER_URL + "/admin/route", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order: ids })
    });
    if(r.status === 503 || r.status === 403){
      toast("الترتيب بيتغيّر من إعدادات Vercel (ROUTER_ORDER).");
      return;
    }
  }catch(e){}
  loadRouterList();
}

async function loadMemoryAdmin(){
  const box = $("memAdmin");
  box.innerHTML = '<p class="hint">بيحمّل…</p>';
  try{
    const snap = await getDocs(query(memoryCol(), orderBy("ts", "desc"), limit(100)));
    box.innerHTML = "";
    if(!snap.size){ box.innerHTML = '<p class="hint">مفيش ملاحظات محفوظة.</p>'; return; }
    snap.forEach(d => {
      const n = d.data();
      const p = personaById(n.persona);
      const row = document.createElement("div");
      row.className = "pcard";
      row.innerHTML = '<h4><span class="dot" style="background:' + esc(p.color || "#888") + '"></span>' +
        esc(n.name || p.name) + ' <span class="badge">' + esc(new Date(n.ts || 0).toLocaleString("ar-EG")) + "</span></h4>" +
        '<label class="fld"><span>الملاحظة</span><input data-nf type="text" value="' + esc(n.text || "") + '"></label>';
      const save = document.createElement("button");
      save.className = "mini";
      save.textContent = "حفظ";
      save.onclick = async () => {
        try{
          await updateDoc(doc(db, "users", uid, "memory", d.id), { text: row.querySelector("[data-nf]").value });
          toast("اتحفظت.");
          loadMemoryAdmin();
        }catch(e){ toast("مش قادر: " + ((e && e.message) || "خطأ")); }
      };
      const del = document.createElement("button");
      del.className = "mini danger";
      del.style.marginInlineStart = "8px";
      del.textContent = "حذف";
      del.onclick = async () => {
        try{
          await deleteDoc(doc(db, "users", uid, "memory", d.id));
          toast("اتحذفت.");
          loadMemoryAdmin();
        }catch(e){ toast("مش قادر: " + ((e && e.message) || "خطأ")); }
      };
      const bar = document.createElement("div");
      bar.style.marginTop = "8px";
      bar.appendChild(save);
      bar.appendChild(del);
      row.appendChild(bar);
      box.appendChild(row);
    });
  }catch(e){
    box.innerHTML = '<p class="hint">مش قادر أقرا الذاكرة: ' + esc((e && e.message) || "") + "</p>";
  }
}

async function loadUsers(){
  const box = $("usersList");
  box.innerHTML = '<p class="hint">بيحمّل…</p>';
  try{
    const snap = await getDocs(collection(db, "users"));
    box.innerHTML = "";
    if(!snap.size){ box.innerHTML = '<p class="hint">مفيش مستخدمين غيرك.</p>'; return; }
    snap.forEach(d => {
      const u = d.data();
      const row = document.createElement("div");
      row.className = "ustrow";
      row.innerHTML = "<div><b>" + esc(u.email || d.id) + "</b>" +
        '<span class="badge' + (u.role === "admin" ? " admin" : "") + '">' + (u.role === "admin" ? "أدمن" : "مستخدم") + "</span>" +
        "<small>" + esc(d.id) + (u.disabled ? " — متوقف" : "") + "</small></div>";
      const btn = document.createElement("button");
      btn.className = "mini" + (u.disabled ? "" : " danger");
      btn.textContent = u.disabled ? "تفعيل" : "إيقاف";
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try{
          await updateDoc(doc(db, "users", d.id), { disabled: !u.disabled });
          loadUsers();
        }catch(e){
          toast("مش قادر: " + ((e && e.message) || "خطأ"));
          btn.disabled = false;
        }
      });
      if(u.role === "admin" && d.id === uid) btn.hidden = true;
      row.appendChild(btn);
      box.appendChild(row);
    });
  }catch(e){
    box.innerHTML = '<p class="hint">مش قادر أقرا المستخدمين: ' + esc((e && e.message) || "") + "</p>";
  }
}
