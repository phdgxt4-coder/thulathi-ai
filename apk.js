/* ===================== ZYNEX APK: البناء على GitHub Actions =====================
   الرفع والفك والقراءة والبحث والتعديل والبناء كلهم على ريبو خاص، والملفات مش عامة. */

const GH = { owner: "phdgxt4-coder", repo: "zynex-apk", branch: "work" };
let TOKEN = "";
let JOB = null;

export function apkSetToken(t){ TOKEN = String(t || "").trim(); }
export function apkHasToken(){ return !!TOKEN; }
export function apkJob(){ return JOB; }
export function apkSetJob(j){
  JOB = j && j.id ? j : null;
  try{
    if(JOB) localStorage.setItem("zynex_job", JSON.stringify(JOB));
    else localStorage.removeItem("zynex_job");
  }catch(e){}
}
export function apkRestoreJob(){
  try{
    const raw = localStorage.getItem("zynex_job");
    if(raw){ const j = JSON.parse(raw); if(j && j.id) JOB = j; }
  }catch(e){}
  return JOB;
}

function b64utf8(s){
  return btoa(unescape(encodeURIComponent(String(s))));
}
function headers(extra){
  return Object.assign({
    Authorization: "Bearer " + TOKEN,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28"
  }, extra || {});
}
function repoPath(p){ return "/repos/" + GH.owner + "/" + GH.repo + p; }
async function gh(path, opt){
  opt = opt || {};
  const res = await fetch("https://api.github.com" + path, {
    method: opt.method || "GET",
    headers: headers(opt.headers),
    body: opt.body
  });
  if(!res.ok){
    let msg = "";
    try{ const j = await res.json(); msg = j.message || ""; }catch(e){}
    const err = new Error(msg || ("HTTP " + res.status));
    err.status = res.status;
    throw err;
  }
  return res;
}
async function readRaw(path){
  const res = await gh(repoPath("/contents/" + path + "?ref=" + GH.branch + "&t=" + Date.now()), {
    headers: { Accept: "application/vnd.github.raw" }
  });
  return res.text();
}
async function readJson(path){
  try{ return JSON.parse(await readRaw(path)); }catch(e){ return null; }
}
async function ensureBranch(){
  try{ await gh(repoPath("/git/ref/heads/" + GH.branch)); return; }
  catch(e){ if(e.status !== 404) throw e; }
  const main = await gh(repoPath("/git/ref/heads/main")).then(r => r.json());
  await gh(repoPath("/git/refs"), { method: "POST", body: JSON.stringify({ ref: "refs/heads/" + GH.branch, sha: main.object.sha }) });
}
async function putFile(path, b64, message){
  let sha = null;
  try{
    const j = await gh(repoPath("/contents/" + path + "?ref=" + GH.branch)).then(r => r.json());
    sha = j && j.sha;
  }catch(e){ if(e.status !== 404) throw e; }
  const body = { message: message, content: b64, branch: GH.branch };
  if(sha) body.sha = sha;
  await gh(repoPath("/contents/" + path), { method: "PUT", body: JSON.stringify(body) });
}
async function dispatch(wf, inputs){
  await gh(repoPath("/actions/workflows/" + wf + ".yml/dispatches"), {
    method: "POST",
    body: JSON.stringify({ ref: GH.branch, inputs: inputs })
  });
}
function fileToB64(file){
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result || "").split(",")[1] || "");
    r.onerror = () => rej(new Error("read failed"));
    r.readAsDataURL(file);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function apkPing(){
  const r = await gh(repoPath(""));
  return r.json();
}

async function waitState(jobId, states, onTick, maxMs){
  const start = Date.now();
  let last = null;
  while(Date.now() - start < (maxMs || 300000)){
    last = await readJson("jobs/" + jobId + "/status.json");
    if(last && onTick) onTick(last);
    if(last && states.indexOf(last.state) >= 0) return last;
    await sleep(4000);
  }
  return last;
}

/* ---------- رفع وفك ---------- */
async function deleteJob(id){
  if(!id) return;
  try{
    const list = await gh(repoPath("/contents/jobs/" + id + "?ref=" + GH.branch)).then(r => r.json());
    for(const f of (Array.isArray(list) ? list : [])){
      await gh(repoPath("/contents/" + f.path), { method: "DELETE", body: JSON.stringify({ message: "cleanup " + id, sha: f.sha, branch: GH.branch }) });
    }
  }catch(e){ /* الشغل القديم مش مشكلة لو مش موجود */ }
}
export async function apkOpen(file, onStep){
  const prev = JOB && JOB.id;
  const id = "j" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const name = file.name || "app.apk";
  onStep({ job: id, name: name, state: "uploading", pct: 8 });
  if(prev && prev !== id) await deleteJob(prev);
  await ensureBranch();
  const b64 = await fileToB64(file);
  onStep({ job: id, name: name, state: "uploading", pct: 30 });
  await putFile("jobs/" + id + "/in.apk", b64, "in: " + id + " " + name);
  await putFile("jobs/" + id + "/status.json", b64utf8('{"state":"uploaded"}'), "in: " + id + " status");
  onStep({ job: id, name: name, state: "opening", pct: 45 });
  await dispatch("open", { job: id });
  const st = await waitState(id, ["ready", "error"], s => {
    onStep({ job: id, name: name, state: s.state, pct: s.state === "opening" ? 60 : 90, files: s.files || 0 });
  }, 360000);
  if(!st || st.state !== "ready"){
    onStep({ job: id, name: name, state: "error", pct: 100 });
    return { id: id, name: name, state: "error" };
  }
  const job = { id: id, name: name, files: st.files || 0, state: "ready" };
  apkSetJob(job);
  onStep({ job: id, name: name, state: "ready", pct: 100, files: st.files || 0 });
  return job;
}

/* ---------- قراءة وبحث وتعديل ---------- */
export async function apkList(query){
  if(!JOB) return [];
  const idx = await readJson("jobs/" + JOB.id + "/index.json");
  const all = (idx && idx.files) || [];
  const q = String(query || "").toLowerCase().trim();
  if(!q) return all.filter(p => !/\.(png|jpg|jpeg|webp|ogg|mp3|ttf|otf|so|arsc)$/i.test(p)).slice(0, 200);
  return all.filter(p => p.toLowerCase().indexOf(q) !== -1).slice(0, 200);
}
function b64ToText(b64){
  const bin = atob(String(b64 || "").replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}
async function blobText(p){
  let sha = null, size = null;
  try{
    const meta = await gh(repoPath("/contents/" + p + "?ref=" + GH.branch)).then(r => r.json());
    if(meta && meta.sha){ sha = meta.sha; size = meta.size; }
  }catch(e){ /* الملف كبير أوي على contents — بندور عليه في الشجرة */ }
  if(!sha){
    const t = await gh(repoPath("/git/trees/" + GH.branch + "?recursive=1")).then(r => r.json());
    const hit = (t.tree || []).find(x => x.path === p && x.type === "blob");
    if(!hit) throw new Error("الملف مش موجود");
    sha = hit.sha;
    size = hit.size;
  }
  const b = await gh(repoPath("/git/blobs/" + sha)).then(r => r.json());
  return { text: b64ToText(b && b.content), size: size || 0 };
}
export async function apkRead(path){
  if(!JOB) throw new Error("مفيش ملف مفتوح");
  const p = "jobs/" + JOB.id + "/src/" + path;
  let meta = null;
  try{ meta = await gh(repoPath("/contents/" + p + "?ref=" + GH.branch)).then(r => r.json()); }
  catch(e){ meta = null; }
  if(meta && typeof meta.size === "number" && meta.size > 900000 && meta.sha){
    const b = await gh(repoPath("/git/blobs/" + meta.sha)).then(r => r.json());
    return b64ToText(b && b.content);
  }
  try{
    return await readRaw(p);
  }catch(e){
    const got = await blobText(p);
    return got.text;
  }
}
export async function apkSearch(q){
  if(!JOB) return [];
  const rid = "r" + Date.now().toString(36);
  await dispatch("search", { job: JOB.id, rid: rid, q: String(q).slice(0, 200) });
  const start = Date.now();
  while(Date.now() - start < 180000){
    await sleep(5000);
    const j = await readJson("jobs/" + JOB.id + "/search-" + rid + ".json");
    if(j && j.hits) return j.hits;
  }
  return [];
}
export async function apkAddJava(path, content){
  if(!JOB) throw new Error("مفيش ملف مفتوح");
  await putFile("jobs/" + JOB.id + "/java/" + path, b64utf8(content), "java: " + path);
  return true;
}
export async function apkWrite(path, content){
  if(!JOB) throw new Error("مفيش ملف مفتوح");
  await putFile("jobs/" + JOB.id + "/src/" + path, b64utf8(content), "edit: " + path);
  return true;
}
export async function apkBuild(onStep){
  if(!JOB) return { state: "failed", stage: "build", error: "مفيش ملف مفتوح" };
  const id = JOB.id;
  try{
    await putFile("jobs/" + id + "/status.json", b64utf8('{"state":"queued"}'), "build: queue " + id);
  }catch(e){
    return { state: "failed", stage: "build", error: "مش قادر أبدأ البناء: " + ((e && e.message) || "") };
  }
  try{
    await dispatch("build", { job: id });
  }catch(e){
    return { state: "failed", stage: "build", error: "GitHub رفض تشغيل البناء: " + ((e && e.message) || "") };
  }
  const st = await waitState(id, ["built", "build-error", "sign-error"], s => { if(onStep) onStep(s); }, 900000);
  if(!st) return { state: "failed", stage: "build", error: "البناء ماردّش خلال ١٥ دقيقة." };
  if(st.state === "built") return st;
  let tail = "";
  try{ tail = String(await readRaw("jobs/" + id + "/log.txt")).slice(-700); }catch(e){}
  return {
    state: "failed",
    stage: st.state === "sign-error" ? "sign" : "build",
    error: tail || st.msg || "البناء وقف من غير رسالة."
  };
}
export async function apkWatch(jobId){
  if(!jobId) return null;
  const keep = JOB && JOB.id === jobId ? JOB : { id: jobId, name: "app.apk", files: 0 };
  apkSetJob({ id: jobId, name: keep.name || "app.apk", files: keep.files || 0, state: "ready" });
  return await waitState(jobId, ["built", "build-error", "sign-error"], null, 900000);
}
export async function apkStatus(jobId){
  if(!jobId) return null;
  return await readJson("jobs/" + jobId + "/status.json");
}
export async function apkDownload(){
  if(!JOB) return null;
  const res = await gh(repoPath("/contents/jobs/" + JOB.id + "/out.apk?ref=" + GH.branch), {
    headers: { Accept: "application/vnd.github.raw" }
  });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = (JOB.name || "app").replace(/\.apk$/i, "") + "-zynex.apk";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

/* ---------- أدوات الشخصية ---------- */
export function apkToolHelp(){
  return [
    "",
    "فيه تطبيق مرفوع ومفكوك دلوقتي، وعندك عليه أدوات. اكتب طلب واحد في المرة:",
    "- [[ملفات: كلمة]] يرجّع أسماء الملفات اللي فيها الكلمة (سيبها فاضية تشوف الملفات المهمة).",
    "- [[اقرا: المسار]] يقرا ملف بالكامل (زي res/values/strings.xml أو AndroidManifest.xml أو ملف smali).",
    "- [[ابحث: نص]] يدوّر جوه كل الملفات ويرجّع المسار ورقم السطر.",
    "- [[عدل: المسار]] وبعده المحتوى الجديد كامل وبعده [[/عدل]].",
    "- [[جافا: com/agent/MyClass.java]] وبعدها كود الجافا كامل وبعده [[/جافا]] — بيتحوّل dex وينضاف للتطبيق وقت البناء.",
    "- [[ابني]] يبني ويوقّع ويرجّع نسخة للتنزيل.",
    "قواعد: ماتخترعش مسار مش موجود، واقرا الملف قبل ما تعدّله، وقول بصراحة لو حاجة مش قادر عليها."
  ].join("\n");
}

export function apkParse(text){
  const out = { text: String(text || ""), call: null };
  let m;
  if((m = /\[\[ابني\]\]/.exec(out.text))){ out.call = { type: "build" }; }
  else if((m = /\[\[عدل:\s*([^\]]+)\]\]/.exec(out.text))){
    const re = /\[\[عدل:\s*([^\]]+)\]\]([\s\S]*?)\[\[\/عدل\]\]/;
    const mm = re.exec(out.text);
    if(mm) out.call = { type: "write", path: mm[1].trim(), content: mm[2].replace(/^\n/, "").replace(/\n$/, "") };
  }
  else if((m = /\[\[جافا:\s*([^\]]+)\]\]/.exec(out.text))){
    const jm = /\[\[جافا:\s*([^\]]+)\]\]([\s\S]*?)\[\[\/جافا\]\]/.exec(out.text);
    if(jm) out.call = { type: "java", path: jm[1].trim(), content: jm[2].replace(/^\n/, "").replace(/\n$/, "") };
  }
  else if((m = /\[\[اقرا:\s*([^\]]+)\]\]/.exec(out.text))){ out.call = { type: "read", path: m[1].trim() }; }
  else if((m = /\[\[ابحث:\s*([^\]]*)\]\]/.exec(out.text))){ out.call = { type: "search", q: m[1].trim() }; }
  else if((m = /\[\[ملفات:\s*([^\]]*)\]\]/.exec(out.text))){ out.call = { type: "list", q: m[1].trim() }; }
  if(out.call){
    out.text = out.text
      .replace(/\[\[ابني\]\]/g, "")
      .replace(/\[\[عدل:[\s\S]*?\[\[\/عدل\]\]/g, "")
      .replace(/\[\[جافا:[\s\S]*?\[\[\/جافا\]\]/g, "")
      .replace(/\[\[اقرا:[^\]]*\]\]/g, "")
      .replace(/\[\[ابحث:[^\]]*\]\]/g, "")
      .replace(/\[\[ملفات:[^\]]*\]\]/g, "")
      .trim();
  }
  return out;
}

export async function apkRun(call, onStep){
  if(!call) return "";
  try{
    if(call.type === "list"){
      const list = await apkList(call.q);
      if(!list.length) return "مفيش ملفات بالاسم ده.";
      return "الملفات (" + list.length + "):\n" + list.slice(0, 120).join("\n");
    }
    if(call.type === "read"){
      const txt = await apkRead(call.path);
      const cut = txt.length > 12000 ? txt.slice(0, 12000) + "\n…(الباقي متقطع)" : txt;
      return "محتوى " + call.path + " (" + txt.length + " حرف):\n" + cut;
    }
    if(call.type === "search"){
      if(onStep) onStep("بيدوّر جوه الملفات…");
      const hits = await apkSearch(call.q);
      if(!hits.length) return "مفيش نتائج لـ «" + call.q + "».";
      return "نتائج «" + call.q + "» (" + hits.length + "):\n" + hits.slice(0, 60).map(x => x.f + ":" + x.l + "  " + x.t).join("\n");
    }
    if(call.type === "java"){
      await apkAddJava(call.path, call.content);
      return "اتضاف كلاس جافا في " + call.path + " وهيتحول dex وقت البناء.";
    }
    if(call.type === "write"){
      await apkWrite(call.path, call.content);
      return "اتحفظ " + call.path + " (" + call.content.length + " حرف).";
    }
    if(call.type === "build"){
      if(onStep) onStep("بيبني ويوقّع…");
      const st = await apkBuild();
      if(st && st.state === "built") return "تم البناء والتوقيع. الحجم " + Math.round((st.size || 0) / 1048576 * 10) / 10 + " ميجا. النسخة جاهزة للتنزيل من الكارت فوق.";
      return "البناء وقف: " + ((st && st.state) || "مفيش رد") + " — " + ((st && st.msg) || "شوف سجل البناء.");
    }
  }catch(e){
    return "الأداة فشلت: " + (e && e.message ? e.message : "خطأ");
  }
  return "";
}

/* ---------- أزرار الكارت: ليسنر واحد جوه الموديول ---------- */
let WIRED = false;
export function apkWire(){
  if(WIRED) return;
  WIRED = true;
  document.addEventListener("click", async ev => {
    const t = ev.target;
    const b = t && t.closest ? t.closest("[data-apk-build]") : null;
    const d = t && t.closest ? t.closest("[data-apk-dl]") : null;
    if(!b && !d) return;
    const id = (b ? b.dataset.apkBuild : d.dataset.apkDl);
    console.log("[apk] card button", b ? "build" : "download", "job=", id);
    if(!id) return;
    if(!TOKEN){ document.dispatchEvent(new CustomEvent("apk-error", { detail: { msg: "مفيش مفتاح بناء." } })); return; }
    const keep = JOB && JOB.id === id ? JOB : null;
    apkSetJob({ id: id, name: (keep && keep.name) || "app.apk", files: (keep && keep.files) || 0, state: "ready" });
    if(b){
      b.disabled = true;
      document.dispatchEvent(new CustomEvent("apk-card", { detail: { job: id, state: "building" } }));
      try{
        const st = await apkBuild(st2 => console.log("[apk] build", st2 && st2.state));
        console.log("[apk] build done", st);
        document.dispatchEvent(new CustomEvent("apk-built", { detail: { job: id, state: (st && st.state) || "failed", size: (st && st.size) || 0, stage: (st && st.stage) || "", error: (st && st.error) || "" } }));
      }catch(e){
        console.log("[apk] build threw", e && e.message);
        document.dispatchEvent(new CustomEvent("apk-built", { detail: { job: id, state: "failed", stage: "build", error: (e && e.message) || "" } }));
      }finally{ b.disabled = false; }
      return;
    }
    try{ await apkDownload(); console.log("[apk] download ok"); }
    catch(e){
      console.log("[apk] download failed", e && e.message);
      document.dispatchEvent(new CustomEvent("apk-error", { detail: { msg: "النسخة لسه مش جاهزة — ابنِ الأول." } }));
    }
  });
}
