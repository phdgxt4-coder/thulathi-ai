/* =====================================================================
   ZYNEX — واجهة المستخدم
   مبنية على تصميم "clean" (ds.css + سبع شاشات). كل القيم من نظام التصميم.
   البيانات كلها حقيقية: Firebase Auth + Firestore + مسار الرد على السيرفر.
   ===================================================================== */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, signOut, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, collection, query, orderBy, limit,
  onSnapshot, addDoc, deleteDoc, getDocs
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js";
import * as L from "./logic.js?v=66";
import * as APK from "./apk.js?v=74";

/* ===================== أدوات ===================== */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const arNum = n => String(n).replace(/[0-9]/g, d => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
const timeOf = ts => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(Number(ts) || Date.now()));

/* الأيقونات: نفس مسارات ملفات التصميم */
const SVG = {
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="5" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.1" fill="currentColor" stroke="none"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5z"/><path d="M13.5 6.5L17.5 10.5"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v10"/><path d="M8 11l4 4 4-4"/><path d="M4 19h16"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M6.5 7l.8 11.2A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.8L17.5 7"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="#8a8a8a" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24" fill="none" stroke="#8a8a8a" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/><path d="M4 4l16 16"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>'
};
function icon(name, size){
  const s = SVG[name] || "";
  return size ? s.replace("<svg", '<svg width="' + size + '" height="' + size + '"') : s;
}

/* ألوان الشخصيات من نظام التصميم، وأي شخصية خامسة بتاخد لونها من بياناتها */
const TONE = { max: "mx", leo: "ly", iris: "ir", ages: "ag" };
const initialOf = p => { const n = String((p && p.name) || "").trim(); return n ? n.charAt(0) : "؟"; };
function avatar(p, size){
  if(!p) return "";
  const tone = TONE[p.id] || "";
  const cls = "av" + (size ? " " + size : "") + (tone ? " " + tone : "");
  const style = tone ? "" : ' style="background:' + esc(p.color || "#5b6b7c") + '"';
  return '<span class="' + cls + '"' + style + ">" + esc(initialOf(p)) + "</span>";
}

let toastTimer = null;
function toast(msg){
  let t = $("toast");
  if(!t){
    t = document.createElement("div");
    t.id = "toast"; t.className = "toast"; t.hidden = true;
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

/* ===================== الحالة ===================== */
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let uid = null, me = null;
let personas = [];
let msgs = [], notes = [], drafts = [];
let prefs = { search: true, code: true, memory: false };
let unsubMsgs = null, unsubNotes = null;
let busy = false, view = "room", target = "auto", memFilter = "";
let stick = true;

const ROUTER = { id: "zynex", name: "ZYNEX", base: "https://thulathi-ai.vercel.app/v1", model: "" };

/* أدوات جيت هب بتظهر للشخصيات بس لو السيرفر عنده مفتاح متظبط */
let ghReady = false;
(function ghProbe(){
  const base = ROUTER.base.replace(/\/v1\/?$/, "");
  fetch(base + "/api/github").then(r => r.json()).then(j => { ghReady = !!(j && j.configured); }).catch(() => { ghReady = false; });
})();
const FAIL_LINE = "مش قادر أرد دلوقتي. جرّب تاني بعد شوية.";
/* خدمة بناء الـAPK: GitHub Actions على ريبو خاص — كل المنطق في apk.js */

const allPersonas = () => personas.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
const enabledPersonas = () => allPersonas().filter(p => p.enabled !== false);
const personaById = id => personas.find(p => p.id === id)
  || (L.DEFAULT_PERSONAS || []).find(p => p.id === id)
  || { id: id, name: id };
const namesLine = () => allPersonas().map(p => p.name).join(" و");

/* صلاحية فعّالة = مفتاح المستخدم العام × صلاحية الشخصية */
function eff(p, key){
  const map = { search: "allowSearch", code: "allowCode", memory: "allowMemory" };
  return prefs[key] !== false && p[map[key]] !== false;
}

/* ===================== الدخول ===================== */
const AUTH_ERRORS = {
  "auth/invalid-email": "البريد مش مكتوب صح.",
  "auth/missing-password": "اكتب كلمة المرور.",
  "auth/weak-password": "كلمة المرور ضعيفة، ٦ حروف على الأقل.",
  "auth/email-already-in-use": "البريد ده معمول بيه حساب قبل كده. دوس «دخول».",
  "auth/invalid-credential": "البريد أو كلمة المرور مش صح.",
  "auth/wrong-password": "كلمة المرور مش صح.",
  "auth/user-not-found": "مفيش حساب بالبريد ده.",
  "auth/too-many-requests": "محاولات كتير. استنى شوية وجرب تاني.",
  "auth/network-request-failed": "النت قطع. جرب تاني."
};
const authError = e => AUTH_ERRORS[(e && e.code) || ""] || "حصل خطأ. جرب تاني.";
let authMode = "in";

function setAuthMode(mode){
  authMode = mode;
  $("authSeg").querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.mode === mode));
  $("authBtnText").textContent = mode === "in" ? "دخول" : "إنشاء حساب";
  $("switchMode").textContent = mode === "in" ? "إنشاء حساب جديد" : "ادخل بحساب موجود";
  $("pass").autocomplete = mode === "in" ? "current-password" : "new-password";
  $("authErr").textContent = "";
  document.querySelector(".forgot").hidden = mode === "up";
}
$("authSeg").addEventListener("click", ev => {
  const b = ev.target.closest("[data-mode]");
  if(b) setAuthMode(b.dataset.mode);
});
$("switchMode").addEventListener("click", () => setAuthMode(authMode === "in" ? "up" : "in"));
$("eyeBtn").innerHTML = icon("eye", 19);
$("eyeBtn").addEventListener("click", () => {
  const p = $("pass");
  const show = p.type === "password";
  p.type = show ? "text" : "password";
  $("eyeBtn").innerHTML = icon(show ? "eyeOff" : "eye", 19);
  $("eyeBtn").setAttribute("aria-label", show ? "إخفاء كلمة المرور" : "إظهار كلمة المرور");
});

$("authForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  const email = $("email").value.trim();
  const pass = $("pass").value;
  if(!email){ $("authErr").textContent = "اكتب بريدك."; return; }
  if(pass.length < 6){ $("authErr").textContent = "كلمة المرور ٦ حروف على الأقل."; return; }
  $("authBtn").disabled = true;
  $("authErr").textContent = "";
  try{
    if(authMode === "in"){
      await signInWithEmailAndPassword(auth, email, pass);
    }else{
      const cred = await createUserWithEmailAndPassword(auth, email, pass);
      await setDoc(doc(db, "users", cred.user.uid), {
        email: email, role: "user", disabled: false, createdAt: Date.now(),
        settings: { search: true, code: true, memory: false }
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
  if(!email){ $("authErr").textContent = "اكتب بريدك الأول."; return; }
  try{
    await sendPasswordResetEmail(auth, email);
    $("authErr").textContent = "";
    toast("بعتنا لينك استرجاع على " + email);
  }catch(e){ $("authErr").textContent = authError(e); }
});

/* ===================== الإقلاع ===================== */
onAuthStateChanged(auth, async user => {
  if(!user){
    uid = null; me = null; personas = []; msgs = []; notes = []; drafts = [];
    if(unsubMsgs){ unsubMsgs(); unsubMsgs = null; }
    if(unsubNotes){ unsubNotes(); unsubNotes = null; }
    $("appView").hidden = true;
    $("loginView").hidden = false;
    return;
  }
  uid = user.uid;
  try{
    let snap = await getDoc(doc(db, "users", uid));
    if(!snap.exists()){
      await setDoc(doc(db, "users", uid), {
        email: user.email || "", role: "user", disabled: false, createdAt: Date.now(),
        settings: { search: true, code: true, memory: false }
      });
      snap = await getDoc(doc(db, "users", uid));
    }
    me = snap.data() || {};
  }catch(e){
    $("loginView").hidden = false; $("appView").hidden = true;
    $("authErr").textContent = "مش قادر أقرا حسابك. جرب تاني.";
    return;
  }
  if(me.disabled === true){
    $("loginView").hidden = false; $("appView").hidden = true;
    $("authErr").textContent = "حسابك متوقف. كلم الأدمن.";
    await signOut(auth);
    return;
  }
  const s = me.settings || {};
  prefs = { search: s.search !== false, code: s.code !== false, memory: s.memory === true };
  APK.apkSetToken(me.ghToken || "");
  APK.apkRestoreJob();
  $("loginView").hidden = true;
  $("appView").hidden = false;
  await boot();
});

async function boot(){
  await loadPersonas();
  renderLoginAvatars();
  setView("room");
  watchThread();
  watchMemory();
}

async function loadPersonas(){
  try{
    const snap = await getDocs(query(collection(db, "personas"), orderBy("order")));
    personas = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  }catch(e){ personas = []; }
  if(!personas.length) personas = (L.DEFAULT_PERSONAS || []).map(p => Object.assign({}, p));
}

function renderLoginAvatars(){
  const list = (personas.length ? allPersonas() : (L.DEFAULT_PERSONAS || []).map(p => Object.assign({}, p))).slice(0, 4);
  $("loginAvatars").innerHTML = list.map(p => avatar(p)).join("");
  if(list.length) $("loginSub").textContent = "ادخل وكمّل شغلك مع " + list.map(p => p.name).join(" و") + " في غرفة واحدة.";
}

/* ===================== التنقل ===================== */
const HEAD = {
  room: { t: "الغرفة المشتركة", sub: () => "أنت و" + namesLine(), act: "more", label: "المزيد" },
  personas: { t: "الشخصيات", sub: () => "كل واحدة ليها لونها واسمها ودورها", act: "pencil", label: "تعديل" },
  memory: { t: "المخزن", sub: () => "اللي الشخصيات اتعلمته عنك، وتقدر تعدّله في أي وقت", act: "search", label: "بحث" },
  settings: { t: "الإعدادات", sub: () => "الحساب والصلاحيات والشخصيات", act: "pencil", label: "تعديل شخصية" }
};

function setView(next){
  view = next;
  ["room", "personas", "memory", "settings"].forEach(k => {
    const el = $("view" + k.charAt(0).toUpperCase() + k.slice(1));
    if(el) el.hidden = k !== next;
  });
  const isRoom = next === "room";
  $("composerWrap").hidden = !isRoom;
  $("chipsWrap").hidden = !isRoom;
  $("offBar").hidden = !(isRoom && !navigator.onLine);

  const h = HEAD[next];
  $("hdrTitle").textContent = h.t;
  $("hdrSub").textContent = h.sub();
  const act = $("hdrAction");
  act.innerHTML = icon(h.act, h.act === "search" ? 19 : 20);
  act.setAttribute("aria-label", h.label);

  document.querySelectorAll("nav .tab").forEach(b => b.classList.toggle("on", b.dataset.view === next));

  if(next === "personas") renderPersonas();
  if(next === "memory") renderMemory();
  if(next === "settings") renderSettings();
  if(isRoom){ renderThread(); renderRoomState(); scrollDown(true); }
}

document.addEventListener("click", ev => {
  const nav = ev.target.closest("[data-view]");
  if(nav) setView(nav.dataset.view);
  const f = ev.target.closest && ev.target.closest("[data-ferr]");
  if(f) f.classList.toggle("exp");
});

/* ===================== الشيت (تعديل / قائمة) ===================== */
function openSheet(html){
  closeSheet();
  const box = document.createElement("div");
  box.className = "sheet";
  box.id = "sheet";
  box.innerHTML = '<div class="sheet-in">' + html + "</div>";
  document.body.appendChild(box);
  box.addEventListener("click", ev => { if(ev.target === box) closeSheet(); });
  return box;
}
function closeSheet(){
  const b = $("sheet");
  if(b) b.remove();
}

/* ===================== الغرفة: الشرائط ===================== */
function renderChips(){
  const list = allPersonas();
  $("chips").innerHTML = list.map(p =>
    '<button class="chip' + (target === p.id ? " on" : "") + '" data-pick="' + esc(p.id) + '">' +
      avatar(p) + esc(p.name) + "</button>"
  ).join("");
  const box = $("chips"), wrap = $("chipsWrap");
  const more = box.scrollWidth - box.clientWidth > 4;
  wrap.classList.toggle("more", more);
  const on = box.querySelector(".chip.on");
  if(on){
    try{ on.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); }
    catch(e){ box.scrollLeft = on.offsetLeft - box.clientWidth / 2; }
  }
}
$("chips").addEventListener("click", ev => {
  const b = ev.target.closest("[data-pick]");
  if(!b) return;
  const id = b.dataset.pick;
  const p = personaById(id);
  if(p.enabled === false){ toast("الشخصية دي متوقفة. فعّلها من الإعدادات."); return; }
  target = target === id ? "auto" : id;
  renderChips();
  $("input").placeholder = target === "auto" ? "اكتب رسالتك…" : "بتكلم " + p.name + "…";
});
$("chips").addEventListener("scroll", () => {
  const box = $("chips");
  $("chipsWrap").classList.toggle("more", box.scrollWidth - box.clientWidth > 4 && Math.abs(box.scrollLeft) < box.scrollWidth - box.clientWidth - 6);
}, { passive: true });

/* ===================== الغرفة: الحالة ===================== */
const STARTERS = {
  leo: ["عندي خطأ في الكود ومش عارف سببه", "ليو يقرأ الرسالة، يلاقي السطر، ويصلّحه"],
  iris: ["اشرح لي الفرق بين async و await", "إيريس تشرح بمثال من الحياة قبل الكود"],
  max: ["رتّب لي يوم بكرة وذكّرني بالمهام", "ماكس يظبط الجدول ويحفظ اللي اتفقنا عليه"],
  ages: ["دوّر لي على آخر إصدار من React وقارنه", "Ages يدوّر على النت ويرجّع المصادر مع الإجابة"]
};

function renderRoomState(){
  const off = !navigator.onLine;
  const empty = !msgs.length && !drafts.length;
  $("offPanel").hidden = !off;
  $("offBar").hidden = !off;
  $("thread").hidden = off || empty;
  $("emptyState").hidden = off || !empty;
  const comp = $("composerForm");
  comp.classList.toggle("disabled", off);
  $("input").disabled = off;
  $("sendBtn").disabled = off || busy;
  $("attachBtn").disabled = off;
  $("input").placeholder = off ? "مستني الاتصال…"
    : (target === "auto" ? "اكتب رسالتك…" : "بتكلم " + personaById(target).name + "…");
  if(off) renderOffline();
  if(empty) renderEmpty();
  renderChips();
}

function renderEmpty(){
  const list = allPersonas();
  $("emptyStack").innerHTML = list.slice(0, 4).map(p => avatar(p, "xl")).join("");
  $("starters").innerHTML = list.map(p => {
    const s = STARTERS[p.id] || ["اسأل " + p.name + " أي حاجة في تخصصه", esc(p.specialty || "")];
    return '<button class="row" data-fill="' + esc(s[0]) + '">' + avatar(p) +
      '<span class="grow"><span class="t">' + esc(s[0]) + '</span><span class="s">' + esc(s[1]) + "</span></span>" +
      (me && me.role === "admin" ? '<span class="chev">' + icon("chev", 18) + "</span>" : "") + "</button>";
  }).join("");
}

function renderOffline(){
  const last = msgs.length ? timeOf(msgs[msgs.length - 1].ts) : "";
  const saved = msgs.filter(m => m.role === "assistant").length;
  $("offMeta").textContent = (last ? "آخر رسالة وصلت " + arNum(last) + " · " : "") +
    (saved ? arNum(saved) + " ردود محفوظة" : "مفيش ردود محفوظة");
}

/* ===================== الرسم: نصوص الرد ===================== */
function inlineMd(s){
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, '<span class="icode">$1</span>');
  t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>');
  return t;
}
function tableCells(line){
  return line.replace(/^\s*\|/, "").replace(/\|\s*$/, "").split("|").map(c => c.trim());
}
function isTableSep(line){
  return /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(line) && line.indexOf("|") > -1;
}
function mdText(chunk){
  const lines = String(chunk || "").split("\n");
  let html = "", list = null;
  const closeList = () => { if(list){ html += "</" + list + ">"; list = null; } };
  for(let i = 0; i < lines.length; i++){
    const line = lines[i].replace(/\s+$/, "");
    if(!line.trim()){ closeList(); continue; }
    if(line.indexOf("|") > -1 && i + 1 < lines.length && isTableSep(lines[i + 1])){
      closeList();
      const head = tableCells(line);
      let body = "";
      i += 2;
      while(i < lines.length && lines[i].indexOf("|") > -1 && lines[i].trim()){
        const cells = tableCells(lines[i]);
        body += "<tr>" + head.map((_, c) => "<td>" + inlineMd(cells[c] || "") + "</td>").join("") + "</tr>";
        i++;
      }
      i--;
      html += '<div class="tbl"><table><thead><tr>' +
        head.map(c => "<th>" + inlineMd(c) + "</th>").join("") + "</tr></thead><tbody>" + body + "</tbody></table></div>";
      continue;
    }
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

/* ===================== الرسم: بلوك الكود ===================== */
function codeExt(lang){
  const m = { js: "js", javascript: "js", jsx: "jsx", ts: "ts", typescript: "ts", tsx: "tsx", py: "py", python: "py",
    html: "html", css: "css", json: "json", sh: "sh", bash: "sh", shell: "sh", sql: "sql", java: "java",
    c: "c", cpp: "cpp", "c++": "cpp", cs: "cs", go: "go", php: "php", rb: "rb", ruby: "rb",
    md: "md", markdown: "md", yml: "yml", yaml: "yaml", txt: "txt", text: "txt" };
  return m[String(lang || "").toLowerCase()] || "txt";
}
function fileFromText(t){
  const m = String(t || "").match(/([A-Za-z0-9_\-]+\.[A-Za-z0-9]{1,5})\b/);
  const ok = /(js|jsx|ts|tsx|py|html|css|json|sh|sql|java|cpp|cs|go|php|rb|md|yml|yaml|txt)$/i;
  return m && ok.test(m[1]) ? m[1] : "";
}
function isLongCode(code){
  const c = String(code || "");
  return c.split("\n").length >= 8 || c.length >= 320;
}
function codeBlockHtml(lang, code, tool, fileName){
  const label = String(lang || "code");
  const name = fileName || fileFromText(code) || ("zynex-code." + codeExt(lang));
  const long = isLongCode(code);
  const head = '<div class="code-top">' +
    '<span class="nm">' + esc(name) + "</span>" +
    '<span class="lang">' + esc(label.charAt(0).toUpperCase() + label.slice(1)) + "</span>" +
    '<span class="sp"></span>' +
    '<button class="cbtn" type="button" data-copy aria-label="نسخ الكود">' + icon("copy", 13) + "<span>نسخ</span></button>" +
    (long ? '<button class="cbtn" type="button" data-dl="' + esc(name) + '" aria-label="تحميل الملف">' + icon("download", 13) + "<span>تحميل</span></button>" : "") +
    "</div>";
  const out = tool ? '<div class="code-out"><b>الناتج</b>\n' + esc(tool.output || "(مفيش ناتج)") + "</div>" : "";
  return '<div class="code">' + head + "<pre><code>" + esc(code) + "</code></pre>" + out + "</div>";
}

function sourcesHtml(tool){
  if(!tool || tool.type !== "search" || !tool.results || !tool.results.length) return "";
  return '<div class="note"><b>المصادر</b><div class="srcs">' +
    tool.results.map((r, i) => '<a href="' + esc(r.url) + '" target="_blank" rel="noopener noreferrer">[' + arNum(i + 1) + "] " + esc(r.title || r.url) + "</a>").join("") +
    "</div></div>";
}

function githubHtml(tool){
  if(!tool || tool.type !== "github" || !tool.actions || !tool.actions.length) return "";
  return '<div class="note"><b>جيت هب</b><div class="srcs">' +
    tool.actions.map(x => {
      const label = esc(String((x && (x.summary || x.error)) || "من غير نتيجة"));
      return (x && x.url)
        ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + label + "</a>"
        : "<span>" + label + "</span>";
    }).join("") +
    "</div></div>";
}

const MARKER_LINE = /(^|\n)[ \t]*\[\[[^\]\n]{1,140}\]\][ \t]*(?=\n|$)/g;
function bodyHtml(text, tool){
  text = String(text || "").replace(MARKER_LINE, "$1");
  text = text.replace(/\[\[عدل:[\s\S]*?\[\[\/عدل\]\]/g, "");
  text = text.replace(/\[\[\/?(?:ابني|عدل|اقرا|ابحث|ملفات|كود|بحث|ملاحظة)[^\]]*\]\]/g, "");
  text = text.replace(/\[\[عدل:[\s\S]*?\[\[\/عدل\]\]/g, "");
  text = text.replace(/\[\[\/?(?:ابني|عدل|اقرا|ابحث|ملفات|كود|بحث|ملاحظة)[^\]]*\]\]/g, "");
  text = text.replace(/\[\[عدل:[\s\S]*?\[\[\/عدل\]\]/g, "");
  text = text.replace(/\[\[\/?(?:ابني|عدل|اقرا|ابحث|ملفات|كود|بحث|ملاحظة)[^\]]*\]\]/g, "");
  const parts = String(text || "").split(/```/);
  const segs = [];
  for(let i = 0; i < parts.length; i++){
    if(i % 2 === 1){
      const raw = parts[i].replace(/^\n/, "");
      const nl = raw.indexOf("\n");
      const lang = nl > -1 ? raw.slice(0, nl).trim() : "";
      const code = (nl > -1 ? raw.slice(nl + 1) : raw).replace(/\n$/, "");
      segs.push({ type: "code", lang: lang, code: code, tool: null });
    }else if(parts[i].trim()){
      segs.push({ type: "text", text: parts[i].replace(/^\n+|\n+$/g, "") });
    }
  }
  if(tool && tool.type === "code"){
    const want = String(tool.code || "").replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean).join("\n");
    let idx = -1;
    for(let i = segs.length - 1; i >= 0; i--){
      if(segs[i].type !== "code") continue;
      const have = String(segs[i].code || "").replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean).join("\n");
      if(want && (have === want || have.endsWith(want) || want.endsWith(have))){ idx = i; break; }
    }
    if(idx === -1){
      for(let i = segs.length - 1; i >= 0; i--){
        if(segs[i].type === "code" && /^(js|javascript)$/i.test(String(segs[i].lang || ""))){ idx = i; break; }
      }
    }
    if(idx === -1) for(let i = segs.length - 1; i >= 0; i--){ if(segs[i].type === "code"){ idx = i; break; } }
    if(idx > -1) segs[idx].tool = tool;
    else segs.push({ type: "code", lang: "js", code: tool.code || "", tool: tool });
  }
  let usedMark = false;
  const fileMark = (String(text || "").match(/(?:ملف|الملف|اسم الملف)\s*[:：]?\s*([A-Za-z0-9_\-]+\.[A-Za-z0-9]{1,5})/) || [])[1] || "";
  let html = segs.map(s => {
    if(s.type === "code"){
      const nm = (!usedMark && fileMark) ? (usedMark = true, fileMark) : fileFromText(s.code);
      return codeBlockHtml(s.lang, s.code, s.tool, nm);
    }
    return mdText(s.text);
  }).join("");
  html += sourcesHtml(tool);
  html += githubHtml(tool);
  return html;
}

async function copyText(text){
  try{
    if(navigator.clipboard && window.isSecureContext){ await navigator.clipboard.writeText(text); return true; }
  }catch(e){}
  try{
    const ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly", "");
    ta.style.position = "fixed"; ta.style.top = "-1000px"; ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select(); ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    if(ok) return true;
  }catch(e){}
  return false;
}
function downloadText(name, text){
  try{
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.rel = "noopener";
    document.body.appendChild(a); a.click();
    setTimeout(() => { try{ URL.revokeObjectURL(url); }catch(e){} a.remove(); }, 2000);
    return true;
  }catch(e){ return false; }
}
function flashBtn(btn, text){
  const span = btn.querySelector("span");
  if(!span) return;
  if(!btn.__old) btn.__old = span.textContent;
  span.textContent = text;
  btn.classList.add("done");
  clearTimeout(btn.__t);
  btn.__t = setTimeout(() => { span.textContent = btn.__old; btn.classList.remove("done"); }, 1800);
}

/* نسخ/تحميل: تفويض واحد على الحاوية، بيفضل شغال بعد كل رسم */
$("thread").addEventListener("click", async ev => {
  const copy = ev.target.closest("[data-copy]");
  if(copy){
    const code = copy.closest(".code").querySelector("pre code");
    if(!code) return;
    const ok = await copyText(code.innerText);
    if(ok){ flashBtn(copy, "اتنسخ"); return; }
    try{
      const r = document.createRange(); r.selectNodeContents(code);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }catch(e){}
    flashBtn(copy, "اختار وانسخ");
    toast("المتصفح منع النسخ التلقائي — الكود متحدد، اضغط نسخ.");
    return;
  }
  const dl = ev.target.closest("[data-dl]");
  if(dl){
    const code = dl.closest(".code").querySelector("pre code");
    if(!code) return;
    const name = dl.dataset.dl || "zynex-code.txt";
    if(downloadText(name, code.innerText)){ flashBtn(dl, "اتحمّل"); toast("اتحمّل: " + name); }
    else toast("مش قادر أنزّل الملف — حدد الكود وانسخه.");
  }
});

/* ===================== الرسم: الرسائل ===================== */
function stripSources(text){
  const t = String(text || "");
  const re = /(^|\n)[ \t*#_>\-]*(?:المصادر|مصادر|المراجع|sources)[ \t*:：_]*\n/gi;
  let m, last = null;
  while((m = re.exec(t)) !== null){ last = m; }
  if(!last) return t;
  const cut = t.slice(0, last.index).trim();
  return cut.length >= 40 ? cut : t;
}

function stripSpeaker(text, name){
  let t = String(text || "").replace(/^[\s\u200e\u200f]+/, "");
  const names = allPersonas().map(x => String(x.name || "")).filter(Boolean);
  for(const n of names){
    for(const sep of [":", "："]){
      if(t.indexOf(n + sep) === 0) return t.slice((n + sep).length).replace(/^[\s\u200e\u200f]+/, "");
    }
  }
  return t;
}

function sizeText(bytes){
  const n = Number(bytes || 0);
  if(!n) return "";
  if(n < 1024 * 1024) return arNum(Math.max(1, Math.round(n / 1024))) + " كيلو";
  return arNum((n / (1024 * 1024)).toFixed(1)) + " ميجا";
}
const FILE_STATE = {
  uploading: "بيرفع…",
  opening: "بيفك الملف…",
  ready: "مفكوك",
  building: "بيتبني…",
  built: "النسخة جاهزة",
  error: "وقف",
  failed: "وقف",
  unsupported: "مش مدعوم",
  pending: "مستني المفتاح"
};
function fileErrLine(f){
  const st = f.stage || "";
  if(st === "build") return "البناء وقف. الكود مش اتجمع.";
  if(st === "sign") return "التوقيع وقف. النسخة مش اتوقعت.";
  if(st === "open") return "الفك وقف. الملف مش اتفتح.";
  return f.error ? String(f.error) : "العملية وقفت. جرّب تاني.";
}
const STAGE_BADGE = { build: "البناء وقف", sign: "التوقيع وقف", open: "الفك وقف" };
function fileRow(m){
  const f = m.file || {};
  const st = f.state || "uploading";
  const active = st === "uploading" || st === "opening" || st === "building";
  const pct = Math.max(0, Math.min(100, Number(f.pct) || 0));
  const label = ((st === "error" || st === "failed") && f.stage && STAGE_BADGE[f.stage])
    ? STAGE_BADGE[f.stage]
    : (FILE_STATE[st] || "");
  const meta = [sizeText(f.size), f.files ? arNum(f.files) + " ملف" : ""].filter(Boolean).join(" · ");
  const building = st === "building";
  const bar = building
    ? '<span class="fbar indet" role="progressbar" aria-valuetext="بيتبني"><i style="width:100%"></i></span>'
    : (active
      ? '<span class="fbar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + (pct || 6) + '%"></i></span>'
      : "");
  const errText = (st === "error" || st === "failed") ? fileErrLine(f) : "";
  const err = errText
    ? '<span class="ferr" data-ferr="1" title="' + esc(errText) + '">' + esc(errText) + "</span>"
    : "";
  let acts = "";
  if(st === "ready" && f.job){
    acts = '<span class="facts"><button class="fbtn" type="button" data-apk-build="' + esc(f.job) + '">' + icon("gear", 15) + "ابنِ ووقّع</button></span>";
  }else if(st === "built" && f.job){
    acts = '<span class="facts"><button class="fbtn" type="button" data-apk-dl="' + esc(f.job) + '">' + icon("download", 15) + "نزّل النسخة</button></span>";
  }
  return '<div class="me"><div class="bubble filebubble"><div class="filecard">' +
    '<span class="ficon">' + icon("file", 20) + "</span>" +
    '<span class="fgrow"><span class="fname">' + esc(f.name || "ملف") + "</span>" +
    (meta ? '<span class="fsize">' + esc(meta) + "</span>" : "") + "</span>" +
    (label ? '<span class="badge">' + esc(label) + "</span>" : "") +
    bar + err + "</div>" + acts + "</div></div>";
}
function markBuiltCard(){
  const j = APK.apkJob();
  const job = j && j.id;
  if(!job) return;
  const m = msgs.slice().reverse().find(x => x.file && x.file.job === job);
  if(!m) return;
  m.file.state = "built";
  m.file.pct = 100;
  renderThread();
  if(m.id){ try{ setDoc(doc(threadCol(), m.id), { file: m.file }, { merge: true }); }catch(e){} }
}
function markCardFailed(stage){
  const j = APK.apkJob();
  const job = j && j.id;
  if(!job) return;
  const m = msgs.slice().reverse().find(x => x.file && x.file.job === job);
  if(!m) return;
  m.file.state = "error";
  m.file.stage = stage;
  renderThread();
}

function chatRow(m, isDraft){
  if(m.role === "user"){
    if(m.file) return fileRow(m);
    return '<div class="me"><div class="bubble">' + esc(m.text || "") + "</div></div>";
  }
  const p = personaById(m.persona);
  const name = m.name || p.name || m.persona;
  let body;
  if(m.__error) body = '<div class="body pending">' + esc(FAIL_LINE) + "</div>";
  else if(isDraft && !m.text) body = '<div class="body pending">بيكتب…</div>';
  else body = '<div class="body">' + bodyHtml(m.text, m.tool) + "</div>";
  return '<div class="msg"><div class="who">' + avatar(p) +
    '<span class="nm">' + esc(name) + "</span>" +
    '<span class="rl">' + esc(p.specialty || "") + "</span>" +
    (m.routed ? '<span class="badge">موجّه</span>' : "") +
    '<span class="tm">' + timeOf(m.ts) + "</span></div>" + body + "</div>";
}

function renderThread(){
  const box = $("thread");
  if(!box) return;
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  const all = msgs.concat(drafts);
  box.innerHTML = all.map(m => chatRow(m, !!m.__draft)).join("");
  const rows = box.querySelectorAll(".msg");
  drafts.forEach(d => { d.__el = null; });
  let mi = 0;
  all.forEach((m, i) => {
    if(m.role === "user") return;
    const row = rows[mi++];
    if(m.__draft && row) m.__el = row;
  });
  if(near) box.scrollTop = box.scrollHeight;
}

function paintDraft(d){
  if(!d.__el) return;
  const body = d.__el.querySelector(".body");
  if(!body) return;
  if(d.__error){ body.className = "body pending"; body.textContent = FAIL_LINE; }
  else { body.className = "body"; body.innerHTML = bodyHtml(d.text, d.tool); }
  if(stick) $("thread").scrollTop = $("thread").scrollHeight;
}

let scrollHooked = false;
function scrollDown(force){
  const box = $("thread");
  if(!box) return;
  if(!scrollHooked){
    scrollHooked = true;
    box.addEventListener("scroll", () => { stick = box.scrollHeight - box.scrollTop - box.clientHeight < 90; });
  }
  if(force || stick) box.scrollTop = box.scrollHeight;
}

/* ===================== الشخصيات ===================== */
const P_COPY = {
  max: { desc: "بيرتّب يومك، بيفكّرك بالمهام، وبيمسك أي حاجة إدارية أو كلام عام.", tags: ["تنظيم اليوم", "تذكير"] },
  leo: { desc: "بيكتب الكود ويصلّح الأخطاء، وبيراجع الشغل التقني سطر بسطر قبل ما تسلّمه.", tags: ["كتابة كود", "إصلاح أخطاء"] },
  iris: { desc: "بتشرح وتبسّط وتحضّر الدروس، وبتقف عند النقطة اللي مش واضحة لحد ما تفهمها.", tags: ["شرح", "تحضير دروس"] },
  ages: { desc: "بيدوّر على النت ويجيب المصادر والأسعار والمقارنات، وبيرجّع لينك كل مصدر مع الإجابة.", tags: ["بحث", "مصادر"] }
};
const TONE_HEX = { max: "#5b6b7c", leo: "#2f6f5e", iris: "#7a5a86", ages: "#96683f" };
const dotOf = p => TONE_HEX[p.id] || p.color || "#5b6b7c";

function renderPersonas(){
  const list = allPersonas();
  $("personasLead").textContent = (list.length === 4 ? "أربع شخصيات" : arNum(list.length) + " شخصيات") +
    " بيشتغلوا مع بعض في غرفة واحدة، وكل واحدة بتسلّم لزميلها لو السؤال مش في تخصصها.";
  $("personaList").innerHTML = list.map(p => {
    const c = P_COPY[p.id] || { desc: p.desc || ("شغل " + p.name + " في الغرفة: " + (p.specialty || "")), tags: p.tags || [p.specialty || ""] };
    return '<button class="row prow" data-persona="' + esc(p.id) + '">' + avatar(p, "lg") +
      '<span class="grow"><span class="nameline"><span class="nm">' + esc(p.name) + "</span>" +
        '<span class="dot" style="background:' + esc(dotOf(p)) + '"></span>' +
        '<span class="role">' + esc(p.specialty || "") + "</span></span>" +
        '<span class="desc">' + esc(c.desc) + "</span>" +
        '<span class="tags">' + (c.tags || []).filter(Boolean).map(t => '<span class="ptag">' + esc(t) + "</span>").join("") + "</span></span>" +
      (me && me.role === "admin" ? '<span class="chev">' + icon("chev", 18) + "</span>" : "") + "</button>";
  }).join("");
}

$("personaList").addEventListener("click", ev => {
  const b = ev.target.closest("[data-persona]");
  if(b) openPersonaSheet(b.dataset.persona);
});

/* ===================== المخزن ===================== */
function ageOf(ts){
  const d = Date.now() - Number(ts || 0), day = 86400000;
  if(d < day * 0.6) return "النهارده";
  if(d < day * 1.6) return "امبارح";
  return "من " + arNum(Math.max(2, Math.round(d / day))) + " أيام";
}

function renderMemory(){
  const box = $("memList");
  if(!box) return;
  const q = memFilter.trim();
  const list = q ? notes.filter(n => String(n.text || "").indexOf(q) > -1) : notes;
  $("memCount").textContent = (q ? arNum(list.length) + " من " + arNum(notes.length) : (notes.length === 1 ? "ملاحظة واحدة" : arNum(notes.length) + " ملاحظات"));
  if(!notes.length){
    box.innerHTML = '<div class="no-notes">الذاكرة فاضية دلوقتي. أي حاجة الشخصيات تتعلمها من كلامك هتظهر هنا.</div>';
    return;
  }
  if(!list.length){
    box.innerHTML = '<div class="no-notes">مفيش ملاحظة فيها «' + esc(q) + '».</div>';
    return;
  }
  box.innerHTML = list.map(n => {
    const p = personaById(n.persona);
    const who = n.source || (p && p.name) || "";
    return '<div class="row mrow">' +
      '<span class="grow"><span class="mtxt">' + esc(n.text || "") + "</span>" +
        '<span class="mmeta">' + (n.persona && n.persona !== "user" ? avatar(p) : "") +
        "<span>" + esc(who) + " · " + esc(ageOf(n.ts)) + " " + esc(arNum(timeOf(n.ts))) + "</span></span></span>" +
      '<button class="icobtn del" data-del="' + esc(n.id) + '" aria-label="حذف">' + icon("trash", 18) + "</button></div>";
  }).join("");
}

$("memList").addEventListener("click", async ev => {
  const b = ev.target.closest("[data-del]");
  if(!b) return;
  try{
    await deleteDoc(doc(db, "users", uid, "memory", b.dataset.del));
    toast("اتمسحت من المخزن.");
  }catch(e){ toast("مش قادر أمسح. جرب تاني."); }
});

function memSaveEnabled(){
  $("memSave").disabled = !$("memDraft").value.trim();
}
$("memDraft").addEventListener("input", memSaveEnabled);
$("memDraft").addEventListener("keydown", ev => { if(ev.key === "Enter"){ ev.preventDefault(); saveNote(); } });
$("memSave").addEventListener("click", saveNote);
async function saveNote(){
  const text = $("memDraft").value.trim();
  if(!text) return;
  try{
    await addDoc(memoryCol(), { text: text, name: "أنت", persona: "user", source: "أضفتها بنفسك", ts: Date.now(), uid: uid });
    $("memDraft").value = "";
    memSaveEnabled();
    toast("أُضيفت للمخزن.");
  }catch(e){ toast("مش قادر أضيف. جرب تاني."); }
}
$("memFilter").addEventListener("input", ev => { memFilter = ev.target.value; renderMemory(); });

/* ===================== الإعدادات ===================== */
const PERMS = [
  { key: "search", t: "البحث في النت", on: "Ages بيدوّر ويرجّع المصادر", off: "مقفول: الشخصيات بترد من معرفتها" },
  { key: "code", t: "كتابة الكود وتشغيله", on: "ليو بيكتب وينفّذ", off: "مقفول: ليو بيكتب من غير ما ينفّذ" },
  { key: "memory", t: "الحفظ في المخزن", on: "الشخصيات بتحفظ ملاحظات من كلامك", off: "مقفول: محدش بيحفظ حاجة من غير موافقتك" }
];

function renderSettings(){
  const list = allPersonas();
  $("setPersonas").innerHTML = list.map(p =>
    '<div class="row srow" data-edit="' + esc(p.id) + '">' + avatar(p) +
      '<span class="grow"><span class="t">' + esc(p.name) + '</span><span class="s">' + esc(p.specialty || "") + "</span></span>" +
      '<button class="sw' + (p.enabled !== false ? " on" : "") + '" data-enable="' + esc(p.id) + '" role="switch" aria-checked="' + (p.enabled !== false) + '" aria-label="تشغيل ' + esc(p.name) + '"' + (me && me.role === "admin" ? "" : " disabled") + "></button></div>"
  ).join("") + (me && me.role === "admin" ? "" : '<div class="row srow"><span class="grow"><span class="s">تشغيل الشخصيات من صلاحيات الأدمن.</span></span></div>');

  $("setPerms").innerHTML = PERMS.map(r => {
    const on = prefs[r.key] !== false;
    return '<div class="row srow"><span class="grow"><span class="t">' + r.t + '</span><span class="s">' + (on ? r.on : r.off) + "</span></span>" +
      '<button class="sw' + (on ? " on" : "") + '" data-perm="' + r.key + '" role="switch" aria-checked="' + on + '" aria-label="' + r.t + '"></button></div>';
  }).join("");

  $("setAccount").innerHTML =
    '<div class="row srow ltr"><span class="grow"><span class="t">البريد الإلكتروني</span><span class="s">' + esc((me && me.email) || "") + "</span></span></div>" +
    '<button class="row" data-acc="pass"><span class="grow"><span class="t">كلمة المرور</span><span class="s">ابعت لينك تغييرها على بريدك</span></span><span class="chev">' + icon("chev", 18) + "</span></button>" +
    '<button class="row" data-acc="out"><span class="grow"><span class="t">الخروج من الحساب</span></span><span class="chev">' + icon("chev", 18) + "</span></button>";

  const hasTok = !!(me && me.ghToken);
  $("setBuild").innerHTML =
    '<div class="row srow"><span class="grow"><span class="t">مفتاح GitHub</span><span class="s">' +
      (hasTok ? "متسجل على حسابك — اكتب مفتاح جديد لو حبيت تبدله" : "محتاج مفتاح عشان بناء الـ APK يشتغل") +
    "</span></span></div>" +
    '<button class="btn btn-primary" id="ghConnect" type="button">ربط جيت هب</button>' +
    '<div class="tfield"><input class="input" id="ghTok" type="password" dir="ltr" autocomplete="off" spellcheck="false" placeholder="ghp_…" aria-label="مفتاح GitHub">' +
    '<button class="btn btn-primary" id="ghTokSave" type="button">حفظ</button></div>';

  $("setFoot").textContent = "الصلاحيات دي بتتطبق على كل الشخصيات. صلاحية شخصية واحدة واسمها وتعليماتها تتعدل من صفحة الشخصيات.";
}

$("setPersonas").addEventListener("click", async ev => {
  const sw = ev.target.closest("[data-enable]");
  if(sw){
    ev.stopPropagation();
    const id = sw.dataset.enable;
    const p = personaById(id);
    const next = p.enabled === false;
    if(me && me.role !== "admin"){ toast("تعديل الشخصيات للأدمن بس."); return; }
    sw.classList.toggle("on", next);
    sw.setAttribute("aria-checked", next ? "true" : "false");
    try{
      await setDoc(doc(db, "personas", id), { enabled: next }, { merge: true });
      await loadPersonas();
      renderSettings();
      toast(next ? "اتفعّلت " + p.name : "اتوقفت " + p.name);
    }catch(e){ toast("مش قادر أحفظ. جرب تاني."); }
    return;
  }
  const row = ev.target.closest("[data-edit]");
  if(row) openPersonaSheet(row.dataset.edit);
});

$("setPerms").addEventListener("click", async ev => {
  const sw = ev.target.closest("[data-perm]");
  if(!sw) return;
  const key = sw.dataset.perm;
  prefs[key] = prefs[key] === false;
  renderSettings();
  try{
    await setDoc(doc(db, "users", uid), { settings: prefs }, { merge: true });
    toast("اتحفظت الصلاحية.");
  }catch(e){ toast("مش قادر أحفظ. جرب تاني."); }
});

$("setAccount").addEventListener("click", async ev => {
  const b = ev.target.closest("[data-acc]");
  if(!b) return;
  if(b.dataset.acc === "out"){ await signOut(auth); return; }
  try{
    await sendPasswordResetEmail(auth, (me && me.email) || "");
    toast("بعتنا لينك تغيير كلمة المرور على بريدك.");
  }catch(e){ toast("مش قادر أبعت اللينك. جرب تاني."); }
});

$("setBuild").addEventListener("click", async ev => {
  const c = ev.target.closest("#ghConnect");
  if(c){
    if(!uid || !auth.currentUser){ toast("سجل دخول الأول."); return; }
    try{
      const t = await auth.currentUser.getIdToken();
      window.open(location.origin + "/api/github-oauth?idToken=" + encodeURIComponent(t), "_blank");
    }catch(e){ toast("مش قادر أفتح صفحة الربط. جرب تاني."); }
    return;
  }
  const b = ev.target.closest("#ghTokSave");
  if(!b || !uid) return;
  const inp = $("ghTok");
  const v = (inp.value || "").trim();
  if(!v){ toast("اكتب المفتاح الأول."); return; }
  b.disabled = true;
  try{
    APK.apkSetToken(v);
    await setDoc(doc(db, "users", uid), { ghToken: v }, { merge: true });
    if(!me) me = {};
    me.ghToken = v;
    inp.value = "";
    renderSettings();
    toast("اتحفظ المفتاح.");
  }catch(e){ toast("مش قادر أحفظ. جرب تاني."); }
  finally{ b.disabled = false; }
});

if(/[?&]github=connected/.test(location.search)){ toast("اتربط حساب جيت هب."); }

/* ===================== شيتات ===================== */
function openPersonaSheet(id){
  const p = personaById(id);
  const box = openSheet(
    '<div class="sheet-head"><b>تعديل ' + esc(p.name) + '</b><button class="icobtn" data-close aria-label="إغلاق">' + icon("x", 18) + "</button></div>" +
    '<div class="field"><label class="label">الاسم</label><input class="input" id="psName" value="' + esc(p.name || "") + '"></div>' +
    '<div class="field"><label class="label">الدور</label><input class="input" id="psRole" value="' + esc(p.specialty || "") + '"></div>' +
    '<div class="field"><label class="label">تعليمات الشخصية</label><textarea class="input" id="psPrompt" rows="5">' + esc(p.systemPrompt || "") + "</textarea></div>" +
    (me && me.role === "admin" ? '<button class="btn btn-primary" id="psSave" type="button">حفظ</button>' : '<p class="foot-note">تعديل الشخصيات للأدمن بس.</p>')
  );
  box.querySelector("[data-close]").addEventListener("click", closeSheet);
  if(box.querySelector("#psSave")) box.querySelector("#psSave").addEventListener("click", async () => {
    if(me && me.role !== "admin"){ toast("تعديل الشخصيات للأدمن بس."); return; }
    const btn = box.querySelector("#psSave");
    btn.disabled = true;
    try{
      await setDoc(doc(db, "personas", id), {
        name: box.querySelector("#psName").value.trim(),
        specialty: box.querySelector("#psRole").value.trim(),
        systemPrompt: box.querySelector("#psPrompt").value
      }, { merge: true });
      await loadPersonas();
      closeSheet();
      renderPersonas(); renderSettings(); renderChips();
      toast("اتحفظت الشخصية.");
    }catch(e){ toast("مش قادر أحفظ. جرب تاني."); }
    finally{ btn.disabled = false; }
  });
}

function openRoomMenu(){
  const box = openSheet(
    '<div class="sheet-head"><b>الغرفة</b><button class="icobtn" data-close aria-label="إغلاق">' + icon("x", 18) + "</button></div>" +
    '<div class="card" style="margin-top:10px">' +
      '<button class="row" data-menu="new"><span class="grow"><span class="t">محادثة جديدة</span><span class="s">يمسح رسائل الغرفة ويبدأ من الأول</span></span></button>' +
      '<button class="row" data-menu="export"><span class="grow"><span class="t">تصدير المحادثة</span><span class="s">ملف نصي فيه كل الردود</span></span></button>' +
      '<button class="row" data-menu="out"><span class="grow"><span class="t">الخروج من الحساب</span></span></button>' +
    "</div>"
  );
  box.querySelector("[data-close]").addEventListener("click", closeSheet);
  box.addEventListener("click", async ev => {
    const b = ev.target.closest("[data-menu]");
    if(!b) return;
    const what = b.dataset.menu;
    closeSheet();
    if(what === "out"){ await signOut(auth); return; }
    if(what === "export"){ exportThread(); return; }
    if(what === "new"){
      if(!uid) return;
      try{
        const snap = await getDocs(threadCol());
        for(const d of snap.docs) await deleteDoc(d.ref);
        msgs = []; drafts = [];
        renderRoomState(); renderThread();
        toast("بدأت محادثة جديدة.");
      }catch(e){ toast("مش قادر أبدأ محادثة جديدة."); }
    }
  });
}

function exportThread(){
  const txt = (L.threadToText ? L.threadToText(msgs, allPersonas()) : "") || "الغرفة فاضية.";
  if(!downloadText("zynex-" + new Date().toISOString().slice(0, 10) + ".txt", txt)) toast("مش قادر أنزّل الملف.");
}

$("hdrAction").addEventListener("click", () => {
  if(view === "room"){ openRoomMenu(); return; }
  if(view === "memory"){
    const w = $("memFilterWrap");
    w.hidden = !w.hidden;
    if(!w.hidden){ $("memFilter").focus(); }
    else { memFilter = ""; $("memFilter").value = ""; renderMemory(); }
    return;
  }
  const first = allPersonas()[0];
  if(first) openPersonaSheet(first.id);
});

/* ===================== Firestore: المحادثة والمخزن ===================== */
function threadCol(){ return collection(db, "users", uid, "threads", "main", "messages"); }
function memoryCol(){ return collection(db, "users", uid, "memory"); }

function watchThread(){
  if(unsubMsgs) unsubMsgs();
  let firstSnap = true;
  unsubMsgs = onSnapshot(query(threadCol(), orderBy("ts")), snap => {
    msgs = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    renderRoomState();
    renderThread();
    scrollDown();
    if(firstSnap){ firstSnap = false; setTimeout(() => { apkReconcile(); }, 800); }
  }, () => { toast("مش قادر أقرا المحادثة."); });
}

function watchMemory(){
  if(unsubNotes) unsubNotes();
  unsubNotes = onSnapshot(query(memoryCol(), orderBy("ts", "desc"), limit(200)), snap => {
    notes = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    if(view === "memory") renderMemory();
  }, () => { notes = []; });
}

/* ===================== الإرسال والرد ===================== */
function localPick(text, preferred, ids){
  if(preferred && preferred !== "auto" && ids.indexOf(preferred) >= 0) return preferred;
  const t = String(text || "");
  const rules = [
    [/(كود|برمج|دالة|فانكشن|خطأ|ايرور|bug|code|javascript|python|react|api|sql|موقع|تطبيق|سيرفر)/i, "leo"],
    [/(اشرح|شرح|درس|امتحان|مذاكرة|معنى|الفرق بين|علّمني|علمني|explain)/i, "iris"],
    [/(ابحث|بحث|أخبار|اخبار|سعر|أسعار|اسعار|مصادر|أحدث|احدث|آخر إصدار|release|news|price)/i, "ages"]
  ];
  for(const r of rules){ if(r[0].test(t) && ids.indexOf(r[1]) >= 0) return r[1]; }
  return ids.indexOf("max") >= 0 ? "max" : ids[0];
}

function looseNotes(text){
  const out = [], keep = [];
  String(text || "").split("\n").forEach(line => {
    const m = line.match(/^\s*(?:[-*•]\s*)?(?:ملاحظة|ملحوظة|note)\s*[:：]\s*(.+)$/i);
    if(m && m[1] && m[1].trim().length >= 8){ out.push(m[1].trim().slice(0, 400)); return; }
    keep.push(line);
  });
  return { text: keep.join("\n").replace(/\n{3,}/g, "\n\n").trim(), notes: out };
}
const JUNK_NOTE = /^(تم\s|أضفت|اضفت|قمت|سأقوم|هذا الرد|هذه الإجابة|تم توفير|تم تشغيل|تم إنشاء|تم تقديم)/;

function firstJsBlock(text){
  const m = String(text || "").match(/```(js|javascript)\s*\n([\s\S]*?)```/i);
  return m ? String(m[2] || "").trim() : "";
}

function runJS(code, timeoutMs){
  return new Promise(resolve => {
    const src = "onmessage=function(e){var out=[];function log(){var a=[].slice.call(arguments).map(function(x){try{return typeof x==='object'?JSON.stringify(x):String(x)}catch(_){return String(x)}});out.push(a.join(' '))}console.log=log;console.info=log;console.error=log;var r;try{r=eval(e.data)}catch(err){out.push('خطأ: '+(err&&err.message))}if(r!==undefined)out.push('الناتج: '+String(r));postMessage(out.join('\\n'))};";
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const w = new Worker(url);
    const t = setTimeout(() => { try{ w.terminate(); }catch(e){} resolve({ ok: false, output: "الوقت خلص (٣ ثواني)." }); }, timeoutMs || 3000);
    w.onmessage = e => { clearTimeout(t); try{ w.terminate(); }catch(_){} resolve({ ok: true, output: String(e.data || "") }); };
    w.onerror = e => { clearTimeout(t); try{ w.terminate(); }catch(_){} resolve({ ok: false, output: "الكود ماشتغلش." }); };
    w.postMessage(code);
  });
}

async function send(){
  const el = $("input");
  const text = el.value.trim();
  if(!text || busy) return;
  if(!navigator.onLine){ toast("مفيش اتصال بالنت."); renderRoomState(); return; }
  const list = enabledPersonas();
  if(!list.length){ toast("فعّل شخصية واحدة على الأقل من الإعدادات."); return; }
  const ids = list.map(p => p.id);
  const speaker = L.pickPersona ? L.pickPersona(text, target, ids) : localPick(text, target, ids);
  let team = (L.pickTeam ? L.pickTeam(text, target, ids) : [speaker]) || [speaker];
  team = team.filter(id => ids.indexOf(id) >= 0).slice(0, 2);
  if(!team.length) team = [speaker];
  const routed = target === "auto";

  busy = true;
  $("sendBtn").disabled = true;
  el.value = ""; el.style.height = "";
  const userMsg = { role: "user", text: text, ts: Date.now() };
  msgs = msgs.concat([userMsg]);
  stick = true;
  renderRoomState(); renderThread(); scrollDown(true);

  try{
    const ref = await addDoc(threadCol(), { role: "user", persona: null, name: "أنا", text: text, uid: uid, ts: userMsg.ts });
    let history = msgs.map(m => ({ role: m.role, persona: m.persona, name: m.name, text: m.text }));
    for(const id of team){
      const ans = await answer(id, text, history, ref.id, routed);
      if(!ans) break;
      history = history.concat([ans]);
    }
  }catch(e){
    toast("مش قادر أبعت الرسالة. جرب تاني.");
  }finally{
    busy = false;
    renderRoomState(); renderThread();
  }
}

async function ghCall(call, who){
  const u = auth.currentUser;
  if(!u) return { ok: false, error: "signed_out", summary: "لازم تكون مسجل دخول عشان أدوات جيت هب تشتغل." };
  let idToken = "";
  try{ idToken = await u.getIdToken(); }catch(e){ return { ok: false, error: "no_token", summary: "مش قادر أجيب صلاحية الحساب." }; }
  const args = Object.assign({}, call.args || {}, { persona: who || "" });
  try{
    const res = await fetch(ROUTER.base.replace(/\/v1\/?$/, "") + "/api/github", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: idToken, action: call.action, args: args })
    });
    const j = await res.json().catch(() => null);
    if(!j) return { ok: false, error: "bad_response", summary: "السيرفر رجع رد مش مفهوم من أداة جيت هب." };
    return j;
  }catch(e){
    return { ok: false, error: "network", summary: "مش قادر أوصل لسيرفر الأدوات." };
  }
}

async function answer(personaId, text, history, userMsgId, routed, images){
  const p = personaById(personaId);
  const draft = { persona: personaId, name: p.name, text: "", __draft: true, routed: routed, ts: Date.now() };
  drafts.push(draft);
  renderThread();
  stick = true; scrollDown(true);

  const canSearch = eff(p, "search"), canCode = eff(p, "code"), canMem = eff(p, "memory");
  const mem = canMem ? L.memoryBlock(notes, 12, 1200) : "";
  const voiceRule = (target && target !== "auto")
    ? "\n\nالمستخدم اختارك انت بالاسم (" + p.name + "). رد انت بنفسك وبأسلوبك وتخصصك، وماتسندش السؤال لشخصية تانية، وماتكتبش رد بدل حد غيرك."
    : "\n\nرد انت بس. ماتبدأش ردك باسمك ولا باسم أي شخصية تانية، وماتكتبش رد بدل حد غيرك.";
  const apkHelp = (personaId === "leo" && APK.apkJob()) ? APK.apkToolHelp() : "";
  const sys = L.personaSystemPrompt(p, enabledPersonas()) + mem + voiceRule + ((canSearch || canCode) ? L.toolHelp({ github: canCode && ghReady }) : "") + apkHelp;
  const apiMsgs = L.buildMessages(sys, history, { group: true, selfId: personaId, window: 120 });
  const onDelta = t => { draft.text = stripSpeaker(t, p.name); paintDraft(draft); };

  let out;
  try{
    out = await L.ask(ROUTER, "zynex", apiMsgs, onDelta, { base: ROUTER.base, model: "", temperature: 0.5, images: (images && images.length) ? images : undefined });
  }catch(e){
    draft.text = ""; draft.__error = true; paintDraft(draft);
    toast(FAIL_LINE);
    return null;
  }

  let toolInfo = null;
  try{
    const tools = { search: canSearch, code: canCode, github: canCode && ghReady };
    let parsed = L.parseTools(out.text || "", tools);
    if(!parsed.calls.length && canCode){
      const auto = firstJsBlock(out.text || "");
      if(auto){ const r = await runJS(auto); toolInfo = { type: "code", code: auto, output: r.output }; }
    }
    let rounds = 0;
    while(parsed.calls.length && rounds < 4){
      const call = parsed.calls[0];
      rounds++;
      if(call.type === "search"){
        const results = await L.searchWeb(call.query);
        toolInfo = { type: "search", query: call.query, results: results };
      }else if(call.type === "github"){
        const res = await ghCall(call, p.name);
        const prev = (toolInfo && toolInfo.type === "github" && toolInfo.actions) ? toolInfo.actions : [];
        toolInfo = { type: "github", actions: prev.concat([res]) };
      }else{
        const r = await runJS(call.code);
        toolInfo = { type: "code", code: call.code, output: r.output };
      }
      draft.tool = toolInfo;
      paintDraft(draft);
      const follow = apiMsgs.concat([
        { role: "assistant", content: out.text || "" },
        { role: "user", content: L.toolResultText(toolInfo) }
      ]);
      out = await L.ask(ROUTER, "zynex", follow, onDelta, { base: ROUTER.base, model: "", temperature: 0.4 });
      parsed = L.parseTools(out.text || "", tools);
    }
    if(!toolInfo && APK.apkJob() && personaId === "leo"){
      const apk = APK.apkParse(out.text || "");
      if(apk.call){
        const res = await APK.apkRun(apk.call, msg => { draft.text = msg; paintDraft(draft); });
        toolInfo = { type: "apk", call: apk.call, output: res };
        const follow = apiMsgs.concat([
          { role: "assistant", content: out.text || "" },
          { role: "user", content: "نتيجة الأداة على ملف التطبيق:\n" + res }
        ]);
        out = await L.ask(ROUTER, "zynex", follow, onDelta, { base: ROUTER.base, model: "", temperature: 0.4 });
      }
    }
  }catch(e){ /* الأداة فشلت، بنكمل بالنص اللي وصل */ }

  const parsed = L.extractNote(out.text || "");
  const loose = looseNotes(parsed.text || "");
  const collected = (parsed.notes || []).concat(loose.notes);
  let finalText = stripSpeaker(loose.text || "", p.name) || "(مردتش بحاجة)";
  if(toolInfo && toolInfo.type === "search") finalText = stripSources(finalText);
  if(toolInfo && toolInfo.type === "github") finalText = finalText.replace(/\[\s*\d{1,2}\s*\]/g, "").replace(/[ \t]+([.,،؛])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
  finalText = finalText.split("\n").filter(l => !/^[\]\[]*\s*(?:بحث|كود)\s*:/.test(l.trim())).join("\n").trim();
  if(out.finish === "length") finalText += "\n\n(الرد اتقطع عند طول.)";

  if(canMem){
    const seen = {};
    notes.forEach(n => { seen[String(n.text || "").trim()] = 1; });
    for(const raw of collected){
      const clean = String(raw || "").trim();
      if(!clean || JUNK_NOTE.test(clean) || seen[clean]) continue;
      seen[clean] = 1;
      try{ await addDoc(memoryCol(), { text: clean, name: p.name, persona: personaId, source: p.name, ts: Date.now(), uid: uid }); }catch(e){}
    }
  }

  draft.text = finalText;
  draft.tool = toolInfo;
  paintDraft(draft);
  const docData = { role: "assistant", persona: personaId, name: p.name, text: finalText, routed: routed, uid: uid, ts: Date.now() };
  if(toolInfo) docData.tool = toolInfo;
  try{ await setDoc(doc(threadCol(), userMsgId + "_" + personaId), docData); }catch(e){}
  drafts = drafts.filter(d => d !== draft);
  renderThread();
  return { role: "assistant", persona: personaId, name: p.name, text: finalText };
}

/* ===================== إرفاق ملف ===================== */
$("attachBtn").addEventListener("click", () => $("fileInput").click());
$("fileInput").addEventListener("change", ev => {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = "";
  if(file) sendFile(file);
});

function askToken(){
  return new Promise(resolve => {
    const box = openSheet(
      '<div class="sheet-head"><b>مفتاح البناء</b><button class="icobtn" data-close aria-label="إغلاق">' + icon("x", 18) + "</button></div>" +
      '<p class="foot-note" style="margin-top:10px">محتاج مفتاح GitHub مرة واحدة بس. بيتحفظ في حسابك ويفضل معاك على أي جهاز تدخل منه.</p>' +
      '<div class="field"><label class="label">المفتاح</label><input class="input" id="tokInput" placeholder="ghp_…" autocomplete="off" spellcheck="false"></div>' +
      '<button class="btn btn-primary" id="tokSave" type="button">حفظ</button>'
    );
    const done = ok => { closeSheet(); resolve(ok); };
    box.querySelector("[data-close]").addEventListener("click", () => done(false));
    box.querySelector("#tokSave").addEventListener("click", async () => {
      const v = box.querySelector("#tokInput").value.trim();
      if(!v) return;
      APK.apkSetToken(v);
      try{ await setDoc(doc(db, "users", uid), { ghToken: v }, { merge: true }); }
      catch(e){ toast("مش قادر أحفظ المفتاح."); }
      done(true);
    });
  });
}

async function sayFromLeo(text){
  try{ await addDoc(threadCol(), { role: "assistant", persona: "leo", name: "ليو", text: text, routed: false, uid: uid, ts: Date.now() }); }
  catch(e){}
}


function readAsDataURL(file){ return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || "")); r.onerror = () => rej(new Error("read")); r.readAsDataURL(file); }); }
function loadMedia(url, video){
  return new Promise((res, rej) => {
    if(!video){ const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("img")); im.src = url; return; }
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    v.onloadedmetadata = () => res(v); v.onerror = () => rej(new Error("vid"));
  });
}
function grabFrame(el, maxW, q){
  const w = el.naturalWidth || el.videoWidth || 640, h = el.naturalHeight || el.videoHeight || 360;
  const scale = Math.min(1, (maxW || 768) / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w * scale)); c.height = Math.max(1, Math.round(h * scale));
  c.getContext("2d").drawImage(el, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q || 0.7);
}
async function videoFrames(v, n){
  const dur = isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
  const out = [];
  const seek = t => new Promise(r => { const h = () => { v.removeEventListener("seeked", h); r(); }; v.addEventListener("seeked", h); try{ v.currentTime = t; }catch(e){ r(); } setTimeout(r, 1500); });
  for(let i = 0; i < n; i++){
    if(dur) await seek(Math.min(Math.max(0, dur - 0.05), (dur * (i + 0.5)) / n));
    try{ out.push(grabFrame(v, 768, 0.7)); }catch(e){}
  }
  return out;
}
async function sendMedia(file, kind){
  const ts = Date.now();
  const meta = { name: file.name, size: file.size, type: file.type || "", kind: kind, state: "reading" };
  msgs = msgs.concat([{ role: "user", text: "", file: meta, ts: ts }]);
  stick = true; renderRoomState(); renderThread(); scrollDown(true);
  let ref = null;
  try{ ref = await addDoc(threadCol(), { role: "user", persona: null, name: "أنا", text: "", uid: uid, ts: ts, file: meta }); }
  catch(e){ toast("مش قادر أرفع الملف للغرفة."); return; }
  let images = [], text = "";
  try{
    const url = await readAsDataURL(file);
    if(kind === "image"){
      const im = await loadMedia(url, false);
      images = [grabFrame(im, 768, 0.7)];
      meta.thumb = grabFrame(im, 220, 0.55);
    }else if(kind === "video"){
      const v = await loadMedia(url, true);
      images = await videoFrames(v, 4);
      meta.thumb = images[0] || "";
    }else{
      const b = atob(String(url).split(",")[1] || "");
      text = new TextDecoder("utf-8").decode(Uint8Array.from(b, c => c.charCodeAt(0))).slice(0, 1500);
    }
  }catch(e){}
  if(kind !== "text" && !images.length){
    meta.state = "failed"; try{ await setDoc(doc(threadCol(), ref.id), { file: meta }, { merge: true }); }catch(e){}
    toast("مش قادر أقرا الملف ده."); return;
  }
  const label = kind === "image" ? ("صورة: " + file.name) : kind === "video" ? ("فيديو: " + file.name) : ("ملف: " + file.name);
  const promptText = kind === "text" ? (label + "\n" + text)
    : kind === "image" ? (label + "\nإيه اللي في الصورة دي؟")
    : (label + "\nدي لقطات من الفيديو، قولي إيه اللي بيحصل فيه.");
  meta.state = "ready";
  msgs = msgs.map(m => (m.ts === ts ? Object.assign({}, m, { text: label, file: meta }) : m));
  try{ await setDoc(doc(threadCol(), ref.id), { text: promptText, file: meta }, { merge: true }); }catch(e){}
  renderThread();
  const ids = enabledPersonas().map(p => p.id);
  let team = (L.pickTeam ? L.pickTeam(promptText, "auto", ids) : [ids[0]]) || [ids[0]];
  team = team.filter(id => ids.indexOf(id) >= 0).slice(0, 2);
  if(!team.length) team = [ids[0]];
  let history = msgs.map(m => ({ role: m.role, persona: m.persona, name: m.name, text: m.text }));
  busy = true;
  const sb = $("sendBtn"); if(sb) sb.disabled = true;
  try{
    for(const id of team){
      const ans = await answer(id, promptText, history, ref.id, true, images);
      if(!ans) break;
      history = history.concat([ans]);
    }
  }finally{ busy = false; renderRoomState(); renderThread(); }
}

async function sendFile(file){
  if(!uid || busy) return;
  const isImage = /^image\//i.test(file.type || "") || /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(file.name);
  const isVideo = /^video\//i.test(file.type || "") || /\.(mp4|mov|webm|m4v|mkv|avi)$/i.test(file.name);
  const isText = /^text\//i.test(file.type || "") || /\.(txt|md|js|mjs|json|csv|py|html|css|ts|tsx|jsx|yml|yaml|sql|log)$/i.test(file.name);
  if(isImage) return sendMedia(file, "image");
  if(isVideo) return sendMedia(file, "video");
  if(isText) return sendMedia(file, "text");
  const isApk = /\.apk$/i.test(file.name) || file.type === "application/vnd.android.package-archive";
  const ts = Date.now();
  const meta = { name: file.name, size: file.size, type: file.type || "", apk: isApk, state: isApk ? "uploading" : "unsupported" };
  msgs = msgs.concat([{ role: "user", text: "", file: meta, ts: ts }]);
  stick = true;
  renderRoomState(); renderThread(); scrollDown(true);
  let ref = null;
  try{
    ref = await addDoc(threadCol(), { role: "user", persona: null, name: "أنا", text: "", uid: uid, ts: ts, file: meta });
  }catch(e){
    toast("مش قادر أرفع الملف للغرفة.");
    return;
  }
  if(!isApk){
    toast("النوع ده لسه مش مدعوم. APK بس دلوقتي.");
    return;
  }
  if(APK.apkHasToken()){
    try{ await APK.apkPing(); }
    catch(e){
      APK.apkSetToken("");
      try{ await setDoc(doc(db, "users", uid), { ghToken: "" }, { merge: true }); }catch(e2){}
    }
  }
  if(!APK.apkHasToken()){
    const ok = await askToken();
    if(!ok){ meta.state = "failed"; try{ await setDoc(doc(threadCol(), ref.id), { file: meta }, { merge: true }); }catch(e){} return; }
  }
  const save = async () => { try{ await setDoc(doc(threadCol(), ref.id), { file: meta }, { merge: true }); }catch(e){} };
  const onStep = st => {
    meta.state = st.state;
    if(st.job) meta.job = st.job;
    if(st.files) meta.files = st.files;
    meta.pct = st.pct || 0;
    save();
  };
  try{
    const job = await APK.apkOpen(file, onStep);
    if(job && job.state === "ready"){
      meta.state = "ready"; meta.job = job.id; meta.files = job.files || 0; meta.pct = 100;
      await save();
      await sayFromLeo("فكيت " + file.name + " — " + arNum(job.files || 0) + " ملف. إيه اللي تحب أعدّله؟");
    }else{
      meta.state = "failed"; await save();
      toast("فك الملف فشل. جرب تاني أو ابعت ملف تاني.");
    }
  }catch(e){
    meta.state = "failed"; await save();
    toast("الرفع أو الفك وقف: " + (e && e.message ? e.message : "خطأ"));
  }
}

/* أزرار كارت الملف: الموديول هو اللي بيمسك الضغط، والصفحة بتحفظ الحالة */
function apkCardRow(jobId){
  return msgs.slice().reverse().find(x => x.file && x.file.job === jobId);
}
async function apkSaveCard(jobId, patch){
  const row = apkCardRow(jobId);
  if(!row || !row.id) return;
  Object.assign(row.file, patch);
  renderThread();
  try{ await setDoc(doc(threadCol(), row.id), { file: row.file }, { merge: true }); }catch(e){}
}
async function apkReconcile(){
  const stuck = msgs.filter(m => m.file && m.file.job && ["uploading", "opening", "building"].includes(m.file.state));
  for(const m of stuck){
    const job = m.file.job;
    try{
      if(m.file.state === "building"){
        const st = await APK.apkWatch(job);
        if(st && st.state === "built") await apkSaveCard(job, { state: "built", pct: 100, bytes: st.size || 0, stage: "", error: "" });
        else await apkSaveCard(job, { state: "failed", pct: 100, stage: (st && st.state === "sign-error") ? "sign" : "build", error: (st && (st.error || st.msg)) || "البناء وقف." });
        continue;
      }
      const st = await APK.apkStatus(job);
      const s = st && st.state;
      if(s === "built") await apkSaveCard(job, { state: "built", pct: 100, bytes: (st && st.size) || 0 });
      else if(s === "ready") await apkSaveCard(job, { state: "ready", pct: 100, files: (st && st.files) || m.file.files || 0 });
      else if(s === "building"){ APK.apkWatch(job).then(r => { if(r && r.state === "built") apkSaveCard(job, { state: "built", pct: 100, bytes: r.size || 0 }); }); }
      else if(s === "build-error" || s === "sign-error" || s === "error") await apkSaveCard(job, { state: "failed", stage: s === "sign-error" ? "sign" : "build", error: (st && st.msg) || "" });
      else await apkSaveCard(job, { state: "failed", stage: "", error: "الشغل اتقطع قبل ما يخلص. ارفع الملف تاني." });
    }catch(e){ /* الشبكة وقعت — نسيب الكارت زي ما هو */ }
  }
}
document.addEventListener("apk-card", async ev => {
  const d = ev.detail || {};
  if(!d.job) return;
  await apkSaveCard(d.job, { state: d.state || "building", pct: 12, stage: "", error: "" });
});
document.addEventListener("apk-built", async ev => {
  const d = ev.detail || {};
  console.log("[zynex] apk-built", d);
  if(d.state === "built"){
    await apkSaveCard(d.job, { state: "built", pct: 100, bytes: d.size || 0, stage: "", error: "" });
    toast("النسخة جاهزة. اضغط نزّل النسخة.");
  }else{
    await apkSaveCard(d.job, { state: "failed", pct: 100, stage: d.stage || "", error: d.error || "" });
    toast(d.stage === "sign" ? "التوقيع وقف. التفاصيل على الكارت." : "البناء وقف. التفاصيل على الكارت.");
  }
});
document.addEventListener("apk-error", ev => {
  toast(((ev.detail || {}).msg) || "حصلت مشكلة.");
});
APK.apkWire();

/* ===================== الأحداث ===================== */
$("composerForm").addEventListener("submit", ev => { ev.preventDefault(); send(); });
$("input").addEventListener("keydown", ev => {
  if(ev.key === "Enter" && !ev.shiftKey && !ev.isComposing){ ev.preventDefault(); send(); }
});
$("input").addEventListener("input", () => {
  const el = $("input");
  el.style.height = "auto";
  el.style.height = Math.min(el.scrollHeight, 88) + "px";
});
$("emptyState").addEventListener("click", ev => {
  const b = ev.target.closest("[data-fill]");
  if(!b) return;
  $("input").value = b.dataset.fill;
  $("input").focus();
  $("input").dispatchEvent(new Event("input"));
});
$("offRetry").addEventListener("click", () => {
  if(navigator.onLine){ renderRoomState(); toast("الاتصال رجع."); }
  else toast("لسه مفيش اتصال.");
});
$("offMemory").addEventListener("click", () => setView("memory"));
window.addEventListener("online", () => { renderRoomState(); toast("الاتصال رجع."); });
window.addEventListener("offline", () => renderRoomState());

/* ===================== الإقلاع ===================== */
setAuthMode("in");
memSaveEnabled();
$("loginView").hidden = false;
renderLoginAvatars();
if(!navigator.onLine) renderRoomState();
