// GitHub OAuth for each user: consent on GitHub, token kept server-side only.
import crypto from 'crypto';

const CLIENT_ID = process.env.GITHUB_OAUTH_CLIENT_ID || '';
const CLIENT_SECRET = process.env.GITHUB_OAUTH_CLIENT_SECRET || '';
const BASE = process.env.PUBLIC_BASE || 'https://thulathi-ai.vercel.app';
const CALLBACK = BASE + '/api/github-oauth';
const APP_HOME = process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io';
const PROJECT = process.env.FIREBASE_PROJECT || 'project-6d0c3bca-3838-493f-96f';
const FS = () => 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents';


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

function send(res, code, obj){ res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); }
function redirect(res, url){ res.statusCode = 302; res.setHeader('Location', url); res.end(); }

async function learnerToken(){
 const KEY = process.env.FIREBASE_API_KEY || '';
 const em = process.env.ZYNEX_LEARNER_EMAIL || '';
 const pw = process.env.ZYNEX_LEARNER_PASSWORD || '';
 if(!KEY || !em || !pw) return '';
 const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + KEY, {
  method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ email: em, password: pw, returnSecureToken: true })
 });
 const j = await r.json().catch(() => null);
 return (r.ok && j && j.idToken) || '';
}

async function caller(idToken){
 const KEY = process.env.FIREBASE_API_KEY || '';
 if(!KEY || !idToken) return null;
 const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + KEY, {
  method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ idToken })
 });
 const j = await r.json().catch(() => null);
 const u = j && j.users && j.users[0];
 return u ? { uid: u.localId, email: u.email || '' } : null;
}

const sign = (s) => crypto.createHmac('sha256', CLIENT_SECRET || 'x').update(s).digest('hex').slice(0, 32);
async function makeState(uid, email){
 const n = crypto.randomBytes(6).toString('hex');
 const lt = await learnerToken();
 if(lt){
  await fetch(FS() + '/githubAuthState/' + n, { method:'PATCH', headers:{ Authorization:'Bearer ' + lt, 'Content-Type':'application/json' },
   body: JSON.stringify({ fields: { uid: { stringValue: String(uid) }, email: { stringValue: String(email || '').toLowerCase() }, at: { stringValue: new Date().toISOString() } } }) });
 }
 return uid + '.' + n + '.' + sign(uid + '.' + n);
}
function readState(state){
 const parts = String(state || '').split('.');
 if(parts.length !== 3) return null;
 if(sign(parts[0] + '.' + parts[1]) !== parts[2]) return null;
 return { uid: parts[0], nonce: parts[1] };
}
async function stateEmail(nonce){
 const lt = await learnerToken();
 if(!lt) return '';
 const r = await fetch(FS() + '/githubAuthState/' + encodeURIComponent(nonce), { headers:{ Authorization:'Bearer ' + lt } });
 if(!r.ok) return '';
 const j = await r.json().catch(() => null);
 return String((j && j.fields && j.fields.email && j.fields.email.stringValue) || '');
}

async function putToken(uid, token, login, email){
 const sealed = sealToken(token);
 if(!sealed) return false; // مفيش مفتاح على السيرفر: منرفضش نخزن خام
 const tok = await learnerToken();
 if(!tok) return false;
 const r = await fetch(FS() + '/githubAuth/' + encodeURIComponent(uid), {
  method:'PATCH', headers:{ Authorization:'Bearer ' + tok, 'Content-Type':'application/json' },
  body: JSON.stringify({ fields: {
   token: { stringValue: sealToken(token) },
   login: { stringValue: String(login || '') },
   email: { stringValue: String(email || '').toLowerCase() },
   at: { stringValue: new Date().toISOString() }
  } })
 });
 if(r.ok && email){
  await fetch(FS() + '/githubAuthEmail/' + encodeURIComponent(String(email).toLowerCase()), { method:'PATCH',
   headers:{ Authorization:'Bearer ' + tok, 'Content-Type':'application/json' },
   body: JSON.stringify({ fields: { uid: { stringValue: String(uid) } } }) });
 }
 return r.ok;
}

async function getToken(uid){
 const tok = await learnerToken();
 if(!tok) return null;
 const r = await fetch(FS() + '/githubAuth/' + encodeURIComponent(uid), { headers:{ Authorization:'Bearer ' + tok } });
 if(!r.ok) return null;
 const j = await r.json().catch(() => null);
 const f = (j && j.fields) || {};
 const rawStr = f.token ? String(f.token.stringValue || '') : '';
 const raw = openToken(rawStr);
 return raw ? { token: raw, login: String((f.login && f.login.stringValue) || ''), sealed: rawStr.indexOf('enc1.') === 0 } : null;
}

export default async function handler(req, res){
 res.setHeader('Access-Control-Allow-Origin', APP_HOME);
 res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
 res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
 if(req.method === 'OPTIONS'){ res.statusCode = 204; return res.end(); }
 if(!CLIENT_ID || !CLIENT_SECRET) return send(res, 503, { error: 'oauth_not_configured' });

 const url = new URL(req.url, 'http://x');

 if(req.method === 'GET' && url.searchParams.get('code')){
  const st = readState(url.searchParams.get('state'));
  if(!st) return send(res, 400, { error: 'bad_state' });
  const uid = st.uid;
  const email = await stateEmail(st.nonce);
  const r = await fetch('https://github.com/login/oauth/access_token', {
   method:'POST', headers:{ 'Content-Type':'application/json', Accept:'application/json' },
   body: JSON.stringify({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, code: url.searchParams.get('code'), redirect_uri: CALLBACK })
  });
  const j = await r.json().catch(() => null);
  const token = j && j.access_token;
  if(!token) return send(res, 400, { error: 'no_token' });
  let login = '';
  try{
   const me = await fetch('https://api.github.com/user', { headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' } });
   const mj = await me.json().catch(() => null);
   login = (mj && mj.login) || '';
  }catch(e){}
  const ok = await putToken(uid, token, login, email);
  return redirect(res, APP_HOME + (ok ? '?github=connected' : '?github=save_failed'));
 }

 if(req.method === 'GET'){
  const idToken = url.searchParams.get('idToken') || '';
  const who = await caller(idToken);
  if(!who) return send(res, 401, { error: 'signin_required' });
  const state = await makeState(who.uid, who.email);
  const auth = 'https://github.com/login/oauth/authorize?client_id=' + encodeURIComponent(CLIENT_ID)
   + '&redirect_uri=' + encodeURIComponent(CALLBACK)
   + '&scope=' + encodeURIComponent('repo read:user')
   + '&state=' + encodeURIComponent(state);
  return redirect(res, auth);
 }

 let body = {};
 try{ body = JSON.parse((await new Promise((resolve) => { let b = ''; req.on('data', c => b += c); req.on('end', () => resolve(b || '{}')); })) || '{}'); }catch(e){}
 const who = await caller(String(body.idToken || ''));
 if(!who) return send(res, 401, { error: 'signin_required' });
 if(body.action === 'disconnect'){
  const tok = await learnerToken();
  if(tok) await fetch(FS() + '/githubAuth/' + encodeURIComponent(who.uid), { method:'DELETE', headers:{ Authorization:'Bearer ' + tok } });
  return send(res, 200, { ok: true, connected: false });
 }
 const found = await getToken(who.uid);
 return send(res, 200, { ok: true, connected: !!found, login: found ? found.login : '', sealed: !!(found && found.sealed) });
}

export const config = { maxDuration: 20 };
