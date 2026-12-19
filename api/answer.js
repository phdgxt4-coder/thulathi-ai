// ZYNEX answer path: store first, then live web search, then the model. Learns from real questions.
const PROJECT = process.env.FIREBASE_PROJECT || 'project-6d0c3bca-3838-493f-96f';
const API_KEY = process.env.FIREBASE_API_KEY || '';
const LEARNER_EMAIL = process.env.ZYNEX_LEARNER_EMAIL || '';
const LEARNER_PASS = process.env.ZYNEX_LEARNER_PASSWORD || '';
const ALLOW = process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io';
const ROUTER = process.env.ROUTER_SELF_URL || 'https://thulathi-ai.vercel.app';
const TAVILY_KEY = process.env.TAVILY_KEY || '';
const GOOGLE_KEY = process.env.GOOGLE_SEARCH_API_KEY || '';
const GOOGLE_CX = process.env.GOOGLE_SEARCH_CX || '';

const CACHE = new Map();               // question -> {at, payload}
const CACHE_TTL = 30 * 60 * 1000;
const CACHE_MAX = 200;

function cors(res){
  res.setHeader('Access-Control-Allow-Origin', ALLOW);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}
const send = (res, code, obj) => { cors(res); res.statusCode = code; res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };

const norm = (s) => String(s||'').toLowerCase()
  .replace(/[\u064B-\u065F\u0670]/g,'').replace(/[إأآا]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه')
  .replace(/[^\p{L}\p{N} ]/gu,' ').replace(/\s+/g,' ').trim();

async function token(){
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ email: LEARNER_EMAIL, password: LEARNER_PASS, returnSecureToken:true })
  });
  const j = await r.json().catch(()=>({}));
  if(!r.ok) throw new Error('auth');
  return j.idToken;
}

async function readStore(tok){
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/knowledge?pageSize=400`, { headers:{ Authorization:'Bearer '+tok } });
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

async function writeStore(tok, entry){
  const id = 'k_' + Buffer.from(norm(entry.topic)).toString('hex').slice(0,40) + '_' + Date.now().toString(36);
  const fields = {
    topic: { stringValue: entry.topic },
    answer: { stringValue: entry.answer },
    persona: { stringValue: entry.persona || 'max' },
    searchText: { stringValue: (entry.topic + ' ' + entry.answer).slice(0, 9000) },
    sourcesJson: { stringValue: JSON.stringify(entry.sources || []) },
    learnedAt: { stringValue: new Date().toISOString() }
  };
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/knowledge/${id}`, {
    method:'PATCH', headers:{ Authorization:'Bearer '+tok, 'Content-Type':'application/json' }, body: JSON.stringify({ fields })
  });
  return r.ok ? id : null;
}

function score(q, entry){
  const qs = norm(q).split(' ').filter(w => w.length > 2);
  if(!qs.length) return 0;
  const hay = norm((entry.topic||'') + ' ' + (entry.searchText||'') + ' ' + (entry.answer||''));
  let hits = 0;
  for(const w of qs) if(hay.indexOf(w) !== -1) hits++;
  return hits / qs.length;
}

/* ---------- search: Tavily when a key exists, keyless DuckDuckGo otherwise ---------- */
async function searchTavily(q){
  const r = await fetch('https://api.tavily.com/search', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ api_key: TAVILY_KEY, query: q, max_results: 5, search_depth: 'basic', include_answer: false })
  });
  if(!r.ok) return null;
  const j = await r.json().catch(()=>null);
  if(!j || !Array.isArray(j.results)) return null;
  return j.results.slice(0,5).map(x => ({ title: x.title || '', url: x.url || '', snippet: String(x.content || '').slice(0, 400) })).filter(x => x.url);
}

function stripTags(s){
  return String(s||'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#x27;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/\s+/g,' ').trim();
}

async function searchDuckDuckGo(q){
  try{
    const r = await fetch('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), {
      headers: { 'User-Agent':'Mozilla/5.0 (compatible; ZYNEX/1.0)', 'Accept-Language':'ar,en;q=0.8' }
    });
    if(!r.ok) return null;
    const html = await r.text();
    const out = [];
    const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
    let m;
    while((m = re.exec(html)) && out.length < 5){
      let url = m[1];
      const u = url.match(/uddg=([^&]+)/);
      if(u) url = decodeURIComponent(u[1]);
      if(url.indexOf('http') !== 0) continue;
      out.push({ title: stripTags(m[2]).slice(0,120), url, snippet: stripTags(m[3]||'').slice(0,300) });
    }
    return out.length ? out : null;
  }catch(e){ return null; }
}

async function searchDDGApi(q){
  try{
    const r = await fetch('https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&q=' + encodeURIComponent(q), { headers: { 'User-Agent':'Mozilla/5.0 (compatible; ZYNEX/1.0)', 'Accept-Language':'ar,en;q=0.8' } });
    if(!r.ok) return null;
    const j = await r.json().catch(()=>null);
    if(!j) return null;
    const out = [];
    if(j.AbstractText){
      out.push({ title: j.Heading || q, url: j.AbstractURL || ('https://duckduckgo.com/?q=' + encodeURIComponent(q)), snippet: j.AbstractText.slice(0, 400) });
    }
    for(const t of (j.RelatedTopics || []).slice(0, 6)){
      const items = t.Topics ? t.Topics : [t];
      for(const x of items){
        if(x.Text && x.FirstURL && out.length < 5) out.push({ title: x.Text.slice(0,100), url: x.FirstURL, snippet: x.Text.slice(0,300) });
      }
    }
    return out.length ? out : null;
  }catch(e){ return null; }
}

async function searchWikipedia(q){
  try{
    const u = 'https://ar.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(q) + '&format=json&srlimit=5';
    const r = await fetch(u, { headers: { 'User-Agent':'ZYNEX/1.0 (learning bot; contact: phdgxt4@gmail.com)', 'Accept-Language':'ar,en;q=0.8' } });
    if(!r.ok) return null;
    const j = await r.json().catch(()=>null);
    const items = (j && j.query && j.query.search) || [];
    if(!items.length) return null;
    return items.slice(0,5).map(x => ({
      title: x.title,
      url: 'https://ar.wikipedia.org/wiki/' + encodeURIComponent(String(x.title).replace(/ /g,'_')),
      snippet: stripTags(x.snippet || '')
    }));
  }catch(e){ return null; }
}

async function searchMojeek(q){
  try{
    const r = await fetch('https://www.mojeek.com/search?q=' + encodeURIComponent(q), {
      headers: { 'User-Agent':'Mozilla/5.0 (compatible; ZYNEX/1.0)' }
    });
    if(!r.ok) return null;
    const html = await r.text();
    const out = [];
    const re = /<a[^>]+class="ob"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let m;
    while((m = re.exec(html)) && out.length < 5){
      const url = m[1];
      if(url.indexOf('http') !== 0) continue;
      out.push({ title: stripTags(m[2]).slice(0,120), url, snippet: '' });
    }
    return out.length ? out : null;
  }catch(e){ return null; }
}

async function searchBing(q){
  try{
    const r = await fetch('https://www.bing.com/search?q=' + encodeURIComponent(q) + '&setlang=ar', {
      headers: { 'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36', 'Accept-Language':'ar,en;q=0.8' }
    });
    if(!r.ok) return null;
    const html = await r.text();
    const out = [];
    const re = /<li class="b_algo"[\s\S]*?<h2>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<p[^>]*>([\s\S]*?)<\/p>)?/g;
    let m;
    while((m = re.exec(html)) && out.length < 5){
      const url = m[1];
      if(url.indexOf('http') !== 0) continue;
      out.push({ title: stripTags(m[2]).slice(0,120), url, snippet: stripTags(m[3]||'').slice(0,300) });
    }
    return out.length ? out : null;
  }catch(e){ return null; }
}

async function searchSearx(q){
  const hosts = ['https://searx.be', 'https://search.bus-hit.me', 'https://priv.au'];
  for(const h of hosts){
    try{
      const r = await fetch(h + '/search?q=' + encodeURIComponent(q) + '&format=json', {
        headers: { 'User-Agent':'Mozilla/5.0 (compatible; ZYNEX/1.0)', 'Accept':'application/json' }
      });
      if(!r.ok) continue;
      const j = await r.json().catch(()=>null);
      const items = (j && j.results) || [];
      if(!items.length) continue;
      return items.slice(0,5).map(x => ({ title: x.title || '', url: x.url || '', snippet: String(x.content || '').slice(0,300) })).filter(x => x.url);
    }catch(e){}
  }
  return null;
}

async function searchGoogle(q){
  if(!GOOGLE_KEY || !GOOGLE_CX) return { skipped:true, results:null };
  try{
    const u = 'https://www.googleapis.com/customsearch/v1?key=' + encodeURIComponent(GOOGLE_KEY) + '&cx=' + encodeURIComponent(GOOGLE_CX) + '&num=5&hl=ar&q=' + encodeURIComponent(q);
    const r = await fetch(u);
    if(!r.ok){
      const t = await r.text().catch(()=> '');
      return { skipped:true, quota:/quota|rateLimit|dailyLimit|429|403/i.test(r.status + ' ' + t), results:null };
    }
    const j = await r.json().catch(()=>null);
    const items = (j && j.items) || [];
    if(!items.length) return { skipped:false, results:null };
    return { skipped:false, results: items.slice(0,5).map(x => ({ title: x.title || '', url: x.link || '', snippet: String(x.snippet || '').slice(0,300) })).filter(x => x.url) };
  }catch(e){ return { skipped:true, results:null }; }
}

async function searchWeb(q){
  const chain = [];
  // 1) Google Programmable Search: best coverage, 100 queries/day free
  const g = await searchGoogle(q);
  if(g.results && g.results.length) return { provider:'google', results:g.results, chain };
  chain.push(g.quota ? 'google-quota' : 'google');
  // 2) Tavily: strong answers, 1,000 credits/month, keep it for what Google cannot do
  if(TAVILY_KEY){
    const t = await searchTavily(q);
    if(t && t.length) return { provider:'tavily', results:t, chain };
    chain.push('tavily');
  } else chain.push('tavily-no-key');
  // 3) Wikipedia: always available, no quota
  const wk = await searchWikipedia(q);
  if(wk && wk.length) return { provider:'wikipedia', results:wk, chain };
  chain.push('wikipedia');
  // 4) keyless long shots (blocked from datacenter IPs in practice)
  const d = await searchDuckDuckGo(q);
  if(d && d.length) return { provider:'duckduckgo', results:d, chain };
  chain.push('ddg-html');
  const da = await searchDDGApi(q);
  if(da && da.length) return { provider:'duckduckgo-api', results:da, chain };
  chain.push('ddg-api');
  const mj = await searchMojeek(q);
  if(mj && mj.length) return { provider:'mojeek', results:mj, chain };
  chain.push('mojeek');
  const bing = await searchBing(q);
  if(bing && bing.length) return { provider:'bing', results:bing, chain };
  chain.push('bing');
  const sx = await searchSearx(q);
  if(sx && sx.length) return { provider:'searxng', results:sx, chain };
  chain.push('searxng');
  return { provider:'none', results: [], tried: chain };
}

/* عدّاد استهلاك لكل مزوّد في اليوم، محفوظ في Firestore */
async function bumpStat(tok, provider){
  if(!tok || !provider || provider === 'none') return;
  const day = new Date().toISOString().slice(0,10);
  const path = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/searchStats/${day}`;
  try{
    const r = await fetch(path, { headers:{ Authorization:'Bearer '+tok } });
    let fields = {};
    if(r.ok){ const j = await r.json(); fields = j.fields || {}; }
    const cur = Number((fields[provider] && fields[provider].integerValue) || 0) + 1;
    fields[provider] = { integerValue: String(cur) };
    fields.updatedAt = { stringValue: new Date().toISOString() };
    await fetch(path, { method:'PATCH', headers:{ Authorization:'Bearer '+tok, 'Content-Type':'application/json' }, body: JSON.stringify({ fields }) });
  }catch(e){}
}

async function askModel(messages){
  const r = await fetch(ROUTER + '/v1/chat/completions', {
    method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ messages })
  });
  if(!r.ok) return '';
  const ct = r.headers.get('content-type') || '';
  if(ct.indexOf('event-stream') === -1){ const j = await r.json(); return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || ''; }
  const rd = r.body.getReader(); const dec = new TextDecoder(); let buf='', out='';
  while(true){ const {done, value} = await rd.read(); if(done) break; buf += dec.decode(value,{stream:true});
    const parts = buf.split('\n'); buf = parts.pop();
    for(const line of parts){ const s = line.trim(); if(!s.startsWith('data:')) continue; const d = s.slice(5).trim(); if(d === '[DONE]') continue;
      try{ const o = JSON.parse(d); const c = o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content; if(c) out += c; }catch(e){} } }
  return out;
}

const SMALL_TALK = /^(اهلا|أهلا|هاي|hi|hello|ازيك|إزيك|صباح|مساء|شكرا|شكرًا|تمام|ماشي|ok|اوك|تسلم|thanks)\b/i;
function durable(q){
  const t = String(q||'').trim();
  if(t.length < 18) return false;
  if(SMALL_TALK.test(t)) return false;
  return norm(t).split(' ').length >= 3;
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
  if(url.searchParams.get('probe')){
    const q = url.searchParams.get('probe') || 'test';
    const out = {};
    const t0 = Date.now();
    const ddg = await searchDuckDuckGo(q); out['ddg-html'] = ddg ? ddg.length : 0;
    const dda = await searchDDGApi(q); out['ddg-api'] = dda ? dda.length : 0;
    const mj = await searchMojeek(q); out['mojeek'] = mj ? mj.length : 0;
    const bing = await searchBing(q); out['bing'] = bing ? bing.length : 0;
    const sx = await searchSearx(q); out['searxng'] = sx ? sx.length : 0;
    const wk = await searchWikipedia(q); out['wikipedia'] = wk ? wk.length : 0;
    if(TAVILY_KEY){ const tv = await searchTavily(q); out['tavily'] = tv ? tv.length : 0; }
    return send(res, 200, { query: q, results: out, ms: Date.now() - t0, tavilyConfigured: !!TAVILY_KEY });
  }
  if(!question) return send(res, 400, { error: 'question required' });

  const ck = norm(question);
  const hit = CACHE.get(ck);
  if(hit && Date.now() - hit.at < CACHE_TTL) return send(res, 200, { ...hit.payload, cached: true });

  try{
    const tok = await token();
    const entries = await readStore(tok);

    let best = null, bestScore = 0;
    for(const e of entries){ const s = score(question, e); if(s > bestScore){ bestScore = s; best = e; } }
    if(best && bestScore >= 0.6){
      const payload = { source:'store', score:Number(bestScore.toFixed(2)), topic:best.topic, answer:best.answer, sources:best.sources, persona:best.persona, learnedAt:best.learnedAt };
      CACHE.set(ck, { at: Date.now(), payload });
      return send(res, 200, payload);
    }

    // live web search, then one model pass over the results
    const web = await searchWeb(question);
    await bumpStat(tok, web.provider);
    const ctx = web.results.map((x,i) => `[${i+1}] ${x.title} — ${x.url}\n${x.snippet || ''}`).join('\n\n');
    const messages = [
      { role:'system', content: 'أنت ZYNEX. جاوب من نتائج البحث دي بس، باختصار وبالعربي، واذكر أرقام المصادر [1] [2] جوه الإجابة. لو النتائج مش كفاية قول إنك مش لاقي معلومة مؤكدة.' },
      { role:'user', content: 'السؤال: ' + question + (ctx ? '\n\nنتائج البحث:\n' + ctx : '\n\n(مفيش نتائج بحث)') }
    ];
    const answer = await askModel(messages);
    if(!answer) return send(res, 502, { error: 'no answer' });

    let learned = null;
    if(web.results.length && durable(question) && !(best && bestScore >= 0.45)){
      learned = await writeStore(tok, { topic: question.trim(), answer: answer.trim(), persona: persona || 'max', sources: web.results.map(x => ({ title:x.title, url:x.url })) });
    }
    const payload = { source:'web', provider: web.provider, chainTried: web.chain || [], answer, sources: web.results.map(x => ({ title:x.title, url:x.url })), learned: !!learned, storeSize: entries.length + (learned ? 1 : 0) };
    CACHE.set(ck, { at: Date.now(), payload });
    if(CACHE.size > CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
    return send(res, 200, payload);
  }catch(e){
    return send(res, 500, { error: String(e && e.message || e) });
  }
}
