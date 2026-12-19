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
import { iconSVG, hydrateIcons } from "./icons.js?v=47";
import {
  DEFAULT_PERSONAS, personaSystemPrompt, buildMessages, ask, threadToText,
  extractNote, memoryBlock, parseTools, searchWeb, toolResultText, TOOL_HELP
} from "./logic.js?v=48";

/* ================= أدوات صغيرة ================= */
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const arNum = n => String(n).replace(/[0-9]/g, d => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
const icon = (name, size) => iconSVG(name, size || 15);

/* الألوان والأيقونات بتتولد من بيانات الشخصية نفسها، مش من قائمة ثابتة */
const TONE_PALETTE = ["blue", "cyan", "violet", "amber", "green", "rose"];
function toneOf(p){
  const list = allPersonas();
  let i = list.findIndex(x => x.id === (p && p.id));
  if(i < 0) i = 0;
  return TONE_PALETTE[i % TONE_PALETTE.length];
}
function initialOf(p){
  const n = String((p && p.name) || "").trim();
  return n ? n.charAt(0) : "؟";
}
function iconOf(p){
  const s = String((p && p.specialty) || "") + " " + String((p && p.name) || "");
  if(/برمج|كود|مطور|تقني/.test(s)) return "code";
  if(/مدرس|معلم|شرح|تعليم|دراس/.test(s)) return "book";
  if(/باحث|بحث|مصادر|أخبار|اخبار/.test(s)) return "globe";
  return "sparkles";
}

function avatar(id, small){
  const p = personaById(id) || { id };
  const t = toneOf(p);
  return '<span class="avatar avatar-' + t + (small ? " avatar-small" : "") + '">' + esc(initialOf(p)) + "</span>";
}

let toastTimer = null;
function toast(msg){
  const t = $("toast");
  if(!t) return;
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

const CODE_RE = /(كود|برمج|بايثون|جافاسكريبت|جافا|خطأ|bug|code|javascript|typescript|دالة|موقع)/i;
const LEARN_RE = /(علّمني|علمني|اشرح|شرح|تعلم|درس|خطوة|ما معنى|ما هو|ليه|كيف يعمل|explain|learn)/i;

const ROUTE_RULES = [
  { test: /كود|برمج|برنامج|دالة|فانكشن|خطأ|ايرور|debug|bug|api|قاعدة بيانات|سيرفر|جافا|javascript|python|react|html|css|sql|سكربت|تطبيق|موقع/i,
    want: /برمج|كود|مطور|تقني/ },
  { test: /اشرح|شرح|ادرس|أدرس|درس|مذاكرة|امتحان|اختبار|مفهوم|معنى|قاعدة|قواعد|رياض|فيزياء|كيميا|احياء|أحياء|انجليزي|عربي|تاريخ|جغرافيا/i,
    want: /مدرس|معلم|شرح|تعليم|دراس/ },
  { test: /ابحث|بحث|دور|اخبار|أخبار|مصادر|مصدر|احدث|أحدث|آخر|اليوم|سعر|أسعار|من هو|مين هو|ايه اللي حصل|متى/i,
    want: /باحث|بحث|مصادر|أخبار|اخبار/ }
];
function choosePersona(text, preferred, enabledIds){
  const pool = (enabledIds && enabledIds.length ? enabledIds : [])
    .map(id => personaById(id)).filter(Boolean);
  if(!pool.length) return null;
  if(preferred && preferred !== "auto" && pool.some(p => p.id === preferred)) return preferred;
  const t = String(text || "");
  for(const rule of ROUTE_RULES){
    if(!rule.test.test(t)) continue;
    const hit = pool.find(p => rule.want.test(String(p.specialty || "") + " " + String(p.name || "")));
    if(hit) return hit.id;
  }
  const assistant = pool.find(p => /مساعد|شخصي/.test(String(p.specialty || "")));
  return (assistant || pool[0]).id;
}

/* ================= Firebase ================= */
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let uid = null, me = null;
let personas = [];
let msgs = [];
let notes = [];
let drafts = [];
let unsubMsgs = null, unsubNotes = null;
let busy = false;
let view = "room";
let target = "auto";
let adminSel = "max";
let authMode = "in";

const ROUTER = { id: "zynex", name: "ZYNEX", base: "https://thulathi-ai.vercel.app/v1", model: "" };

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
  "auth/network-request-failed": "النت قطع. جرب تاني."
};
const authError = e => AUTH_ERRORS[(e && e.code) || ""] || ((e && e.message) || "حصل خطأ.");

function setAuthMode(mode){
  authMode = mode;
  $("authBtnText").textContent = mode === "in" ? "ادخل الغرفة" : "اعمل الحساب";
  $("modeHint").textContent = mode === "in" ? "مستخدم جديد؟" : "عندك حساب؟";
  $("modeBtn").innerHTML = (mode === "in" ? "أنشئ حسابك" : "ادخل من هنا") + " " + icon("chevron-left", 13);
  $("pass").autocomplete = mode === "in" ? "current-password" : "new-password";
  $("authErr").textContent = "";
}
$("modeBtn").addEventListener("click", () => setAuthMode(authMode === "in" ? "up" : "in"));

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
      await setDoc(doc(db, "users", cred.user.uid), { email, role: "user", disabled: false, createdAt: Date.now() });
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
      await setDoc(doc(db, "users", uid), { email: user.email || "", role: "user", disabled: false, createdAt: Date.now() });
      snap = await getDoc(doc(db, "users", uid));
    }
    me = snap.data() || {};
  }catch(e){
    $("loginView").hidden = false; $("appView").hidden = true;
    $("authErr").textContent = "مش قادر أقرا حسابك: " + ((e && e.message) || "خطأ");
    return;
  }
  if(me.disabled === true){
    $("loginView").hidden = false; $("appView").hidden = true;
    $("authErr").textContent = "حسابك متوقف. كلم الأدمن.";
    await signOut(auth);
    return;
  }
  $("loginView").hidden = true;
  $("appView").hidden = false;
  await boot();
});

/* ================= الإقلاع ================= */
async function boot(){
  await loadPersonas();
  $("profileName").textContent = (me && me.email) || "حسابي";
  $("accountName").textContent = (me && me.role === "admin") ? "أدمن" : "حسابي";
  renderNav();
  renderTeam();
  setView("room");
  watchThread();
  watchMemory();
}

async function loadPersonas(){
  try{
    const snap = await getDocs(query(collection(db, "personas"), orderBy("order")));
    personas = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  }catch(e){ personas = []; }
  if(!personas.length) personas = DEFAULT_PERSONAS.map(p => Object.assign({}, p));
}

const allPersonas = () => personas.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
const enabledPersonas = () => allPersonas().filter(p => p.enabled !== false);
const personaById = id => personas.find(p => p.id === id) || DEFAULT_PERSONAS.find(p => p.id === id) || { id, name: id };
const isAdmin = () => !!(me && me.role === "admin");

/* ================= التنقل ================= */
function setView(next){
  if(next === "admin" && !isAdmin()) next = "room";
  view = next;
  ["room", "memory", "admin"].forEach(k => { $("page" + k.charAt(0).toUpperCase() + k.slice(1)).hidden = k !== next; });
  document.querySelectorAll("[data-nav]").forEach(b => {
    b.classList.toggle("nav-active", b.classList.contains("nav-button") && b.dataset.nav === next);
    b.classList.toggle("mobile-nav-active", b.classList.contains("mobile-nav-item") && b.dataset.nav === next);
  });
  $("crumb").textContent = next === "room" ? "الغرفة المشتركة" : next === "memory" ? "ذاكرة الفريق" : "لوحة الإدارة";
  closeSidebar();
  if(next === "memory") renderMemory();
  if(next === "admin") renderAdmin();
  if(next === "room") scrollDown(true);
}

document.addEventListener("click", ev => {
  const nav = ev.target.closest("[data-nav]");
  if(nav){ setView(nav.dataset.nav); }
});

function openSidebar(){ $("sidebar").classList.add("sidebar-open"); $("sidebarBackdrop").hidden = false; }
function closeSidebar(){ $("sidebar").classList.remove("sidebar-open"); $("sidebarBackdrop").hidden = true; }
$("menuBtn").addEventListener("click", openSidebar);
$("sidebarClose").addEventListener("click", closeSidebar);
$("sidebarBackdrop").addEventListener("click", closeSidebar);
$("mobAccount").addEventListener("click", openAccount);

/* ================= الحساب ================= */
function openAccount(){
  const role = isAdmin() ? "أدمن" : "مستخدم";
  const box = document.createElement("div");
  box.className = "account-sheet";
  box.innerHTML = '<div class="account-card">' +
    '<div class="account-head"><b>حسابك</b><button class="icon-button" data-close>' + icon("x", 16) + "</button></div>" +
    '<div class="account-email">' + esc((me && me.email) || "") + ' <span class="count-chip">' + role + "</span></div>" +
    '<button class="primary-button" id="exportBtn" type="button">تصدير المحادثة</button>' +
    '<button class="primary-button account-logout" id="logoutBtn" type="button">خروج</button>' +
    "</div>";
  document.body.appendChild(box);
  box.addEventListener("click", ev => { if(ev.target === box) box.remove(); });
  box.querySelector("[data-close]").addEventListener("click", () => box.remove());
  box.querySelector("#logoutBtn").addEventListener("click", () => { box.remove(); signOut(auth); });
  box.querySelector("#exportBtn").addEventListener("click", () => { exportThread(); box.remove(); });
}
$("accountBtn").addEventListener("click", openAccount);
$("profileRow").addEventListener("click", openAccount);
$("notifyBtn").addEventListener("click", () => toast("مفيش إشعارات جديدة."));

function exportThread(){
  const txt = threadToText(msgs, allPersonas()) || "الغرفة فاضية.";
  const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "zynex-" + new Date().toISOString().slice(0, 10) + ".txt";
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

/* ================= الرسم ================= */
function renderNav(){
  $("navAdmin").hidden = !isAdmin();
  $("mobAdmin").hidden = !isAdmin();
  $("navRoomCount").textContent = arNum(msgs.length ? Math.ceil(msgs.length / 2) : 0);
  $("navMemCount").textContent = arNum(notes.length);
}

function updateStripHint(){
  const box = $("personaCards");
  if(!box) return;
  const wrap = box.closest(".team-strip");
  if(!wrap) return;
  const more = box.scrollWidth - box.clientWidth > 4;
  const max = box.scrollWidth - box.clientWidth;
  const atEnd = Math.abs(box.scrollLeft) >= max - 6;
  wrap.classList.toggle("strip-scrollable", more && !atEnd);
  wrap.classList.toggle("strip-hint", more);
}

function renderTeam(){
  const list = allPersonas();
  $("teamList").innerHTML = list.map(p =>
    '<button class="team-person" data-pick="' + p.id + '">' + avatar(p.id, true) +
      '<span class="team-name">' + esc(p.name) + "<small>" + esc(p.specialty || "") + "</small></span>" +
      '<span class="presence ' + (p.enabled === false ? "offline" : "online") + '"></span></button>'
  ).join("");
  $("teamList").querySelectorAll("[data-pick]").forEach(b => b.addEventListener("click", () => {
    target = b.dataset.pick;
    setView("room");
    renderTeam();
    renderRoute();
  }));

  $("personaCards").innerHTML = list.map(p => {
    const tone = toneOf(p);
    return '<button class="persona-card persona-' + tone + (p.enabled === false ? " persona-muted" : "") +
      (target === p.id ? " persona-selected" : "") + '" data-pick="' + p.id + '">' + avatar(p.id) +
      '<span class="persona-card-copy"><b>' + esc(p.name) + ' <i class="presence ' + (p.enabled === false ? "offline" : "online") + '"></i></b>' +
      "<small>" + esc(p.specialty || "") + "</small></span>" +
      '<span class="persona-select-mark">' + (target === p.id ? icon("check", 13) : icon("chevron-left", 14)) + "</span></button>";
  }).join("");
  $("personaCards").querySelectorAll("[data-pick]").forEach(b => b.addEventListener("click", () => {
    const id = b.dataset.pick;
    const p = personaById(id);
    if(p.enabled === false){ toast("الشخصية دي متوقفة."); return; }
    target = target === id ? "auto" : id;
    renderTeam();
    renderRoute();
  }));

  const strip = $("personaCards");
  if(strip){
    const card = strip.querySelector(".persona-selected");
    if(card){
      try{ card.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); }
      catch(e){ strip.scrollLeft = card.offsetLeft - strip.clientWidth / 2; }
    }
    updateStripHint();
    if(!strip.__wired){
      strip.__wired = true;
      strip.addEventListener("scroll", updateStripHint, { passive: true });
      window.addEventListener("resize", updateStripHint);
    }
  }

  $("miniRoster").innerHTML = list.map(p =>
    '<div class="mini-person">' + avatar(p.id, true) + "<div><b>" + esc(p.name) + "</b><small>" +
      esc(p.specialty || "") + "</small></div><span class=\"presence " + (p.enabled === false ? "offline" : "online") + '"></span></div>'
  ).join("");

  $("memTags").innerHTML = notes.slice(0, 3).map(n => "<span>" + esc(n.category || tagOf(n.text)) + "</span>").join("") ||
    "<span>لسه فاضية</span>";
  renderNav();
}

function renderRoute(){
  const t = $("routeText");
  if(!t) return;
  if(target === "auto"){ t.textContent = "المنسّق الذكي"; return; }
  const p = personaById(target);
  t.textContent = "موجّه إلى " + (p.name || target);
}

/* ================= المحادثة ================= */
function threadCol(){ return collection(db, "users", uid, "threads", "main", "messages"); }
function memoryCol(){ return collection(db, "users", uid, "memory"); }

function watchThread(){
  if(unsubMsgs) unsubMsgs();
  unsubMsgs = onSnapshot(query(threadCol(), orderBy("ts")), snap => {
    msgs = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    drafts = drafts.filter(d => !(d.persistedId && msgs.some(m => m.id === d.persistedId)));
    renderMessages();
    renderNav();
  }, err => toast("مش قادر أقرا المحادثة: " + (err.message || "")));
}

function watchMemory(){
  if(unsubNotes) unsubNotes();
  unsubNotes = onSnapshot(query(memoryCol(), orderBy("ts", "desc"), limit(120)), snap => {
    notes = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
    renderMemory();
    renderTeam();
  }, () => { notes = []; });
}

function inlineMd(s){
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, '<span class="inline-code">$1</span>');
  t = t.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
  t = t.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<i>$2</i>");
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
      html += '<div class="md-table-wrap"><table class="md-table"><thead><tr>' +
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

function codeExt(lang){
  const m = { js:"js", javascript:"js", jsx:"jsx", ts:"ts", typescript:"ts", tsx:"tsx", py:"py", python:"py",
    html:"html", css:"css", json:"json", sh:"sh", bash:"sh", shell:"sh", sql:"sql", java:"java",
    c:"c", cpp:"cpp", "c++":"cpp", cs:"cs", go:"go", php:"php", rb:"rb", ruby:"rb",
    md:"md", markdown:"md", yml:"yml", yaml:"yaml", txt:"txt", text:"txt" };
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
  const head = '<div class="code-head"><span class="code-lang">' + esc(label.charAt(0).toUpperCase() + label.slice(1)) + "</span>" +
    '<span class="code-actions">' +
      (tool ? '<span class="code-ran">✓ ran</span>' : "") +
      '<button class="code-btn code-copy" type="button" data-copy aria-label="نسخ الكود">' + icon("copy", 12) + "<span>نسخ</span></button>" +
      (long ? '<button class="code-btn code-dl" type="button" data-dl="' + esc(name) + '" aria-label="تنزيل الملف">' + icon("download", 12) + "<span>تنزيل</span></button>" : "") +
    "</span></div>";
  const out = tool ? '<div class="code-out"><span>&gt;</span>' + esc(tool.output || "(مفيش ناتج)") + "</div>" : "";
  return '<div class="code-wrap">' + head + '<pre class="code-block"><code>' + esc(code) + "</code></pre>" + out + "</div>";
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
  }catch(e){
    try{
      const w = window.open("", "_blank");
      if(w && w.document){
        w.document.write("<pre>" + String(text).replace(/[&<>]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;" }[c])) + "</pre>");
        return true;
      }
    }catch(_){}
    return false;
  }
}
function flashBtn(btn, text){
  const span = btn.querySelector("span");
  if(!span) return;
  const old = span.textContent;
  span.textContent = text;
  btn.classList.add("code-btn-done");
  clearTimeout(btn.__t);
  btn.__t = setTimeout(() => { span.textContent = old; btn.classList.remove("code-btn-done"); }, 1800);
}

function stripSpeaker(text, name){
  let t = String(text || "").replace(/^[\s\u200e\u200f]+/, "");
  const names = allPersonas().map(x => String(x.name || "")).filter(Boolean);
  for(const n of names){
    for(const sep of [":", "："]){
      if(t.indexOf(n + sep) === 0){
        return t.slice((n + sep).length).replace(/^[\s\u200e\u200f]+/, "");
      }
    }
  }
  return t;
}

function normCode(s){
  return String(s || "").replace(/\r/g, "").split("\n").map(l => l.trim()).filter(Boolean).join("\n");
}
function bodyHtml(text, tool){
  const parts = String(text || "").split(/```/);
  const segs = [];
  for(let i = 0; i < parts.length; i++){
    if(i % 2 === 1){
      const raw = parts[i].replace(/^\n/, "");
      const nl = raw.indexOf("\n");
      const lang = nl > -1 ? raw.slice(0, nl).trim() : "";
      const code = (nl > -1 ? raw.slice(nl + 1) : raw).replace(/\n$/, "");
      segs.push({ type: "code", lang, code, tool: null });
    }else if(parts[i].trim()){
      segs.push({ type: "text", text: parts[i].replace(/^\n+|\n+$/g, "") });
    }
  }
  if(tool && tool.type === "code"){
    const want = normCode(tool.code);
    let idx = -1;
    for(let i = segs.length - 1; i >= 0; i--){
      if(segs[i].type !== "code") continue;
      const have = normCode(segs[i].code);
      if(want && (have === want || have.endsWith(want) || want.endsWith(have))){ idx = i; break; }
    }
    if(idx === -1) for(let i = segs.length - 1; i >= 0; i--){ if(segs[i].type === "code"){ idx = i; break; } }
    if(idx > -1) segs[idx].tool = tool;
    else segs.push({ type: "code", lang: "js", code: tool.code || "", tool });
  }
  let seenName = "";
  return segs.map(s => {
    if(s.type === "code") return codeBlockHtml(s.lang, s.code, s.tool, seenName || fileFromText(s.code));
    seenName = fileFromText(s.text) || seenName;
    return '<div class="message-text">' + mdText(s.text) + "</div>";
  }).join("");
}

function timeOf(ts){
  return new Intl.DateTimeFormat("ar-EG", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(Number(ts) || Date.now()));
}

function chatRow(m, isDraft){
  if(m.role === "user"){
    return '<div class="chat-row user-row"><div class="user-message-content">' +
      '<div class="user-message-bubble">' + esc(m.text || "") + "</div>" +
      '<div class="message-meta">أنت <span>·</span> ' + timeOf(m.ts) + "</div></div>" +
      '<span class="user-avatar">' + icon("user", 15) + "</span></div>";
  }
  const p = personaById(m.persona);
  const id = m.persona;
  const tone = toneOf(p);
  const name = m.name || p.name || id;
  const body = isDraft && !m.text
    ? '<div class="typing-bubble"><span></span><span></span><span></span></div>'
    : bodyHtml(m.text, m.tool);
  return '<div class="chat-row assistant-row">' + avatar(id, true) +
    '<div class="assistant-message-content"><div class="assistant-message-head"><b>' + esc(name) + "</b>" +
      '<span class="role-label role-' + tone + '">' + icon(iconOf(p), 11) + " " + esc(p.specialty || "") + "</span>" +
      (m.routed ? '<span class="routed-label">' + icon("wand", 11) + " اختاره المنسّق</span>" : "") +
    '</div><div class="assistant-message-bubble">' + body + "</div>" +
    '<div class="message-meta">' + timeOf(m.ts) + ' <span>·</span> <button class="meta-star" type="button">' + icon("star", 12) + " مفيد</button></div></div></div>";
}

let stick = true;
function scrollDown(force){
  const box = $("messages");
  if(box && (force || stick)) box.scrollTop = box.scrollHeight;
}

function renderMessages(){
  const box = $("messages");
  if(!box) return;
  const near = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  const all = msgs.concat(drafts);
  if(!all.length){
    box.innerHTML = '<div class="empty-chat"><div class="empty-orbit">' + icon("brain", 29) + "</div>" +
      "<h3>ابدأ من أي فكرة.</h3><p>اسأل سؤالًا، شارك كودًا، أو اطلب شرحًا — والفريق هيتولى الباقي.</p>" +
      '<div class="starter-prompts">' +
      '<button data-fill="رتّب لي أولوياتي لهذا الأسبوع">رتّب لي أولوياتي ' + icon("chevron-left", 14) + "</button>" +
      '<button data-fill="اشرح لي فكرة الذكاء الاصطناعي خطوة بخطوة">اشرح لي فكرة ' + icon("chevron-left", 14) + "</button>" +
      '<button data-fill="ساعدني في تصحيح هذا الكود">ساعدني في كود ' + icon("chevron-left", 14) + "</button></div></div>";
    box.querySelectorAll("[data-fill]").forEach(b => b.addEventListener("click", () => {
      $("input").value = b.dataset.fill;
      $("input").focus();
    }));
    return;
  }
  box.innerHTML = all.map(m => chatRow(m, !!m.__draft)).join("");
  box.querySelectorAll("[data-copy]").forEach(btn => btn.addEventListener("click", async () => {
    const wrap = btn.closest(".code-wrap");
    const code = wrap && wrap.querySelector("code");
    if(!code) return;
    const ok = await copyText(code.innerText);
    if(ok){ flashBtn(btn, "اتنسخ"); return; }
    try{
      const r = document.createRange(); r.selectNodeContents(code);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }catch(e){}
    flashBtn(btn, "اختار وانسخ");
    toast("المتصفح منع النسخ التلقائي — الكود متحدد، اضغط نسخ.");
  }));
  box.querySelectorAll("[data-dl]").forEach(btn => btn.addEventListener("click", () => {
    const wrap = btn.closest(".code-wrap");
    const code = wrap && wrap.querySelector("code");
    if(!code) return;
    const name = btn.dataset.dl || "zynex-code.txt";
    if(downloadText(name, code.innerText)){ flashBtn(btn, "اتحمّل"); toast("اتحمّل: " + name); }
    else { toast("مش قادر أنزّل الملف — حدد الكود وانسخه."); }
  }));
  box.querySelectorAll(".meta-star").forEach(b => b.addEventListener("click", () => toast("شكرًا، سجّلنا إن الرد مفيد.")));
  if(near) box.scrollTop = box.scrollHeight;
}

function updateDraft(d){
  const box = $("messages");
  if(!box || !d.__index) return;
  const rows = box.querySelectorAll(".chat-row");
  const row = rows[d.__index];
  if(!row) return;
  const body = row.querySelector(".assistant-message-bubble");
  if(body) body.innerHTML = bodyHtml(d.text, d.tool);
  if(stick) box.scrollTop = box.scrollHeight;
}

/* ================= الإرسال ================= */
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
    w.onerror = e => { clearTimeout(t); try{ w.terminate(); }catch(_){} resolve({ ok: false, output: "خطأ: " + (e.message || "الكود ماشتغلش") }); };
    w.postMessage(code);
  });
}

async function send(){
  const input = $("input");
  const text = input.value.trim();
  if(!text || busy) return;
  const list = enabledPersonas();
  if(!list.length){ toast("فعّل شخصية واحدة على الأقل من لوحة الإدارة."); return; }
  const speaker = choosePersona(text, target, list.map(p => p.id));
  if(!speaker){ toast("مفيش شخصية مفعّلة."); return; }

  busy = true;
  $("sendBtn").disabled = true;
  input.value = "";
  const userMsg = { role: "user", text, ts: Date.now() };
  msgs = msgs.concat([userMsg]);
  stick = true;
  renderMessages();

  try{
    const ref = await addDoc(threadCol(), { role: "user", persona: null, name: "أنا", text, uid, ts: userMsg.ts });
    const history = msgs.map(m => ({ role: m.role, persona: m.persona, name: m.name, text: m.text }));
    await answer(speaker, text, history, ref.id);
  }catch(e){
    toast((e && e.message) || "حصل خطأ في الإرسال.");
  }finally{
    busy = false;
    $("sendBtn").disabled = false;
    renderMessages();
    renderNav();
  }
}

async function answer(personaId, text, history, userMsgId){
  const p = personaById(personaId);
  const draft = { persona: personaId, name: p.name, color: p.color, text: "", __draft: true, routed: target === "auto", ts: Date.now() };
  drafts.push(draft);
  renderMessages();
  draft.__index = msgs.length;

  const toolsOn = p.allowSearch === true || p.allowCode === true;
  const mem = p.allowMemory === false ? "" : memoryBlock(notes, 12, 1200);
  const voiceRule = (target && target !== "auto")
    ? "\n\nالمستخدم اختارك انت بالاسم (" + p.name + "). رد انت بنفسك وبأسلوبك وتخصصك، وماتسندش السؤال لشخصية تانية، وماتكتبش رد بدل حد غيرك."
    : "\n\nرد انت بس. ماتبدأش ردك باسمك ولا باسم أي شخصية تانية، وماتكتبش رد بدل حد غيرك.";
  const sys = personaSystemPrompt(p, enabledPersonas()) + mem + voiceRule + (toolsOn ? TOOL_HELP : "");
  const apiMsgs = buildMessages(sys, history, { group: true, selfId: personaId, window: 24 });

  let out;
  try{
    out = await ask(ROUTER, "zynex", apiMsgs, t => { draft.text = stripSpeaker(t, p.name); updateDraft(draft); },
      { base: ROUTER.base, model: "", temperature: 0.5 });
  }catch(e){
    draft.text = "⚠️ " + ((e && e.message) || "حصل خطأ.");
    updateDraft(draft);
    toast((e && e.message) || "حصل خطأ.");
    return;
  }

  let toolInfo = null;
  const first = parseTools(out.text || "", { search: p.allowSearch === true, code: p.allowCode === true });
  if(!first.calls.length && p.allowCode !== false){
    const auto = firstJsBlock(out.text || "");
    if(auto){
      const r = await runJS(auto);
      toolInfo = { type: "code", code: auto, output: r.output };
    }
  }
  if(first.calls.length){
    if(first.calls[0].type === "search"){
      const results = await searchWeb(first.calls[0].query);
      toolInfo = { type: "search", query: first.calls[0].query, results };
    }else{
      const r = await runJS(first.calls[0].code);
      toolInfo = { type: "code", code: first.calls[0].code, output: r.output };
    }
    const follow = apiMsgs.concat([
      { role: "assistant", content: out.text || "" },
      { role: "user", content: toolResultText(toolInfo) }
    ]);
    out = await ask(ROUTER, "zynex", follow, t => { draft.text = stripSpeaker(t, p.name); updateDraft(draft); },
      { base: ROUTER.base, model: "", temperature: 0.4 });
  }

  const parsed = extractNote(out.text || "");
  const loose = looseNotes(parsed.text || "");
  const collected = parsed.notes.concat(loose.notes);
  let finalText = stripSpeaker(loose.text || "", p.name) || "(مردتش بحاجة)";
  if(out.finish === "length") finalText += "\n\n(الرد اتقطع عند طول.)";

  const seen = {};
  notes.forEach(n => { seen[String(n.text || "").trim()] = 1; });
  for(const raw of collected){
    const clean = String(raw || "").trim();
    if(!clean || JUNK_NOTE.test(clean) || seen[clean]) continue;
    seen[clean] = 1;
    try{ await addDoc(memoryCol(), { text: clean, name: p.name, persona: personaId, category: tagOf(clean), source: p.name, ts: Date.now(), uid }); }catch(e){}
  }

  draft.text = finalText;
  updateDraft(draft);
  const docData = { role: "assistant", persona: personaId, name: p.name, color: p.color, text: finalText, routed: draft.routed, uid, ts: Date.now() };
  if(toolInfo) docData.tool = toolInfo;
  await setDoc(doc(threadCol(), userMsgId + "_" + personaId), docData);
  drafts = drafts.filter(d => d !== draft);
  renderMessages();
  renderNav();
}

$("composerForm").addEventListener("submit", ev => { ev.preventDefault(); send(); });
$("input").addEventListener("keydown", ev => {
  if(ev.key === "Enter" && !ev.shiftKey){ ev.preventDefault(); send(); }
});
$("messages").addEventListener("scroll", () => {
  const box = $("messages");
  stick = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
});
$("newChatBtn").addEventListener("click", async () => {
  if(!uid) return;
  try{
    const snap = await getDocs(threadCol());
    for(const d of snap.docs) await deleteDoc(d.ref);
    msgs = [];
    renderMessages();
    toast("بدأت محادثة جديدة.");
  }catch(e){ toast("مش قادر أبدأ محادثة جديدة."); }
});

/* ================= الذاكرة ================= */
const TAG_STYLE = { "مشروع": "cyan", "تفضيل": "violet", "عادة": "blue", "قرار": "cyan", "ملاحظة": "violet" };
function tagOf(text){
  const t = String(text || "");
  if(/مشروع|تطبيق|موقع|منتج|ZYNEX|zynex/i.test(t)) return "مشروع";
  if(/بيفضل|بيحب|تفضيل|يفضّل|بيكره|مش بيحب|بتحب|بيستعمل/i.test(t)) return "تفضيل";
  if(/عادة|كل يوم|بيصحي|روتين|دايمًا|دائماً|صباح/i.test(t)) return "عادة";
  if(/قرر|قرار|اتفقنا|خلاص|هنعمل|الخطة/i.test(t)) return "قرار";
  return "ملاحظة";
}
function ageOf(ts){
  const d = Date.now() - Number(ts || 0), day = 86400000;
  if(d < day * 0.6) return "النهارده";
  if(d < day * 1.6) return "امبارح";
  return "من " + arNum(Math.max(2, Math.round(d / day))) + " أيام";
}

function renderMemory(){
  const box = $("memoryList");
  if(!box) return;
  $("memCount").textContent = arNum(notes.length);
  $("navMemCount").textContent = arNum(notes.length);
  if(!notes.length){
    box.innerHTML = '<div class="no-memories">' + icon("brain", 25) + "<b>الذاكرة فاضية دلوقتي</b><span>أي حاجة الفريق يتعلمها من كلامك هتظهر هنا.</span></div>";
    return;
  }
  box.innerHTML = notes.map(n => {
    const p = personaById(n.persona);
    const cat = n.category || tagOf(n.text);
    return '<article class="memory-item"><span class="memory-item-icon">' + icon("lightbulb", 17) + "</span>" +
      '<div class="memory-item-body"><div class="memory-item-meta"><span class="memory-category">' + esc(cat) + "</span>" +
      "<span>" + esc(n.source || p.name || "") + "</span></div><p>" + esc(n.text || "") + "</p>" +
      "<small>" + icon("activity", 11) + " " + esc(ageOf(n.ts)) + "</small></div>" +
      '<button class="icon-button delete-memory" data-del="' + n.id + '" aria-label="حذف">' + icon("trash", 15) + "</button></article>";
  }).join("");
  box.querySelectorAll("[data-del]").forEach(b => b.addEventListener("click", async () => {
    try{ await deleteDoc(doc(db, "users", uid, "memory", b.dataset.del)); toast("اتمسحت."); }
    catch(e){ toast("مش قادر أمسح."); }
  }));
}

$("memDraft").addEventListener("input", ev => { $("memAdd").disabled = !ev.target.value.trim(); });
$("memForm").addEventListener("submit", async ev => {
  ev.preventDefault();
  const text = $("memDraft").value.trim();
  if(!text) return;
  try{
    await addDoc(memoryCol(), { text, name: "أنت", persona: "user", category: "ملاحظة", source: "أضفتها بنفسك", ts: Date.now(), uid });
    $("memDraft").value = "";
    $("memAdd").disabled = true;
    toast("أُضيفت للذاكرة.");
  }catch(e){ toast("مش قادر أضيف."); }
});

/* ================= الإدارة ================= */
function renderAdmin(){
  const box = $("adminPersonas");
  if(!box) return;
  const list = allPersonas();
  if(!list.some(p => p.id === adminSel)) adminSel = list[0] ? list[0].id : "max";
  $("enabledCount").textContent = arNum(list.filter(p => p.enabled !== false).length) + " مفعّلة";
  box.innerHTML = list.map(p => {
    const tone = toneOf(p);
    return '<article class="admin-persona-card' + (p.enabled === false ? " admin-persona-disabled" : "") + '" data-card="' + p.id + '">' +
      '<div class="admin-persona-top">' + avatar(p.id) +
        '<div class="admin-persona-heading"><label>اسم الشخصية</label>' +
        '<input data-f="name" value="' + esc(p.name || "") + '"></div>' +
        '<button class="switch' + (p.enabled !== false ? " switch-on" : "") + '" data-toggle="enabled" role="switch" aria-checked="' + (p.enabled !== false) + '"><span></span></button>' +
      "</div>" +
      '<div class="admin-role-line"><span class="admin-persona-dot dot-' + tone + '"></span><span>الدور:</span><b>' + esc(p.specialty || "—") + "</b></div>" +
      '<label class="field-label">الدور والوصف</label>' +
      '<textarea data-f="specialty" rows="2">' + esc(p.specialty || "") + "</textarea>" +
      '<label class="field-label">تعليمات الشخصية</label>' +
      '<textarea data-f="systemPrompt" rows="3">' + esc(p.systemPrompt || "") + "</textarea>" +
      '<div class="admin-card-footer"><span class="admin-config-status">' + (p.enabled === false ? "متوقفة" : "نشطة") + "</span></div></article>";
  }).join("");

  box.querySelectorAll("[data-card]").forEach(card => {
    const id = card.dataset.card;
    card.addEventListener("click", () => { adminSel = id; renderPermissions(); });
    card.querySelectorAll("[data-toggle]").forEach(btn => btn.addEventListener("click", ev => {
      ev.stopPropagation();
      const on = btn.classList.toggle("switch-on");
      btn.setAttribute("aria-checked", on ? "true" : "false");
      card.classList.toggle("admin-persona-disabled", !on);
      card.querySelector(".admin-config-status").textContent = on ? "نشطة" : "متوقفة";
      adminSel = id;
      renderPermissions();
    }));
  });
  renderPermissions();
}

function renderPermissions(){
  const box = $("permissionList");
  if(!box) return;
  const p = personaById(adminSel);
  $("permFor").textContent = "للشخصية: " + (p.name || adminSel);
  const rows = [
    { key: "allowSearch", icon: "globe", label: "البحث على الإنترنت", desc: "يدوّر قبل ما يرد" },
    { key: "allowCode", icon: "code", label: "تشغيل الأكواد", desc: "يشغّل الكود ويوري الناتج" },
    { key: "allowMemory", icon: "brain", label: "استخدام الذاكرة", desc: "يقرا ملاحظات الفريق" }
  ];
  box.innerHTML = rows.map(r => {
    const on = p[r.key] !== false;
    return '<div class="permission-row"><span class="permission-icon">' + icon(r.icon, 15) + "</span>" +
      '<div class="permission-copy"><b>' + r.label + "</b><small>" + r.desc + "</small></div>" +
      '<button class="switch switch-small' + (on ? " switch-on" : "") + '" data-perm="' + r.key + '" role="switch" aria-checked="' + on + '"><span></span></button></div>';
  }).join("");
  box.querySelectorAll("[data-perm]").forEach(btn => btn.addEventListener("click", () => {
    const on = btn.classList.toggle("switch-on");
    btn.setAttribute("aria-checked", on ? "true" : "false");
  }));
}

$("saveAdmin").addEventListener("click", async () => {
  const btn = $("saveAdmin");
  btn.disabled = true;
  try{
    const cards = $("adminPersonas").querySelectorAll("[data-card]");
    for(const card of cards){
      const id = card.dataset.card;
      const data = {
        name: card.querySelector('[data-f="name"]').value.trim(),
        specialty: card.querySelector('[data-f="specialty"]').value.trim(),
        systemPrompt: card.querySelector('[data-f="systemPrompt"]').value,
        enabled: card.querySelector('[data-toggle="enabled"]').classList.contains("switch-on")
      };
      if(id === adminSel){
        $("permissionList").querySelectorAll("[data-perm]").forEach(sw => {
          data[sw.dataset.perm] = sw.classList.contains("switch-on");
        });
      }
      await setDoc(doc(db, "personas", id), data, { merge: true });
    }
    await loadPersonas();
    renderTeam();
    renderAdmin();
    toast("اتحفظ. التغيير شغال لكل المستخدمين.");
  }catch(e){
    toast("مش قادر أحفظ: " + ((e && e.message) || "خطأ"));
  }finally{
    btn.disabled = false;
  }
});

/* ================= إقلاع الواجهة ================= */
hydrateIcons(document);
setAuthMode("in");
renderRoute();
