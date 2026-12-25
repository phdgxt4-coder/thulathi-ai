import crypto from 'crypto';
// APK tool for the bot: link or small upload in, job id out, poll, then download both files.
const OWNER = 'phdgxt4-coder';
const REPO = 'zynex-apk';
const BRANCH = 'work';
const API = 'https://api.github.com/repos/' + OWNER + '/' + REPO;
const MAX_BYTES = 60 * 1024 * 1024;
const SMALL_BYTES = 4 * 1024 * 1024;
const ALLOW = process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io';
const BASE = process.env.PUBLIC_BASE || 'https://thulathi-ai.vercel.app';

let LIVE_TOKEN = '';
const envToken = () => String(process.env.ZYNEX_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim();
const token = () => LIVE_TOKEN || envToken();

const PROJECT = process.env.FIREBASE_PROJECT || 'project-6d0c3bca-3838-493f-96f';
const FS = () => 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';

async function learnerToken(){
 const KEY = process.env.FIREBASE_API_KEY || '';
 const em = process.env.ZYNEX_LEARNER_EMAIL || '';
 const pw = process.env.ZYNEX_LEARNER_PASSWORD || '';
 if(!KEY || !em || !pw) return '';
 const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(KEY), {
  method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ email: em, password: pw, returnSecureToken: true })
 });
 const j = await r.json().catch(() => null);
 return (r.ok && j && j.idToken) || '';
}

let OWNER_TOKEN = { tok: '', at: 0 };
async function ownerToken(){
 if(OWNER_TOKEN.tok && Date.now() - OWNER_TOKEN.at < 5 * 60 * 1000) return OWNER_TOKEN.tok;
 const lt = await learnerToken();
 if(!lt) return '';
 const allow = String(process.env.ZYNEX_TOOL_EMAILS || 'phdgxt4@gmail.com').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
 const r = await fetch(FS() + '/githubAuth?pageSize=50', { headers:{ Authorization:'Bearer ' + lt } });
 const j = r.ok ? await r.json().catch(() => null) : null;
 const docs = (j && j.documents) || [];
 for(const d of docs){
  const f = d.fields || {};
  const em = String((f.email && f.email.stringValue) || '').toLowerCase();
  const tk = openToken(String((f.token && f.token.stringValue) || ''));
  if(tk && (allow.indexOf(em) !== -1 || (em === '' && docs.length === 1))){
   OWNER_TOKEN = { tok: tk, at: Date.now() };
   return tk;
  }
 }
 return '';
}


/* ===== التوكن مش بيتخزن خام =====
   AES-256-GCM بمفتاح خاص على السيرفر (ZYNEX_TOKEN_KEY، 32 بايت عشوائية، في Vercel بس).
   اللي بيتكتب في Firestore: نص مشفر + IV + tag، ومفيش أي مسار بيخزن توكن خام. */
function _tk(){
 const k = String(process.env.ZYNEX_TOKEN_KEY || '');
 if(!k) return null;
 try{
  const b = Buffer.from(k.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  return b.length === 32 ? b : crypto.createHash('sha256').update(k).digest();
 }catch(e){ return null; }
}
function sealToken(t){
 const k = _tk();
 if(!k) return '';
 const iv = crypto.randomBytes(12);
 const c = crypto.createCipheriv('aes-256-gcm', k, iv);
 const out = Buffer.concat([c.update(String(t), 'utf8'), c.final()]);
 return 'enc1.' + iv.toString('base64url') + '.' + c.getAuthTag().toString('base64url') + '.' + out.toString('base64url');
}
function openToken(s){
 const v = String(s || '');
 if(!v || v.indexOf('enc1.') !== 0) return ''; // أي قيمة مش مشفرة = مرفوضة (فشل مغلق)
 const k = _tk();
 if(!k) return '';
 const p = v.split('.');
 if(p.length !== 4) return '';
 try{
  const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(p[1], 'base64url'));
  d.setAuthTag(Buffer.from(p[2], 'base64url'));
  return Buffer.concat([d.update(Buffer.from(p[3], 'base64url')), d.final()]).toString('utf8');
 }catch(e){ return ''; }
}

function send(res, code, obj){
 res.statusCode = code;
 res.setHeader('Content-Type', 'application/json; charset=utf-8');
 res.end(JSON.stringify(obj));
}
const say = (code, msg, extra) => Object.assign({ ok: false, error: msg }, extra || {});

async function gh(path, opts){
 const t = token();
 if(!t) return { status: 0, body: { message: 'no token' } };
 const r = await fetch(API + path, Object.assign({ headers: Object.assign({
  Authorization: 'Bearer ' + t,
  Accept: 'application/vnd.github+json',
  'Content-Type': 'application/json'
 }, (opts && opts.headers) || {}) }, opts || {}));
 let body = null;
 try{ body = await r.json(); }catch(e){ body = null; }
 return { status: r.status, body: body };
}

async function ensureBranch(){
 const ref = await gh('/git/ref/heads/' + BRANCH);
 if(ref.status === 200) return true;
 const main = await gh('/git/ref/heads/main');
 const sha = main.body && main.body.object && main.body.object.sha;
 if(!sha) return false;
 const made = await gh('/git/refs', { method: 'POST', body: JSON.stringify({ ref: 'refs/heads/' + BRANCH, sha: sha }) });
 return made.status === 201 || made.status === 422;
}

async function putFile(path, b64, message){
 const r = await gh('/contents/' + path, { method: 'PUT', body: JSON.stringify({ message: message || ('apk ' + path), content: b64, branch: BRANCH }) });
 return r.status === 200 || r.status === 201;
}

async function readJsonFile(path){
 const r = await gh('/contents/' + path + '?ref=' + BRANCH + '&t=' + Date.now());
 if(r.status !== 200 || !r.body || !r.body.content) return null;
 try{ return JSON.parse(Buffer.from(r.body.content, 'base64').toString('utf8')); }catch(e){ return null; }
}

async function dispatch(wf, inputs){
 const r = await gh('/actions/workflows/' + wf + '.yml/dispatches', { method: 'POST', body: JSON.stringify({ ref: BRANCH, inputs: inputs }) });
 return r.status === 204 || r.status === 200;
}

const newJob = () => 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function startJob(buf, name){
 if(!token()) return { code: 503, out: say(503, 'أداة البناء مش متظبطة على السيرفر دلوقتي.') };
 if(buf.length > MAX_BYTES) return { code: 413, out: say(413, 'الملف أكبر من ٦٠ ميجا، مش هينفع أبنيه هنا.') };
 if(!(await ensureBranch())) return { code: 502, out: say(502, 'مش قادر أوصل لمخزن البناء دلوقتي.') };
 const id = newJob();
 const okIn = await putFile('jobs/' + id + '/in.apk', buf.toString('base64'), 'in: ' + id + ' ' + String(name || 'app.apk'));
 if(!okIn) return { code: 502, out: say(502, 'مش قادر أرفع الملف لأداة البناء. جرّب تاني.') };
 await putFile('jobs/' + id + '/status.json', Buffer.from('{"state":"uploaded"}').toString('base64'), 'in: ' + id + ' status');
 const sent = await dispatch('open', { job: id });
 if(!sent) return { code: 502, out: say(502, 'الملف اتسجل بس أمر الفك مش راضي يتبعت. جرّب تاني.', { job: id }) };
 return { code: 200, out: { ok: true, job: id, state: 'uploading', note: 'الملف اتقرا مرة واحدة واتحفظ في مخزن البناء بس.' } };
}

function readBody(req){
 return new Promise((resolve, reject) => {
  const parts = [];
  let n = 0;
  req.on('data', c => { n += c.length; if(n > SMALL_BYTES + 1048576){ reject(new Error('too large')); req.destroy(); } else parts.push(c); });
  req.on('end', () => resolve(Buffer.concat(parts)));
  req.on('error', reject);
 });
}

function multipartFile(buf, contentType){
 const m = /boundary=([^;]+)/i.exec(contentType || '');
 if(!m) return null;
 const boundary = '--' + m[1].trim();
 const text = buf.toString('latin1');
 const start = text.indexOf(boundary);
 if(start < 0) return null;
 const chunks = text.split(boundary);
 for(const part of chunks){
  if(part.indexOf('filename=') < 0) continue;
  const sep = part.indexOf('\r\n\r\n');
  if(sep < 0) continue;
  const head = part.slice(0, sep);
  const nameMatch = /filename="([^"]*)"/i.exec(head);
  const name = nameMatch ? nameMatch[1] : 'app.apk';
  let bodyEnd = part.lastIndexOf('\r\n');
  const raw = Buffer.from(part.slice(sep + 4, bodyEnd), 'latin1');
  return { name: name, data: raw };
 }
 return null;
}

export default async function handler(req, res){
 try{ const t = await ownerToken(); if(t) LIVE_TOKEN = t; }catch(e){}
 res.setHeader('Access-Control-Allow-Origin', ALLOW);
 res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
 res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
 if(req.method === 'OPTIONS'){ res.statusCode = 204; return res.end(); }
 const url = new URL(req.url, 'http://x');

 if(req.method === 'GET'){
  const job = url.searchParams.get('job') || '';
  const file = url.searchParams.get('file') || '';
  if(!job) return send(res, 200, { ok: true, ready: !!token(), reason: token() ? 'ready' : 'github_not_connected', note: token() ? 'أداة البناء جاهزة.' : 'أداة البناء محتاجة ربط حساب جيت هب الأول.' });
  if(!/^j[a-z0-9]{4,20}$/i.test(job)) return send(res, 400, say(400, 'رقم الشغلانة مش مظبوط.'));
  if(file){
   if(file !== 'in' && file !== 'out') return send(res, 400, say(400, 'الملف المطلوب لازم يكون in أو out.'));
   const r = await fetch(API + '/contents/jobs/' + job + '/' + file + '.apk?ref=' + BRANCH, { headers: { Authorization: 'Bearer ' + token(), Accept: 'application/vnd.github.raw' } });
   if(!r.ok) return send(res, 404, say(404, 'الملف ده مش موجود في الشغلانة دي.'));
   res.statusCode = 200;
   res.setHeader('Content-Type', 'application/vnd.android.package-archive');
   res.setHeader('Content-Disposition', 'attachment; filename="' + job + '-' + file + '.apk"');
   const buf = Buffer.from(await r.arrayBuffer());
   return res.end(buf);
  }
  const st = await readJsonFile('jobs/' + job + '/status.json');
  if(!st) return send(res, 404, say(404, 'مش لاقي الشغلانة دي. ابعتها من الأول.'));
  const state = String(st.state || 'unknown');
  const done = state === 'built';
  return send(res, 200, {
   ok: true, job: job, state: state,
   pct: Number(st.pct || 0) || (done ? 100 : (state === 'ready' ? 55 : 20)),
   files: Number(st.files || 0),
   size: Number(st.size || 0),
   stage: String(st.stage || ''),
   error: state === 'error' ? 'البناء وقف. جرّب ترفع الملف تاني.' : '',
   download: done ? (BASE + '/api/apk?job=' + job + '&file=out') : '',
   download_original: BASE + '/api/apk?job=' + job + '&file=in',
   build: state === 'ready' ? { action: 'build', job: job } : null
  });
 }

 if(req.method !== 'POST') return send(res, 405, say(405, 'الطريقة دي مش مدعومة.'));

 const ct = String(req.headers['content-type'] || '');
 if(ct.indexOf('multipart/form-data') >= 0){
  let buf;
  try{ buf = await readBody(req); }catch(e){ return send(res, 413, say(413, 'الملف أكبر من ٤ ميجا. ابعته كلينك تحميل بدل الرفع.')); }
  const f = multipartFile(buf, ct);
  if(!f) return send(res, 400, say(400, 'مفيش ملف في الطلب.'));
  const out = await startJob(f.data, f.name);
  return send(res, out.code, out.out);
 }

 let body = {};
 try{ body = JSON.parse((await readBody(req)).toString('utf8') || '{}'); }catch(e){ return send(res, 400, say(400, 'الطلب مش مفهوم.')); }

 if(body.action === 'build'){
  const job = String(body.job || '');
  if(!/^j[a-z0-9]{4,20}$/i.test(job)) return send(res, 400, say(400, 'رقم الشغلانة مش مظبوط.'));
  const sent = await dispatch('build', { job: job });
  if(!sent) return send(res, 502, say(502, 'أمر البناء مش راضي يتبعت. جرّب تاني.'));
  return send(res, 200, { ok: true, job: job, state: 'building' });
 }

 const link = String(body.url || '');
 if(!/^https:\/\//i.test(link)) return send(res, 400, say(400, 'محتاج لينك مباشر للـ APK يبدأ بـ https.'));
 let buf = null;
 try{
  const r = await fetch(link, { redirect: 'follow' });
  if(!r.ok) return send(res, 400, say(400, 'مش قادر أنزّل الملف من اللينك ده. اتأكد إنه مفتوح للتحميل.'));
  const len = Number(r.headers.get('content-length') || 0);
  if(len && len > MAX_BYTES) return send(res, 413, say(413, 'الملف أكبر من ٦٠ ميجا، مش هينفع أبنيه هنا.'));
  buf = Buffer.from(await r.arrayBuffer());
 }catch(e){ return send(res, 400, say(400, 'مش قادر أنزّل الملف من اللينك ده. اتأكد إنه مفتوح للتحميل.')); }
 const out = await startJob(buf, body.name || 'app.apk');
 return send(res, out.code, out.out);
}

export const config = { maxDuration: 60 };
