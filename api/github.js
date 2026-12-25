import crypto from 'crypto';
// ZYNEX GitHub tools — السيرفر بس.
// التوكن في بيئة Vercel (ZYNEX_GITHUB_TOKEN) ومش بيوصل للمتصفح ولا لصفحة ولا لبرومبت ولا لرد.
// اللي الشخصيات تقدر تعمله هنا: تعرض الريبوهات، تقرا ملف، تعمل فرع، ترفع تعديل على الفرع، تفتح PR.
// مفيش دمج، مفيش مسح، مفيش force push، ومفيش كتابة على main — الحاجات دي مش موجودة في الكود أصلاً.

const API = 'https://api.github.com';
const OWNER = String(process.env.ZYNEX_GITHUB_OWNER || 'phdgxt4-coder').trim();
const ALLOW = process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io';
const BRANCH_PREFIX = 'zynex/';
const MAX_FILE = 60000;
const READ_LIMIT = 6000;
const PROTECTED_BRANCHES = ['main', 'master', 'production', 'release'];
const FORBIDDEN_PATH = [
  /(^|\/)\.github(\/|$)/i,
  /(^|\/)\.git(\/|$)/i,
  /(^|\/)\.env(\.|$|\/)/i,
  /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.|$)/i,
  /\.(pem|p12|pfx|keystore|jks)$/i,
  /(^|\/)(secrets?|credentials?)(\/|\.|$)/i,
];

let LIVE_TOKEN = '';
const envToken = () => String(process.env.ZYNEX_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '').trim();
const token = () => LIVE_TOKEN || envToken();
const writeRepos = () => String(process.env.ZYNEX_GITHUB_WRITE_REPOS || 'thulathi-ai,zynex-apk')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
const allowedEmails = () => String(process.env.ZYNEX_TOOL_EMAILS || 'phdgxt4@gmail.com')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);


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

function cors(res){
  res.setHeader('Access-Control-Allow-Origin', ALLOW);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Zynex-Admin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
}
const send = (res, code, obj) => {
  cors(res);
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
};

async function gh(path, opts){
  opts = opts || {};
  const t = token();
  if(!t) return { status: 0, body: null, error: 'no_token' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 9000);
  try{
    const headers = {
      'Authorization': 'Bearer ' + t,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'ZYNEX-agent'
    };
    if(opts.body) headers['Content-Type'] = 'application/json';
    const r = await fetch(API + path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal
    });
    const text = await r.text();
    let body = null;
    try{ body = text ? JSON.parse(text) : null; }catch(e){ body = { raw: String(text || '').slice(0, 400) }; }
    return { status: r.status, body };
  }catch(e){
    return { status: 0, body: null, error: String((e && e.message) || e) };
  }finally{
    clearTimeout(timer);
  }
}

function fail(error, summary){
  return { ok: false, error: String(error), summary: String(summary || ('مش قدرت أكمل: ' + error)) };
}

function why(r){
  if(!r || r.status === 0) return 'مش قادر أوصل جيت هب دلوقتي.';
  if(r.status === 401) return 'مفتاح جيت هب مرفوض (401) — محتاج مفتاح جديد.';
  if(r.status === 403) return 'جيت هب رفض العملية (403). اتأكد إن الحساب مربوط والصلاحيات مظبوطة.';
  if(r.status === 404) return 'مش لاقي الحاجة دي على جيت هب (404).';
  if(r.status === 422) return 'جيت هب رفض البيانات (422).';
  const msg = r.body && (r.body.message || (r.body.raw && r.body.raw));
  return 'جيت هب رجع ' + r.status + (msg ? ': ' + String(msg).slice(0, 160) : '.');
}

function repoOf(args){
  return {
    owner: String((args && args.owner) || OWNER).trim(),
    repo: String((args && args.repo) || '').trim().replace(/^\/+|\/+$/g, '')
  };
}

let CALLER = { login: '', full: false };
function canWrite(owner, repo){
  const o = String(owner || '').toLowerCase();
  const r = String(repo || '').toLowerCase();
  if(CALLER.full) return o === OWNER.toLowerCase() && writeRepos().indexOf(r) !== -1;
  return !!CALLER.login && o === String(CALLER.login).toLowerCase();
}
const writeMsg = () => CALLER.full
  ? ('الكتابة مسموحة على ريبوهات محددة بس: ' + writeRepos().join(', ') + '.')
  : 'الكتابة مسموحة على ريبوهات حسابك انت بس.';

function guardRepo(owner, repo, write){
  if(!repo) return 'repo_required';
  if(!/^[A-Za-z0-9._-]{1,100}$/.test(repo)) return 'bad_repo_name';
  if(!/^[A-Za-z0-9._-]{1,60}$/.test(owner)) return 'bad_owner_name';
  if(write){
    if(!canWrite(owner, repo)) return 'repo_not_writable';
  }
  return null;
}

function cleanPath(p){
  const s = String(p || '').trim().replace(/^\/+/, '');
  if(!s || s.length > 300) return '';
  if(s.indexOf('..') !== -1) return '';
  return s;
}

function normBranch(name){
  let b = String(name || '').trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9._\/-]/g, '');
  b = b.replace(/\/+/g, '/').replace(/^[./-]+|[./-]+$/g, '').slice(0, 60);
  if(!b) return '';
  if(b.indexOf(BRANCH_PREFIX) !== 0) b = BRANCH_PREFIX + b.replace(/^zynex-?/, '');
  return b;
}

function personaOf(args){
  const p = String((args && args.persona) || '').trim().slice(0, 24);
  return p || 'zynex';
}

/* ===== الأكشنات ===== */

async function listRepos(args){
  const limit = Math.min(Math.max(Number(args && args.limit) || 20, 1), 50);
  const r = await gh('/user/repos?per_page=' + limit + '&sort=updated&affiliation=owner');
  if(r.status !== 200) return fail('github_' + r.status, why(r));
  const repos = (Array.isArray(r.body) ? r.body : []).map(x => ({
    name: x.full_name, private: !!x.private, updated: x.updated_at, description: String(x.description || '').slice(0, 120), url: x.html_url
  }));
  const names = repos.map(x => x.name).join(', ');
  return {
    ok: true, action: 'list_repos',
    summary: 'الريبوهات (' + repos.length + '): ' + names,
    url: 'https://github.com/' + OWNER + '?tab=repositories',
    data: { repos }
  };
}

async function readFile(args){
  const { owner, repo } = repoOf(args);
  const bad = guardRepo(owner, repo, false);
  if(bad) return fail(bad, bad === 'repo_required' ? 'محتاج اسم الريبو.' : 'اسم الريبو مش سليم.');
  const path = cleanPath(args && args.path);
  if(!path) return fail('path_required', 'محتاج مسار الملف جوه الريبو.');
  const ref = String((args && (args.ref || args.branch)) || '').trim();
  const r = await gh('/repos/' + owner + '/' + repo + '/contents/' + encodeURI(path) + (ref ? '?ref=' + encodeURIComponent(ref) : ''));
  if(r.status === 404) return fail('file_not_found', 'مفيش ملف بالمسار ده: ' + path + ' في ' + repo + (ref ? ' على ' + ref : '') + '.');
  if(r.status !== 200) return fail('github_' + r.status, why(r));
  if(!r.body || r.body.type !== 'file' || typeof r.body.content !== 'string') return fail('not_a_file', 'المسار ده مش ملف عادي (يمكن فولدر أو رابط).');
  let content = '';
  try{ content = Buffer.from(String(r.body.content).replace(/\n/g, ''), 'base64').toString('utf8'); }catch(e){ content = ''; }
  const cut = content.slice(0, READ_LIMIT);
  return {
    ok: true, action: 'read_file',
    summary: 'قريت ' + path + ' من ' + repo + (ref ? ' على ' + ref : '') + ' (' + content.length + ' حرف).',
    url: r.body.html_url || ('https://github.com/' + owner + '/' + repo + '/blob/' + (ref || 'main') + '/' + path),
    data: { repo, path, ref: ref || 'default', size: r.body.size, sha: r.body.sha, content: cut, truncated: content.length > cut.length }
  };
}

async function createBranch(args){
  const { owner, repo } = repoOf(args);
  const bad = guardRepo(owner, repo, true);
  if(bad) return fail(bad, bad === 'repo_not_writable' ? writeMsg() : 'محتاج اسم الريبو.');
  const branch = normBranch(args && args.branch);
  if(!branch) return fail('branch_required', 'محتاج اسم الفرع.');
  const bare = branch.slice(BRANCH_PREFIX.length);
  if(PROTECTED_BRANCHES.indexOf(bare) !== -1) return fail('protected_branch', 'الفرع ده محمي ومينفعش الأدوات تكتب عليه.');
  const from = String((args && (args.from || args.base)) || 'main').trim();
  if(!/^[A-Za-z0-9._\/-]{1,80}$/.test(from)) return fail('bad_base', 'اسم الفرع الأساسي مش سليم.');
  const base = await gh('/repos/' + owner + '/' + repo + '/git/ref/heads/' + encodeURIComponent(from));
  if(base.status === 404) return fail('base_not_found', 'مفيش فرع اسمه ' + from + ' في ' + repo + '.');
  if(base.status !== 200) return fail('github_' + base.status, why(base));
  const sha = base.body && base.body.object && base.body.object.sha;
  if(!sha) return fail('base_sha', 'مش قدرت أقرا آخر نسخة من ' + from + '.');
  const made = await gh('/repos/' + owner + '/' + repo + '/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + branch, sha } });
  if(made.status === 422) return {
    ok: true, action: 'create_branch',
    summary: 'الفرع ' + branch + ' موجود خلاص في ' + repo + '، هكمل عليه.',
    url: 'https://github.com/' + owner + '/' + repo + '/tree/' + branch,
    data: { repo, branch, from, existed: true }
  };
  if(made.status !== 201) return fail('github_' + made.status, why(made));
  return {
    ok: true, action: 'create_branch',
    summary: 'عملت فرع ' + branch + ' في ' + repo + ' من ' + from + '.',
    url: 'https://github.com/' + owner + '/' + repo + '/tree/' + branch,
    data: { repo, branch, from, sha }
  };
}

async function commitFile(args){
  const { owner, repo } = repoOf(args);
  const bad = guardRepo(owner, repo, true);
  if(bad) return fail(bad, bad === 'repo_not_writable' ? writeMsg() : 'محتاج اسم الريبو.');
  const branch = normBranch(args && args.branch);
  if(!branch) return fail('branch_required', 'محتاج الفرع اللي هرفع عليه. اعمل فرع الأول بـ create_branch.');
  if(PROTECTED_BRANCHES.indexOf(branch.slice(BRANCH_PREFIX.length)) !== -1) return fail('protected_branch', 'مينفعش أكتب على فرع محمي.');
  const path = cleanPath(args && args.path);
  if(!path) return fail('path_required', 'محتاج مسار الملف.');
  for(const re of FORBIDDEN_PATH){ if(re.test(path)) return fail('path_forbidden', 'المسار ده ممنوع على الأدوات: ' + path); }
  const content = String(args && args.content != null ? args.content : '');
  const size = Buffer.byteLength(content, 'utf8');
  if(size > MAX_FILE) return fail('file_too_big', 'الملف كبير (' + size + ' بايت). الحد ' + MAX_FILE + '.');
  let sha = null;
  const cur = await gh('/repos/' + owner + '/' + repo + '/contents/' + encodeURI(path) + '?ref=' + encodeURIComponent(branch));
  if(cur.status === 200 && cur.body && cur.body.sha) sha = cur.body.sha;
  const note = String((args && args.message) || '').trim().slice(0, 160) || ('تحديث ' + path);
  const message = ('[ZYNEX] ' + personaOf(args) + ': ' + note).slice(0, 200);
  const body = { message, content: Buffer.from(content, 'utf8').toString('base64'), branch };
  if(sha) body.sha = sha;
  const put = await gh('/repos/' + owner + '/' + repo + '/contents/' + encodeURI(path), { method: 'PUT', body });
  if(put.status !== 200 && put.status !== 201) return fail('github_' + put.status, why(put));
  const commitSha = (put.body && put.body.commit && put.body.commit.sha) || '';
  return {
    ok: true, action: 'commit_file',
    summary: (sha ? 'عدلت ' : 'ضفت ') + path + ' على فرع ' + branch + ' في ' + repo + ' (كوميت ' + commitSha.slice(0, 7) + ').',
    url: (put.body && put.body.commit && put.body.commit.html_url) || ('https://github.com/' + owner + '/' + repo + '/blob/' + branch + '/' + path),
    data: { repo, branch, path, bytes: size, commit: commitSha, updated: !!sha }
  };
}

async function openPr(args){
  const { owner, repo } = repoOf(args);
  const bad = guardRepo(owner, repo, true);
  if(bad) return fail(bad, bad === 'repo_not_writable' ? writeMsg() : 'محتاج اسم الريبو.');
  const head = normBranch(args && (args.head || args.branch));
  if(!head) return fail('branch_required', 'محتاج اسم الفرع اللي فيه التعديل.');
  const base = String((args && args.base) || 'main').trim();
  if(PROTECTED_BRANCHES.indexOf(base) === -1) return fail('bad_base', 'الـ PR لازم يتفتح على main.');
  const title = String((args && args.title) || '').trim().slice(0, 140) || ('تعديل من ZYNEX: ' + head);
  const text = String((args && args.body) || '').trim().slice(0, 4000) || ('PR من شخصيات ZYNEX على فرع ' + head + '.');
  const r = await gh('/repos/' + owner + '/' + repo + '/pulls', { method: 'POST', body: { title, head, base, body: text } });
  if(r.status === 422){
    const exists = await gh('/repos/' + owner + '/' + repo + '/pulls?state=open&head=' + encodeURIComponent(owner + ':' + head));
    if(exists.status === 200 && Array.isArray(exists.body) && exists.body.length){
      const pr = exists.body[0];
      return { ok: true, action: 'open_pr', summary: 'في PR مفتوح خلاص للفرع ده: #' + pr.number + ' ' + pr.title, url: pr.html_url, data: { repo, number: pr.number, head, base } };
    }
    return fail('github_422', why(r));
  }
  if(r.status !== 201) return fail('github_' + r.status, why(r));
  const pr = r.body || {};
  return {
    ok: true, action: 'open_pr',
    summary: 'فتحت PR #' + pr.number + ' في ' + owner + '/' + repo + ': ' + title,
    url: pr.html_url,
    data: { repo, number: pr.number, head, base, title, state: pr.state }
  };
}

async function listActions(args){
  const { owner } = repoOf(args);
  const out = [];
  let repos = writeRepos();
  if(!CALLER.full){
    const mine = await gh('/user/repos?per_page=30&affiliation=owner&sort=updated');
    repos = (mine.status === 200 && Array.isArray(mine.body) ? mine.body : [])
      .map(r => r && r.name).filter(n => n).slice(0, 30);
  }
  for(const repo of repos){
    const br = await gh('/repos/' + owner + '/' + repo + '/branches?per_page=100');
    const branches = (br.status === 200 && Array.isArray(br.body) ? br.body : [])
      .map(x => x && x.name).filter(n => n && n.indexOf(BRANCH_PREFIX) === 0);
    const prs = await gh('/repos/' + owner + '/' + repo + '/pulls?state=all&per_page=30&sort=updated&direction=desc');
    const pulls = (prs.status === 200 && Array.isArray(prs.body) ? prs.body : [])
      .filter(p => p && p.head && String(p.head.ref || '').indexOf(BRANCH_PREFIX) === 0)
      .map(p => ({ number: p.number, title: p.title, state: p.state, url: p.html_url, head: p.head.ref, at: p.updated_at }));
    if(branches.length || pulls.length) out.push({ repo, branches, pulls });
  }
  const lines = out.map(x => x.repo + ': ' + x.pulls.length + ' PR، ' + x.branches.length + ' فرع');
  return {
    ok: true, action: 'list_actions',
    summary: lines.length ? ('آخر شغل الشخصيات على جيت هب — ' + lines.join(' | ')) : 'مفيش أي شغل من الشخصيات على جيت هب لحد دلوقتي.',
    url: 'https://github.com/' + owner + '?tab=repositories',
    data: { repos: out }
  };
}

const ACTIONS = {
  list_repos: listRepos,
  read_file: readFile,
  create_branch: createBranch,
  commit_file: commitFile,
  open_pr: openPr,
  list_actions: listActions
};

async function storedToken(uid){
  const KEY = process.env.FIREBASE_API_KEY || '';
  const em = process.env.ZYNEX_LEARNER_EMAIL || '';
  const pw = process.env.ZYNEX_LEARNER_PASSWORD || '';
  if(!KEY || !em || !pw || !uid) return '';
  try{
    const lr = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + encodeURIComponent(KEY), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: em, password: pw, returnSecureToken: true })
    });
    const lj = await lr.json().catch(() => null);
    const lt = (lr.ok && lj && lj.idToken) || '';
    if(!lt) return '';
    const base = 'https://firestore.googleapis.com/v1/projects/' + (process.env.FIREBASE_PROJECT || 'project-6d0c3bca-3838-493f-96f') + '/databases/(default)/documents/githubAuth/';
    const r = await fetch(base + encodeURIComponent(uid), { headers: { Authorization: 'Bearer ' + lt } });
    if(!r.ok) return '';
    const j = await r.json().catch(() => null);
    const tk = openToken(String((j && j.fields && j.fields.token && j.fields.token.stringValue) || ''));
    const lg = String((j && j.fields && j.fields.login && j.fields.login.stringValue) || '');
    return tk ? { token: tk, login: lg } : null;
  }catch(e){
    return null;
  }
}

async function callerEmail(idToken){
  const key = process.env.FIREBASE_API_KEY || '';
  if(!key || !idToken) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try{
    const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(key), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }), signal: ctrl.signal
    });
    if(!r.ok) return null;
    const j = await r.json().catch(() => null);
    const u = j && j.users && j.users[0];
    if(!u) return null;
    return { uid: String(u.localId || ''), email: String(u.email || '').toLowerCase() };
  }catch(e){
    return null;
  }finally{
    clearTimeout(timer);
  }
}

function readBody(req){
  return new Promise(resolve => {
    let b = '';
    req.on('data', c => { b += c; if(b.length > 200000) b = b.slice(0, 200000); });
    req.on('end', () => resolve(b));
  });
}

export const config = { maxDuration: 30 };

export default async function handler(req, res){
  if(req.method === 'OPTIONS'){ cors(res); res.statusCode = 204; return res.end(); }
  if(req.method === 'GET'){
    // فحص جاهزية بس: مفيش أي سر هنا، بس هل المفتاح متظبط على السيرفر
    return send(res, 200, { ok: true, configured: !!token(), actions: Object.keys(ACTIONS) });
  }
  if(req.method !== 'POST') return send(res, 405, { ok: false, error: 'method', summary: 'POST بس.' });
  let body = {};
  try{ body = JSON.parse((await readBody(req)) || '{}'); }catch(e){ return send(res, 400, { ok: false, error: 'bad_json', summary: 'الطلب مش JSON سليم.' }); }

  const admin = String(req.headers['x-zynex-admin'] || '');
  const isAdmin = !!process.env.CRON_SECRET && admin === process.env.CRON_SECRET;
  if(!isAdmin){
    const me = body.idToken ? await callerEmail(String(body.idToken)) : null;
    if(!me || !me.uid) return send(res, 401, { ok: false, error: 'signin_required', summary: 'لازم تسجل دخول الأول، وبعد كده تربط حساب جيت هب بتاعك من زرار «ربط جيت هب».' });
    const link = await storedToken(me.uid);
    LIVE_TOKEN = (link && link.token) || '';
    const full = allowedEmails().indexOf(me.email) !== -1;
    CALLER = { login: (link && link.login) || '', full: full };
    if(!full && !LIVE_TOKEN) return send(res, 403, { ok: false, error: 'github_not_linked', summary: 'حسابك مش مربوط بجيت هب لسه. اضغط «ربط جيت هب» ووافق، وبعدها ارجع لي.' });
  }
  if(!token()) return send(res, 503, { ok: false, error: 'github_not_configured', summary: 'أداة جيت هب مش متظبطة على السيرفر لسه (مفتاحها مش موجود).' });

  const action = String(body.action || '').trim().toLowerCase();
  const args = (body.args && typeof body.args === 'object') ? body.args : {};
  if(args.persona) args.persona = String(args.persona).slice(0, 24);
  const fn = ACTIONS[action];
  if(!fn) return send(res, 400, { ok: false, error: 'unknown_action', summary: 'الأكشن ده مش موجود. المتاح: ' + Object.keys(ACTIONS).join(', ') });

  let out;
  try{ out = await fn(args); }catch(e){ out = fail('exception', 'حصل خطأ وأنا بنفذ: ' + String((e && e.message) || e).slice(0, 140)); }
  if(out && !out.action) out.action = action;
  return send(res, out && out.ok ? 200 : 400, out);
}
