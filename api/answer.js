// ZYNEX answer path (backend contract for the front end).
// POST {question, persona?} -> {source:'store', answer, topic, sources, persona} | {source:'miss'}
// The store is searched first; the model is only asked when nothing matches.
const PROJECT = process.env.FIREBASE_PROJECT || 'project-6d0c3bca-3838-493f-96f';
const API_KEY = process.env.FIREBASE_API_KEY || '';
const LEARNER_EMAIL = process.env.ZYNEX_LEARNER_EMAIL || '';
const LEARNER_PASS = process.env.ZYNEX_LEARNER_PASSWORD || '';
const ALLOW = process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io';
const ROUTER = process.env.ROUTER_SELF_URL || 'https://thulathi-ai.vercel.app';

function cors(res){
  res.setHeader('Access-Control-Allow-Origin', ALLOW);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}
const send = (res, code, obj) => { cors(res); res.statusCode = code; res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };

async function token(){
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ email: LEARNER_EMAIL, password: LEARNER_PASS, returnSecureToken:true })
  });
  const j = await r.json().catch(()=>({}));
  if(!r.ok) throw new Error('auth');
  return j.idToken;
}

function norm(s){ return String(s||'').toLowerCase().replace(/[\u064B-\u065F\u0670]/g,'').replace(/[إأآا]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\p{L}\p{N} ]/gu,' ').replace(/\s+/g,' ').trim(); }

function score(q, entry){
  const qs = norm(q).split(' ').filter(w => w.length > 2);
  if(!qs.length) return 0;
  const hay = norm((entry.topic || '') + ' ' + (entry.searchText || '') + ' ' + (entry.answer || ''));
  let hits = 0;
  for(const w of qs) if(hay.indexOf(w) !== -1) hits++;
  return hits / qs.length;
}

async function readStore(tok){
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/knowledge?pageSize=300`, { headers:{ Authorization:'Bearer '+tok } });
  const j = await r.json().catch(()=>({}));
  if(!r.ok) throw new Error('store read');
  return (j.documents || []).map(d => {
    const f = d.fields || {};
    return {
      id: (d.name || '').split('/').pop(),
      topic: (f.topic && f.topic.stringValue) || '',
      answer: (f.answer && f.answer.stringValue) || '',
      persona: (f.persona && f.persona.stringValue) || '',
      searchText: (f.searchText && f.searchText.stringValue) || '',
      learnedAt: (f.learnedAt && f.learnedAt.stringValue) || '',
      sources: JSON.parse((f.sourcesJson && f.sourcesJson.stringValue) || '[]')
    };
  });
}

async function askModel(question, persona){
  const r = await fetch(ROUTER + '/v1/chat/completions', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ messages:[{role:'user',content:question}] })
  });
  if(!r.ok) return '';
  const ct = r.headers.get('content-type') || '';
  if(ct.indexOf('event-stream') === -1){ const j = await r.json(); return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || ''; }
  const rd = r.body.getReader(); const dec = new TextDecoder(); let buf='', out='';
  while(true){ const {done, value} = await rd.read(); if(done) break; buf += dec.decode(value,{stream:true}); const parts = buf.split('\n'); buf = parts.pop();
    for(const line of parts){ const s = line.trim(); if(!s.startsWith('data:')) continue; const d = s.slice(5).trim(); if(d === '[DONE]') continue;
      try{ const o = JSON.parse(d); const c = o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content; if(c) out += c; }catch(e){} } }
  return out;
}

export const config = { maxDuration: 60 };

export default async function handler(req, res){
  if(req.method === 'OPTIONS'){ cors(res); res.statusCode = 204; return res.end(); }
  const url = new URL(req.url, 'http://x');
  let question = url.searchParams.get('q') || '';
  let persona = url.searchParams.get('persona') || '';
  if(req.method === 'POST'){
    let b = '';
    await new Promise(r => { req.on('data', c => b += c); req.on('end', r); });
    try{ const p = JSON.parse(b || '{}'); question = p.question || question; persona = p.persona || persona; }catch(e){}
  }
  if(!question) return send(res, 400, { error: 'question required' });
  try{
    const tok = await token();
    const entries = await readStore(tok);
    let best = null, bestScore = 0;
    for(const e of entries){ const s = score(question, e); if(s > bestScore){ bestScore = s; best = e; } }
    if(best && bestScore >= 0.6){
      return send(res, 200, { source:'store', score:Number(bestScore.toFixed(2)), topic:best.topic, answer:best.answer, sources:best.sources, persona:best.persona, learnedAt:best.learnedAt });
    }
    const answer = await askModel(question, persona);
    return send(res, 200, { source:'model', answer: answer || '', storeSize: entries.length, note:'no matching entry in the store' });
  }catch(e){
    return send(res, 500, { error: String(e && e.message || e) });
  }
}
