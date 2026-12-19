import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, collection, query, orderBy, limit,
  onSnapshot, addDoc, updateDoc, deleteDoc, getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js";
import { faceSVG, BRAIN_SVG } from "./faces.js";
import {
  DEFAULT_PERSONAS, personaSystemPrompt, buildMessages,
  COORDINATOR_PROMPT, parseCoordinator, ask, threadToText, extractNote, memoryBlock,
  parseTools, searchWeb, toolResultText, TOOL_HELP
} from "./logic.js?v=9";

/* ================= أدوات صغيرة ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

function arNum(n){
  return String(n).replace(/[0-9]/g, d => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
}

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
  let html = "", list = null, i = 0;
  const closeList = () => { if(list){ html += "</" + list + ">"; list = null; } };
  const isRow = t => /^\s*\|.*\|\s*$/.test(t);
  while(i < lines.length){
    const line = lines[i].replace(/\s+$/, "");
    if(!line.trim()){ closeList(); i++; continue; }
    if(isRow(line)){
      const rows = [];
      while(i < lines.length && isRow(lines[i].replace(/\s+$/, ""))){
        const cells = lines[i].trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
        const sep = cells.length && cells.every(c => /^:?-{2,}:?$/.test(c));
        if(!sep) rows.push(cells);
        i++;
      }
      closeList();
      if(rows.length){
        html += '<table class="md-table">' + rows.map((r, ri) =>
          "<tr>" + r.map(c => ri === 0 ? "<th>" + inlineMd(c) + "</th>" : "<td>" + inlineMd(c) + "</td>").join("") + "</tr>"
        ).join("") + "</table>";
      }
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if(h){ closeList(); const lvl = Math.min(h[1].length + 2, 6); html += "<h" + lvl + ">" + inlineMd(h[2]) + "</h" + lvl + ">"; i++; continue; }
    if(/^(-{3,}|\*{3,})$/.test(line.trim())){ closeList(); html += "<hr>"; i++; continue; }
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    if(ul){ if(list !== "ul"){ closeList(); html += "<ul>"; list = "ul"; } html += "<li>" + inlineMd(ul[1]) + "</li>"; i++; continue; }
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if(ol){ if(list !== "ol"){ closeList(); html += "<ol>"; list = "ol"; } html += "<li>" + inlineMd(ol[1]) + "</li>"; i++; continue; }
    const q = line.match(/^\s*>\s?(.*)$/);
    if(q){ closeList(); html += "<blockquote>" + inlineMd(q[1]) + "</blockquote>"; i++; continue; }
    closeList();
    html += "<p>" + inlineMd(line) + "</p>";
    i++;
  }
  closeList();
  return html;
}

function codeBlockHtml(lang, code, tool){
  const label = String(lang || "code"); const head = '<div class="cb-head"><span class="cb-lang">' + esc(label.charAt(0).toUpperCase() + label.slice(1)) + "</span>" +
    (tool ? '<span class="cb-ran">✓ ran</span>' : '<button class="cb-copy" type="button">نسخ</button>') + "</div>";
  const out = tool
    ? '<div class="cb-out"><span class="prompt">&gt;</span>' + esc(tool.output || "(مفيش ناتج)") + "</div>"
    : "";
  return '<div class="codeblock">' + head + "<pre><code>" + esc(code) + "</code></pre>" + out + "</div>";
}

function mdToHtml(raw, tool){
  const blocks = String(raw || "").split(/```/);
  let out = "", used = false;
  for(let i = 0; i < blocks.length; i++){
    if(i % 2 === 1){
      const body = blocks[i].replace(/^\n/, "");
      const nl = body.indexOf("\n");
      const lang = nl > -1 ? body.slice(0, nl).trim() : "";
      const code = (nl > -1 ? body.slice(nl + 1) : body).replace(/\n$/, "");
      let asTool = null;
      if(tool && tool.type === "code" && !used){
        const a = code.trim(), b = String(tool.code || "").trim();
        if(b && (a === b || a.endsWith(b) || b.endsWith(a))){ asTool = tool; used = true; }
      }
      out += codeBlockHtml(lang, code, asTool);
    }else{
      out += mdText(blocks[i]);
    }
  }
  if(tool && tool.type === "code" && !used) out += codeBlockHtml("js", tool.code || "", tool);
  return out;
}

let toastTimer = null;
function toast(msg){
  const t = $("toast");
  if(!t) return;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3400);
}
function status(msg){
  const el = $("status");
  if(!el) return;
  if(!msg){ el.hidden = true; el.textContent = ""; return; }
  el.hidden = false;
  el.textContent = msg;
}
function coord(msg){ const el = $("coordText"); if(el) el.textContent = msg; }

/* ================= محرّك ZYNEX ================= */
const ROUTER = {
  id: "zynex", name: "ZYNEX", vision: false, keyless: true,
  base: "https://thulathi-ai.vercel.app/v1", model: ""
};
function personaEndpoint(){ return { provider: ROUTER, base: ROUTER.base, model: "", key: "zynex" }; }

/* ================= Firebase ================= */
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let uid = null;
let me = null;
let personas = [];
let roomCfg = { mode: "auto", who: ["max"] };
let msgs = [];
let notes = [];
let drafts = [];
let unsubNotes = null;
let unsubMsgs = null;
let busy = false;
let authMode = "in";
let screen = "room";
let memFilter = "all";
let adminSel = null;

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
    $("authBtn").textContent = authMode === "in" ? "ادخل الغرفة" : "اعمل الحساب";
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

$("forgotBtn").addEventListener("click", async () => {
  const email = ($("email").value || "").trim();
  if(!email){ $("authErr").textContent = "اكتب بريدك الأول، وبعدها دوس استرجعها."; return; }
  try{
    await sendPasswordResetEmail(auth, email);
    $("authErr").textContent = "";
    toast("بعتنا لينك استرجاع على " + email);
  }catch(e){
    $("authErr").textContent = authError(e);
  }
});

onAuthStateChanged(auth, async user => {
  if(!user){
    uid = null; me = null; personas = []; msgs = []; drafts = []; notes = [];
    if(unsubMsgs){ unsubMsgs(); unsubMsgs = null; }
    if(unsubNotes){ unsubNotes(); unsubNotes = null; }
    $("appView").hidden = true;
    $("authView").hidden = false;
    closeSheets();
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

/* ================= التحميل ================= */
async function boot(){
  const ab = $("accountBtn");
  if(ab && !ab.innerHTML) ab.innerHTML = BRAIN_SVG;
  await loadPersonas();
  await loadConfig();
  renderLoginFaces();
  renderTabs();
  setScreen("room");
  watchThread();
  watchMemory();
}

function renderLoginFaces(){
  const box = $("loginFaces");
  if(!box || box.dataset.done) return;
  const list = DEFAULT_PERSONAS;
  box.innerHTML = list.map(p => faceSVG(p.face || p.id, p.color, 46)).join("");
  box.dataset.done = "1";
}

async function loadPersonas(){
  try{
    const snap = await getDocs(query(collection(db, "personas"), orderBy("order")));
    personas = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  }catch(e){
    personas = [];
  }
  renderHeaderFaces();
  const sub = $("headSub");
  if(sub) sub.textContent = arNum(enabledPersonas().length) + " شخصيات متصلة الآن";
}

async function loadConfig(){
  try{
    const snap = await getDoc(doc(db, "config", "app"));
    const cfg = snap.exists() ? snap.data() : {};
    if(cfg.room && cfg.room.mode) roomCfg = { mode: cfg.room.mode, who: cfg.room.who || ["max"] };
  }catch(e){ /* الافتراضي */ }
}

function enabledPersonas(){
  const list = personas.length ? personas : DEFAULT_PERSONAS;
  return list.filter(p => p.enabled !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
}
function allPersonas(){
  return (personas.length ? personas : DEFAULT_PERSONAS).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
}
function personaById(id){
  return personas.find(p => p.id === id) || DEFAULT_PERSONAS.find(p => p.id === id) || { id, name: id, color: "#38bdf8" };
}

function renderHeaderFaces(){
  const box = $("headFaces");
  if(!box) return;
  box.innerHTML = enabledPersonas().map(p => faceSVG(p.face || p.id, p.color || "#38bdf8", 36)).join("");
}

function renderTabs(){
  const admin = !!(me && me.role === "admin");
  const tab = $("adminTab");
  if(tab) tab.hidden = !admin;
  const bar = $("tabbar");
  if(bar) bar.classList.toggle("two", !admin);
}

/* ================= الشاشات ================= */
function setScreen(name){
  if(name === "admin" && !(me && me.role === "admin")) name = "room";
  screen = name;
  ["room", "memory", "admin"].forEach(k => {
    const el = $("screen-" + k);
    if(el) el.hidden = k !== name;
  });
  document.querySelectorAll(".tab").forEach(t => t.classList.toggle("on", t.dataset.screen === name));
  if(name === "memory") renderMemory();
  if(name === "admin") renderAdmin();
  if(name === "room") scrollDown(true);
}
document.querySelectorAll(".tab").forEach(t => {
  t.addEventListener("click", () => setScreen(t.dataset.screen));
});

/* ================= المحادثة ================= */
function threadCol(){ return collection(db, "users", uid, "threads", "main", "messages"); }
function memoryCol(){ return collection(db, "users", uid, "memory"); }

function watchMemory(){
  if(unsubNotes) unsubNotes();
  unsubNotes = onSnapshot(query(memoryCol(), orderBy("ts", "desc"), limit(80)), snap => {
    notes = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    if(screen === "memory") renderMemory();
    if(screen === "admin") renderAdmin();
  }, () => { notes = []; });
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
    const p = personaById(m.persona);
    const pc = m.color || p.color || "#38bdf8";
    wrap.style.setProperty("--pc", pc);
    const head = document.createElement("div");
    head.className = "msg-head";
    head.innerHTML = faceSVG(p.face || p.id, pc, 44) +
      '<div class="msg-who"><b style="color:' + esc(pc) + '">' + esc(m.name || p.name) + "</b>" +
      "<span>" + esc(p.specialty || "") + "</span></div>";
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
    b.insertAdjacentHTML("beforeend", mdToHtml(m.text, m.tool));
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
  if(chat && (force || stick)) chat.scrollTop = chat.scrollHeight;
}

const SUGGESTIONS = [
  "اشرحلي إزاي بيشتغل الAPI",
  "اكتبلي كود يرتّب قايمة",
  "رتبلي يومي"
];
function renderSuggestions(){
  const box = $("suggest");
  if(!box) return;
  box.innerHTML = SUGGESTIONS.map(s => '<button class="schip" type="button">' + esc(s) + "</button>").join("");
  box.querySelectorAll(".schip").forEach(b => {
    b.addEventListener("click", () => {
      $("input").value = b.textContent;
      autosize($("input"));
      send();
    });
  });
}

function render(){
  const chat = $("chat");
  if(!chat) return;
  const atBottom = nearBottom();
  chat.innerHTML = "";
  if(!msgs.length && !drafts.length){
    const e = document.createElement("div");
    e.className = "empty";
    e.innerHTML = "<b>الغرفة فاضية.</b><br>اكتب أي حاجة: سؤال برمجة، شرح درس، أو تنظيم شغل.<br>المنسّق بيختار مين يرد حسب التخصص.";
    chat.appendChild(e);
    renderSuggestions();
    return;
  }
  msgs.concat(drafts).forEach(m => {
    const node = bubbleNode(m, !!m.__draft);
    if(m.__draft) m.__node = node;
    chat.appendChild(node);
  });
  renderSuggestions();
  if(atBottom) chat.scrollTop = chat.scrollHeight;
}

function updateDraft(d){
  if(!d.__node) return;
  d.__node._body.innerHTML = mdToHtml(d.text, null);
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
    return { type: "search", query: call.query, results };
  }
  const r = await runJS(call.code);
  return { type: "code", code: call.code, output: r.output };
}


/* ملاحظات بأشكال تانية غير العلامة الرسمية */
function looseNotes(text){
  const notes = [];
  const keep = [];
  const lines = String(text || "").split("\n");
  for(const line of lines){
    const m = line.match(/^\s*(?:[-*•]\s*)?(?:ملاحظة|ملحوظة|note)\s*[:：]\s*(.+)$/i);
    if(m && m[1] && m[1].trim().length >= 8){
      notes.push(m[1].trim().slice(0, 400));
      continue;
    }
    const m2 = line.match(/^\s*\[\[\s*(?:ملاحظة|ملحوظة)\s*\]\]\s*(.+)$/);
    if(m2 && m2[1] && m2[1].trim().length >= 8){
      notes.push(m2[1].trim().slice(0, 400));
      continue;
    }
    keep.push(line);
  }
  return { text: keep.join("\n").replace(/\n{3,}/g, "\n\n").trim(), notes };
}

/* لو الشخصية مسموح لها تشغيل كود وما طلبتش الأداة، نشغّل أول بلوك كود بنفسها */
function firstJsBlock(text){
  const m = String(text || "").match(/```(js|javascript)\s*\n([\s\S]*?)```/i);
  return m ? String(m[2] || "").trim() : "";
}

/* ================= الإرسال ================= */
const CODE_RE = /كود|برمج|برمجة|دالة|فانكشن|function|javascript|java\b|python|c\+\+|html|css|api|خطأ|ايرور|error|bug|قاعدة بيانات|database|react|sql|سكربت|script|تست|test/i;
const TEACH_RE = /اشرح|شرح|يعني إيه|معنى|درس|أفهم|افهم|مفهوم|ذاكر|امتحان|مثال محلول|ازاي بيشتغل|إزاي بيشتغل|اتعلم|تعلم|بتشتغل إزاي/i;

function guessSpeakers(text, ids){
  const t = String(text || "");
  const out = [];
  if(CODE_RE.test(t) && ids.indexOf("leo") >= 0) out.push("leo");
  if(TEACH_RE.test(t) && ids.indexOf("iris") >= 0) out.push("iris");
  if(!out.length && ids.indexOf("max") >= 0) out.push("max");
  if(!out.length) out.push(ids[0]);
  return out.slice(0, 2);
}

async function chooseSpeakers(text){
  const ids = enabledPersonas().map(p => p.id);
  if(!ids.length) return [];
  if(roomCfg.mode === "all") return ids;
  if(roomCfg.mode === "fixed"){
    const picked = (roomCfg.who || []).filter(id => ids.indexOf(id) >= 0);
    return picked.length ? picked : [ids[0]];
  }
  /* المنسّق: التخصص أولًا (كود ← ليو، شرح ← إيريس، غير كده ← ماكس)، وسريع من غير طلب زيادة */
  return guessSpeakers(text, ids);
}

async function send(){
  const input = $("input");
  const text = input.value.trim();
  if(!text || busy) return;
  busy = true;
  $("sendBtn").disabled = true;
  input.value = "";
  autosize(input);
  const history = msgs.slice();
  history.push({ role: "user", persona: null, name: "أنا", text });

  try{
    const ref = await addDoc(threadCol(), { role: "user", persona: null, name: "أنا", text, uid, ts: Date.now() });
    history[history.length - 1].id = ref.id;

    coord("بشوف مين يرد…");
    status("المنسّق بيشوف مين يرد…");
    const who = await chooseSpeakers(text);
    const names = who.map(id => personaById(id).name).join(" و ");
    coord(names ? "الرد من " + names : "جاهز — اكتب، وأنا أختار مين يرد");

    for(const id of who){
      const p = personaById(id);
      const ep = personaEndpoint();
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
        const why = (e && e.message) ? e.message : "حصل خطأ.";
        draft.text = "⚠️ " + why;
        updateDraft(draft);
        toast(why);
        status("");
        await new Promise(r => setTimeout(r, 600));
        render();
        continue;
      }

      let toolInfo = null;
      const first = parseTools(out.text || "", { search: p.allowSearch === true, code: p.allowCode === true });
      try{ window.__zx = { id: p.id, allowCode: p.allowCode, allowSearch: p.allowSearch, calls: first.calls.length, fence: firstJsBlock(out.text || "").length }; }catch(e){}
      if(!first.calls.length && p.allowCode !== false){
        const autoCode = firstJsBlock(out.text || "");
        if(autoCode){
          status("بيشغّل الكود…");
          const r = await runJS(autoCode);
          toolInfo = { type: "code", code: autoCode, output: r.output };
        }
      }
      if(first.calls.length){
        status("بينفّذ الأداة…");
        toolInfo = await runTool(first.calls[0]);
        const toolMsgs = apiMsgs.concat([
          { role: "assistant", content: out.text || "" },
          { role: "user", content: toolResultText(toolInfo) }
        ]);
        out = await ask(ep.provider, ep.key, toolMsgs, t => { draft.text = t; updateDraft(draft); },
          { base: ep.base, model: ep.model, temperature: 0.4 });
      }

      const parsedNote = extractNote(out.text || "");
      const loose = looseNotes(parsedNote.text || "");
      for(const n of loose.notes) parsedNote.notes.push(n);
      let finalText = loose.text;
      if(!finalText) finalText = "(مردتش بحاجة)";
      if(out.finish === "length") finalText += "\n\n(الرد اتقطع عند حد الطول.)";
      const JUNK = /^(تم\s|أضفت|اضفت|قمت|سأقوم|هذا الرد|هذه الإجابة|تم توفير|تم تشغيل|تم إنشاء|تم تقديم)/;
      const seen = {};
      notes.forEach(x => { seen[String(x.text || "").trim()] = 1; });
      for(const n of parsedNote.notes){
        const clean = String(n || "").trim();
        if(!clean || JUNK.test(clean) || seen[clean]) continue;
        seen[clean] = 1;
        try{
          await addDoc(memoryCol(), { text: clean, name: p.name, persona: p.id, ts: Date.now(), uid });
        }catch(e){ /* لو القواعد رفضت منسجلهاش */ }
      }
      draft.text = finalText;
      updateDraft(draft);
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
    coord("جاهز — اكتب، وأنا أختار مين يرد");
    render();
  }
}

function autosize(el){
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 120) + "px";
}

$("input").addEventListener("input", ev => autosize(ev.target));
const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
$("input").addEventListener("keydown", ev => {
  if(ev.key === "Enter" && !ev.shiftKey && !coarse){ ev.preventDefault(); send(); }
});
$("sendBtn").addEventListener("click", send);
$("chat").addEventListener("scroll", () => { stick = nearBottom(); });

/* ================= الذاكرة ================= */
const TAG_STYLES = {
  "مشروع": { c: "#38bdf8" },
  "تفضيل": { c: "#a78bfa" },
  "عادة": { c: "#2dd4c0" },
  "قرار": { c: "#f8b820" },
  "ملاحظة": { c: "#8b95b5" }
};
function tagOf(text){
  const t = String(text || "");
  if(/مشروع|تطبيق|موقع|منتج|ZYNEX|zynex/i.test(t)) return "مشروع";
  if(/بيفضل|بيحب|تفضيل|يفضّل|بيكره|مش بيحب|بتحب|بيستعمل/i.test(t)) return "تفضيل";
  if(/عادة|كل يوم|بيصحي|روتين|دايمًا|دائماً|صباح/i.test(t)) return "عادة";
  if(/قرر|قرار|اتفقنا|خلاص|هنعمل|الخطة/i.test(t)) return "قرار";
  return "ملاحظة";
}
function ageOf(ts){
  const d = Date.now() - Number(ts || 0);
  const day = 86400000;
  if(d < day * 0.6) return "النهارده";
  if(d < day * 1.6) return "امبارح";
  const n = Math.max(2, Math.round(d / day));
  return "من " + arNum(n) + " أيام";
}

function renderMemory(){
  const box = $("memCards");
  const bar = $("memFilters");
  if(!box || !bar) return;
  const list = enabledPersonas().length ? enabledPersonas() : DEFAULT_PERSONAS;
  const counts = {};
  notes.forEach(n => { counts[n.persona] = (counts[n.persona] || 0) + 1; });
  const chips = [{ id: "all", name: "الكل", color: "#e9edfb", n: notes.length }]
    .concat(list.map(p => ({ id: p.id, name: p.name, color: p.color || "#38bdf8", n: counts[p.id] || 0 })));
  bar.innerHTML = chips.map(c =>
    '<button class="chip' + (memFilter === c.id ? " on" : "") + '" data-f="' + esc(c.id) + '" type="button">' +
      '<span class="dot" style="background:' + esc(c.color) + '"></span>' + esc(c.name) +
      ' <span style="color:#7d87a8;font-weight:600">' + arNum(c.n) + "</span></button>"
  ).join("");
  bar.querySelectorAll(".chip").forEach(b => {
    b.addEventListener("click", () => { memFilter = b.dataset.f; renderMemory(); });
  });

  const shown = memFilter === "all" ? notes : notes.filter(n => n.persona === memFilter);
  if(!shown.length){
    box.innerHTML = '<p class="empty-note">لسه مفيش حاجة محفوظة هنا.<br>أي شخصية لما تتعلم حاجة عنك بتسجّلها، والتلاتة بيقروا منها.</p>';
    return;
  }
  box.innerHTML = "";
  shown.forEach(n => {
    const p = personaById(n.persona);
    const tag = n.tag || tagOf(n.text);
    const col = (TAG_STYLES[tag] || TAG_STYLES["ملاحظة"]).c;
    const card = document.createElement("div");
    card.className = "card";
    card.innerHTML =
      '<div class="card-top">' +
        faceSVG(p.face || p.id, p.color || "#38bdf8", 44) +
        '<div class="card-who"><b style="color:' + esc(p.color || "#38bdf8") + '">' + esc(n.name || p.name) + "</b>" +
        "<span>" + esc(ageOf(n.ts)) + "</span></div>" +
        '<span class="tag" style="border-color:' + col + '66;color:' + col + ';background:' + col + '14">' + esc(tag) + "</span>" +
      "</div>" +
      '<div class="card-body">' + esc(n.text || "") + "</div>" +
      '<button class="del" type="button"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg> امسح</button>';
    card.querySelector(".del").addEventListener("click", async () => {
      try{
        await deleteDoc(doc(db, "users", uid, "memory", n.id));
        notes = notes.filter(x => x.id !== n.id);
        renderMemory();
        toast("اتمسحت.");
      }catch(e){ toast("مش قادر أمسح: " + ((e && e.message) || "خطأ")); }
    });
    box.appendChild(card);
  });
}

/* ================= الإدارة ================= */
const COLORS = ["#f8b820", "#2dd4c0", "#f472b6", "#a78bfa", "#38bdf8"];

function renderAdmin(){
  if(!(me && me.role === "admin")) return;
  const tabs = $("adminTabs");
  const body = $("adminBody");
  if(!tabs || !body) return;
  const list = allPersonas();
  if(!adminSel || !list.some(p => p.id === adminSel)) adminSel = list[0] ? list[0].id : null;
  tabs.innerHTML = list.map(p =>
    '<button class="ptab' + (p.id === adminSel ? " on" : "") + '" data-p="' + esc(p.id) + '" type="button">' +
      faceSVG(p.face || p.id, p.color || "#38bdf8", 40) + "<span>" + esc(p.name) + "</span></button>"
  ).join("");
  tabs.querySelectorAll(".ptab").forEach(b => {
    b.addEventListener("click", () => { adminSel = b.dataset.p; renderAdmin(); });
  });
  if(!list.length){
    body.innerHTML = '<p class="hint">مفيش شخصيات في قاعدة البيانات.</p>';
    return;
  }
  const p = list.find(x => x.id === adminSel);
  const color = p.color || "#38bdf8";
  body.innerHTML =
    '<div class="section">' +
      "<h3>الهوية</h3>" +
      '<div class="grid2">' +
        '<label class="fld"><span>الاسم</span><input data-f="name" type="text" value="' + esc(p.name || "") + '"></label>' +
        '<label class="fld"><span>الدور</span><input data-f="specialty" type="text" value="' + esc(p.specialty || "") + '"></label>' +
      "</div>" +
      '<div class="fld"><span>لون الشخصية</span><div class="swatches" id="swatches">' +
        COLORS.map(c => '<button class="sw' + (c.toLowerCase() === String(color).toLowerCase() ? " on" : "") +
          '" data-c="' + c + '" type="button" style="background:' + c + '" aria-label="' + c + '"></button>').join("") +
      "</div></div>" +
      '<label class="fld"><span>تعليمات الشخصية</span>' +
        '<textarea data-f="systemPrompt" class="sys">' + esc(p.systemPrompt || "") + "</textarea></label>" +
      '<details class="more" style="background:rgba(9,11,22,.55)"><summary>قيود إضافية (اختياري)</summary>' +
        '<div class="more-body"><textarea data-f="constraints" class="sys" style="min-height:80px" placeholder="سيبه فاضي ومفيش حاجة ممنوعة">' + esc(p.constraints || "") + "</textarea></div></details>" +
    "</div>" +
    '<div class="section">' +
      "<h3>الصلاحيات</h3>" +
      '<div class="toggle-row"><span>البحث في الإنترنت</span><button class="sw-btn' + (p.allowSearch === true ? " on" : "") + '" data-t="allowSearch" type="button" aria-label="البحث في الإنترنت"></button></div>' +
      '<div class="toggle-row"><span>تشغيل الكود</span><button class="sw-btn' + (p.allowCode === true ? " on" : "") + '" data-t="allowCode" type="button" aria-label="تشغيل الكود"></button></div>' +
      '<div class="toggle-row"><span>مفعّلة في الغرفة</span><button class="sw-btn' + (p.enabled !== false ? " on" : "") + '" data-t="enabled" type="button" aria-label="مفعّلة"></button></div>' +
    "</div>" +
    '<div class="section" id="adminMore">' +
      "<h3>أدوات الإدارة</h3>" +
      '<details class="more"><summary>الغرفة — مين يرد</summary><div class="more-body" id="roomModes"></div></details>' +
      '<details class="more"><summary>المستخدمين</summary><div class="more-body" id="usersList"><p class="hint">بيحمّل…</p></div></details>' +
      '<details class="more"><summary>كل ملاحظات الذاكرة</summary><div class="more-body" id="memAdmin"></div></details>' +
    "</div>" +
    '<div class="savebar"><button class="btn-teal" id="savePersona" type="button">تم الحفظ</button></div>';

  const card = body;
  const ta = card.querySelector('textarea[data-f="systemPrompt"]');
  const fitTa = el => { el.style.height = "auto"; el.style.height = Math.min(Math.max(el.scrollHeight, 136), 320) + "px"; };
  if(ta){ fitTa(ta); ta.addEventListener("input", () => fitTa(ta)); }
  card.querySelectorAll("#swatches .sw").forEach(sw => {
    sw.addEventListener("click", () => {
      card.querySelectorAll("#swatches .sw").forEach(x => x.classList.toggle("on", x === sw));
      card.dataset.color = sw.dataset.c;
    });
  });
  card.dataset.color = color;
  card.querySelectorAll(".sw-btn").forEach(btn => {
    btn.addEventListener("click", () => btn.classList.toggle("on"));
  });

  $("savePersona").addEventListener("click", async ev => {
    const btn = ev.currentTarget;
    const data = { color: card.dataset.color || color };
    card.querySelectorAll("[data-f]").forEach(inp => { data[inp.dataset.f] = inp.value; });
    card.querySelectorAll(".sw-btn").forEach(b => { data[b.dataset.t] = b.classList.contains("on"); });
    btn.disabled = true;
    try{
      await setDoc(doc(db, "personas", p.id), data, { merge: true });
      await loadPersonas();
      renderAdmin();
      toast("اتحفظ. التغيير شغال دلوقتي لكل المستخدمين.");
    }catch(e){
      toast("مش قادر أحفظ: " + ((e && e.message) || "خطأ"));
      btn.disabled = false;
    }
  });

  renderRoomAdmin();
  const det = card.querySelectorAll("#adminMore details.more");
  det[1].addEventListener("toggle", () => { if(det[1].open) loadUsers(); });
  det[2].addEventListener("toggle", () => { if(det[2].open) loadMemoryAdmin(); });
}

function renderRoomAdmin(){
  const box = $("roomModes");
  if(!box) return;
  const modes = [
    { v: "auto", t: "المنسّق يختار", d: "واحد أو اتنين حسب التخصص" },
    { v: "all", t: "التلاتة يردوا", d: "كل رسالة تاخد ٣ ردود" },
    { v: "fixed", t: "أنا أختار", d: "اللي تعلم عليه بس" }
  ];
  box.innerHTML = '<div class="radio-list">' + modes.map(m =>
    '<label><input type="radio" name="roomMode" value="' + m.v + '"' + (roomCfg.mode === m.v ? " checked" : "") + "> <b>" + m.t + "</b> — " + m.d + "</label>"
  ).join("") + "</div>" +
  '<div class="check-list" id="fixedWho"' + (roomCfg.mode === "fixed" ? "" : " hidden") + ">" +
    enabledPersonas().map(p => '<label><input type="checkbox" value="' + esc(p.id) + '"' + ((roomCfg.who || []).indexOf(p.id) >= 0 ? " checked" : "") + "> " + esc(p.name) + "</label>").join("") +
  "</div>" +
  '<button class="btn primary" id="saveRoom" type="button" style="width:100%;margin-top:10px">حفظ</button>';

  box.querySelectorAll("input[name=roomMode]").forEach(r => {
    r.onchange = () => { const w = $("fixedWho"); if(w) w.hidden = r.value !== "fixed"; };
  });
  $("saveRoom").addEventListener("click", async () => {
    const mode = (document.querySelector("input[name=roomMode]:checked") || {}).value || "auto";
    const who = Array.from($("fixedWho").querySelectorAll("input:checked")).map(i => i.value);
    try{
      await setDoc(doc(db, "config", "app"), { room: { mode, who } }, { merge: true });
      roomCfg = { mode, who };
      toast("اتحفظ.");
    }catch(e){ toast("مش قادر أحفظ: " + ((e && e.message) || "خطأ")); }
  });
}

async function loadMemoryAdmin(){
  const box = $("memAdmin");
  if(!box) return;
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
      row.innerHTML = "<h4 style='margin:0 0 8px;font-size:13px'><span class='dot' style='display:inline-block;width:8px;height:8px;border-radius:50%;background:" + esc(p.color || "#888") + "'></span> " +
        esc(n.name || p.name) + ' <span class="badge">' + esc(new Date(n.ts || 0).toLocaleDateString("ar-EG")) + "</span></h4>" +
        '<input data-nf type="text" value="' + esc(n.text || "") + '">' +
        '<div style="margin-top:8px;display:flex;gap:8px"><button class="mini" data-save type="button">حفظ</button><button class="mini danger" data-del type="button">حذف</button></div>';
      row.querySelector("[data-save]").onclick = async () => {
        try{
          await updateDoc(doc(db, "users", uid, "memory", d.id), { text: row.querySelector("[data-nf]").value });
          toast("اتحفظت.");
        }catch(e){ toast("مش قادر: " + ((e && e.message) || "خطأ")); }
      };
      row.querySelector("[data-del]").onclick = async () => {
        try{
          await deleteDoc(doc(db, "users", uid, "memory", d.id));
          notes = notes.filter(x => x.id !== d.id);
          loadMemoryAdmin();
          toast("اتحذفت.");
        }catch(e){ toast("مش قادر: " + ((e && e.message) || "خطأ")); }
      };
      box.appendChild(row);
    });
  }catch(e){
    box.innerHTML = '<p class="hint">مش قادر أقرا الذاكرة: ' + esc((e && e.message) || "") + "</p>";
  }
}

async function loadUsers(){
  const box = $("usersList");
  if(!box) return;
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

/* ================= شيت الحساب ================= */
function openSheet(html){
  const host = $("sheetHost");
  host.innerHTML = '<div class="sheet"><div class="sheet-card">' + html + "</div></div>";
  host.querySelector(".sheet").addEventListener("click", ev => {
    if(ev.target.classList.contains("sheet")) closeSheets();
  });
  host.querySelectorAll("[data-close]").forEach(b => b.addEventListener("click", closeSheets));
}
function closeSheets(){ const host = $("sheetHost"); if(host) host.innerHTML = ""; }

$("accountBtn").addEventListener("click", () => {
  const role = me && me.role === "admin" ? "أدمن" : "مستخدم";
  openSheet(
    '<div class="sheet-head"><b>حسابك</b><button class="icon-btn" data-close type="button">✕</button></div>' +
    '<div class="who">' + esc((me && me.email) || "") + ' <span class="badge' + (role === "أدمن" ? " admin" : "") + '">' + role + "</span></div>" +
    '<button class="row" type="button" id="exportBtn">⬇️ تصدير المحادثة</button>' +
    '<button class="row danger" type="button" id="logoutBtn">🚪 خروج</button>'
  );
  $("logoutBtn").addEventListener("click", () => { closeSheets(); signOut(auth); });
  $("exportBtn").addEventListener("click", exportThread);
});

function exportThread(){
  const txt = threadToText(msgs, enabledPersonas()) || "الغرفة فاضية.";
  const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "zynex-" + new Date().toISOString().slice(0, 10) + ".txt";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  closeSheets();
}

document.addEventListener("keydown", ev => { if(ev.key === "Escape") closeSheets(); });

/* ================= نسخ الكود ================= */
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

/* ================= إقلاع الواجهة ================= */
if(!$("heroLogo").innerHTML) $("heroLogo").innerHTML = BRAIN_SVG;
renderLoginFaces();
renderSuggestions();
