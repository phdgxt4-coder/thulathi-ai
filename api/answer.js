// Cache rule: keyed by question + voice + persona + store; a not-found answer is never stored or served.
// ZYNEX answer path: store first, then live web search, then the model. Learns from real questions.
const PROJECT = process.env.FIREBASE_PROJECT || 'project-6d0c3bca-3838-493f-96f';
const API_KEY = process.env.FIREBASE_API_KEY || '';
const LEARNER_EMAIL = process.env.ZYNEX_LEARNER_EMAIL || '';
const LEARNER_PASS = process.env.ZYNEX_LEARNER_PASSWORD || '';
const ALLOW = process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io';
const ROUTER = process.env.ROUTER_SELF_URL || 'https://thulathi-ai.vercel.app';
const TAVILY_KEYS = (process.env.TAVILY_API_KEYS || [process.env.TAVILY_KEY, process.env.TAVILY_API_KEY, process.env.TAVILY_API_KEY_2].filter(Boolean).join(','))
 .split(',').map(x => x.trim()).filter(Boolean);
const TAVILY_KEY = TAVILY_KEYS[0] || '';
const SERPER_KEY = process.env.SERPER_API_KEY || process.env.SERPER_KEY || '';
const SERPER_CREDITS_START = Number(process.env.SERPER_CREDITS_START || 2500);
const GOOGLE_KEY = process.env.GOOGLE_SEARCH_API_KEY || '';
const GOOGLE_CX = process.env.GOOGLE_SEARCH_CX || '';

const CACHE = new Map(); // question -> {at, payload}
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

/* توكن واحد لكل نسخة من الدالة: تسجيل الدخول كل طلب كان بيضرب حد Firebase */
let TOKEN_CACHE = { tok: '', exp: 0 };
async function token(){
 if(TOKEN_CACHE.tok && Date.now() < TOKEN_CACHE.exp) return TOKEN_CACHE.tok;
 const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
 method:'POST', headers:{'Content-Type':'application/json'},
 body: JSON.stringify({ email: LEARNER_EMAIL, password: LEARNER_PASS, returnSecureToken:true })
 });
 const j = await r.json().catch(()=>({}));
 if(!r.ok) throw new Error('auth');
 TOKEN_CACHE = { tok: j.idToken, exp: Date.now() + 45 * 60 * 1000 };
 return j.idToken;
}

const STORE_CACHE = { at: 0, entries: [] };
const STORE_TTL = 5 * 60 * 1000;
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

const STOP = new Set(['من','هو','هي','في','على','عن','ايه','إيه','ما','ماذا','التي','الذي','مين','كيف','ازاي','إزاي','ليه','امتى','متى','احدث','أحدث','اخر','آخر','اصدار','إصدار','نسخة','نسخه','سعر','أسعار','اسعار','بكام','النهارده','دلوقتي','يعني','بين','مع','ولا','او','أو','كل','ده','دي']);
function toks(t){ return norm(t).split(' ').filter(w => w.length > 2 && !STOP.has(w)); }

/* تشابه الموضوع بس: الكلمة المميزة لازم تتطابق، مش أي كلمة عامة في الإجابة */
function score(q, entry){
 const qs = toks(q), ts = toks(entry.topic || '');
 if(!qs.length || !ts.length) return 0;
 const shared = qs.filter(w => ts.indexOf(w) !== -1);
 if(shared.length < 2) return 0;
 if(shared.length !== qs.length) return 0; /* كل كلمات السؤال المميزة لازم تكون في نفس الموضوع */
 const union = new Set([...qs, ...ts]).size;
 return shared.length / union;
}

/* ---------- search: Tavily when a key exists, keyless DuckDuckGo otherwise ---------- */
async function searchTavilyKey(q, key){
 if(!key) return null;
 let r;
 try{
  r = await fetch('https://api.tavily.com/search', {
   method:'POST', headers:{'Content-Type':'application/json'},
   body: JSON.stringify({ api_key: key, query: q, max_results: 5, search_depth: 'basic', include_answer: false })
  });
 }catch(e){ return null; }
 if(!r.ok) return null;
 const j = await r.json().catch(()=>null);
 if(!j || !Array.isArray(j.results)) return null;
 return j.results.slice(0,5).map(x => ({ title: x.title || '', url: x.url || '', snippet: String(x.content || '').slice(0, 400) })).filter(x => x.url);
}
async function searchTavily(q){ return await searchTavilyKey(q, TAVILY_KEYS[0]); }

function stripTags(s){
 return String(s||'').replace(/<[^>]*>/g,' ').replace(/&/g,'&').replace(/"/g,'"').replace(/'/g,"'").replace(/</g,'<').replace(/>/g,'>').replace(/\s+/g,' ').trim();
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
 const re = / \s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<p[^>]*>([\s\S]*?)<\/p>)?/g;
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
 return { skipped:false, results: items.slice(0,8).map(x => ({ title: x.title || '', url: x.link || '', snippet: String(x.snippet || '').slice(0,300) })).filter(x => x.url) };
 }catch(e){ return { skipped:true, results:null }; }
}

async function searchSerper(q){
 const key = SERPER_KEY;
 if(!key) return { skipped:true, results:null };
 try{
 const r = await fetch('https://google.serper.dev/search', {
 method:'POST', headers:{ 'X-API-KEY': key, 'Content-Type':'application/json' },
 body: JSON.stringify({ q, num: 10, hl: /[A-Za-z]{3,}/.test(q) ? 'en' : 'ar' })
 });
 if(!r.ok) return { skipped:true, quota: r.status === 429 || r.status === 403, results:null };
 const j = await r.json().catch(()=>null);
 const items = (j && j.organic) || [];
 if(!items.length) return { skipped:false, results:null };
 return { skipped:false, results: items.slice(0,5).map(x => ({ title: x.title || '', url: x.link || '', snippet: String(x.snippet || '').slice(0,300) })).filter(x => x.url) };
 }catch(e){ return { skipped:true, results:null }; }
}

const SEARCH_ORDER = (process.env.SEARCH_ORDER || 'serper,tavily,tavily2,wikipedia,google,ddg,ddg-api,mojeek,bing,searxng')
 .split(',').map(x => x.trim()).filter(Boolean);

const SEARCHERS = {
 serper: { has: () => !!SERPER_KEY, run: async (q) => { const r = await searchSerper(q); return r.results; } },
 tavily: { has: () => !!TAVILY_KEYS[0], run: async (q) => await searchTavilyKey(q, TAVILY_KEYS[0]) },
 tavily2: { has: () => !!TAVILY_KEYS[1], run: async (q) => await searchTavilyKey(q, TAVILY_KEYS[1]) },
 wikipedia: { has: () => true, run: async (q) => await searchWikipedia(q) },
 google: { has: () => !!process.env.GOOGLE_SEARCH_API_KEY, run: async (q) => { const r = await searchGoogle(q); return r.results; } },
 ddg: { has: () => true, run: async (q) => await searchDuckDuckGo(q) },
 'ddg-api': { has: () => true, run: async (q) => await searchDDGApi(q) },
 mojeek: { has: () => true, run: async (q) => await searchMojeek(q) },
 bing: { has: () => true, run: async (q) => await searchBing(q) },
 searxng: { has: () => true, run: async (q) => await searchSearx(q) },
};

/* عدّاد يومي لكل مزوّد + رصيد Serper المتبقي */
const FS_BASE = () => `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
async function bumpStat(tok, provider){
 if(!tok || !provider || provider === 'none') return;
 try{
  const day = new Date().toISOString().slice(0,10);
  await fetch(FS_BASE() + ':commit', {
   method:'POST', headers:{ Authorization:'Bearer ' + tok, 'Content-Type':'application/json' },
   body: JSON.stringify({ writes:[ { transform:{ document:`projects/${PROJECT}/databases/(default)/documents/searchStats/${day}`,
    fieldTransforms:[ { fieldPath: provider, increment:{ integerValue:'1' } } ] } } ] })
  });
 }catch(e){}
 if(provider === 'serper') await bumpSerperCredits(tok);
}
const BOT_CACHE = { at: 0, n: 0 };
async function botCountToday(tok){
 if(!tok) return 0;
 if(Date.now() - BOT_CACHE.at < 60000) return BOT_CACHE.n;
 try{
  const day = new Date().toISOString().slice(0,10);
  const r = await fetch(FS_BASE() + '/searchStats/' + day, { headers:{ Authorization:'Bearer ' + tok } });
  if(!r.ok) return BOT_CACHE.n;
  const j = await r.json().catch(()=>null);
  const f = (j && j.fields) || {};
  BOT_CACHE.at = Date.now();
  BOT_CACHE.n = Number((f.bot_answers && f.bot_answers.integerValue) || 0);
  return BOT_CACHE.n;
 }catch(e){ return BOT_CACHE.n; }
}
async function bumpBot(tok){
 if(!tok) return;
 try{
  const day = new Date().toISOString().slice(0,10);
  BOT_CACHE.at = Date.now(); BOT_CACHE.n = (BOT_CACHE.n || 0) + 1;
  await fetch(FS_BASE() + ':commit', {
   method:'POST', headers:{ Authorization:'Bearer ' + tok, 'Content-Type':'application/json' },
   body: JSON.stringify({ writes:[ { transform:{ document:`projects/${PROJECT}/databases/(default)/documents/searchStats/${day}`,
    fieldTransforms:[ { fieldPath: 'bot_answers', increment:{ integerValue:'1' } } ] } } ] })
  });
 }catch(e){}
}
async function bumpSerperCredits(tok){
 try{
  await fetch(FS_BASE() + ':commit', {
   method:'POST', headers:{ Authorization:'Bearer ' + tok, 'Content-Type':'application/json' },
   body: JSON.stringify({ writes:[ { transform:{ document:`projects/${PROJECT}/databases/(default)/documents/searchStats/_totals`,
    fieldTransforms:[ { fieldPath: 'serperUsed', increment:{ integerValue:'1' } } ] } } ] })
  });
  const r = await fetch(FS_BASE() + '/searchStats/_totals', { headers:{ Authorization:'Bearer ' + tok } });
  const j = await r.json().catch(()=>null);
  const used = Number((j && j.fields && j.fields.serperUsed && j.fields.serperUsed.integerValue) || 0);
  await fetch(FS_BASE() + '/searchStats/_totals?updateMask.fieldPaths=creditsLeft', {
   method:'PATCH', headers:{ Authorization:'Bearer ' + tok, 'Content-Type':'application/json' },
   body: JSON.stringify({ fields:{ creditsLeft:{ integerValue:String(Math.max(0, SERPER_CREDITS_START - used)) } } })
  });
 }catch(e){}
}

const SKILL_CACHE = new Map();
async function personaSkills(tok, personaId){
 const id = String(personaId || 'max').trim() || 'max';
 if(SKILL_CACHE.has(id)) return SKILL_CACHE.get(id);
 if(!tok) return [];
 try{
  const r = await fetch(FS_BASE() + '/personas/' + encodeURIComponent(id), { headers:{ Authorization:'Bearer ' + tok } });
  if(!r.ok) return [];
  const j = await r.json().catch(()=>null);
  const arr = (j && j.fields && j.fields.skills && j.fields.skills.arrayValue && j.fields.skills.arrayValue.values) || [];
  const list = arr.map(v => String((v && v.stringValue) || '')).filter(Boolean);
  SKILL_CACHE.set(id, list);
  return list;
 }catch(e){ return []; }
}

const GREETING = /^(\s*)(ازيك|إزيك|ازيك يا|إزيك يا|اهلا|أهلا|أهلاً|هاي|هالو|هالو|hi|hello|hey|صباح الخير|صباح النور|مساء الخير|مساء النور|شكرا|شكراً|متشكر|تسلم|تسلمي|تمام|ماشي|اوك|أوك|ok|okay|مع السلامة|باي|سلام|السلام عليكم|اخبارك|أخبارك|إيه الأخبار|ايه الاخبار|عامل ايه|عاملة ايه|إيه الأخبار يا)/i;
const QUESTIONISH = /(\?|؟|ايه|إيه|ازاي|إزاي|ليه|امتى|متى|فين|كام|مين|هل|يعني|اشرح|قولي|اعملي|اكتبلي|ساعدني|عايز|محتاج|ابحث|دور)/i;
const SELFQ = /(انت مين|إنت مين|مين انت|مين إنت|اسمك ايه|اسمك إيه|انت بتعمل ايه|إنت بتعمل ايه|انت مين يا|عرف بنفسك|انت مين\؟)/i;
function isSmallTalk(q){
 const t = String(q || '').trim();
 if(!t) return true;
 if(t.length > 60) return false;
 const m = t.match(GREETING);
 if(!m) return false;
 const rest = t.slice(m[0].length).replace(/[\s،,.!؟?ـ]+/g, '');
 if(rest.length < 12 && !QUESTIONISH.test(rest)) return true;
 return false;
}

const NF = (t) => /(مفيش في نتائج البحث|مش لاقي معلومة|مش لاقي إجابة واضحة|مش قادر أجاوب|مش قادر أرد|لقيت نتائج بس الرد اتأخر)/.test(String(t || '').slice(0, 140));
const NOT_FOUND = 'مفيش في نتائج البحث معلومة مؤكدة عن ده.';

/* استعلام بحث دقيق من الموديل نفسه: بيحوّل السؤال لكلمات مفتاحية إنجليزية */
async function searchQueryFor(question){
 try{
  const q = await askModel([
   { role:'system', content: 'حوّل سؤال المستخدم لاستعلام بحث قصير جدًا (٤ لـ ١٠ كلمات) بالإنجليزي، كلمات مفتاحية بس، من غير أي شرح ولا علامات ترقيم. لو السؤال عن إصدار اكتب اسم المكتبة + latest version release. رد بالاستعلام فقط.' },
   { role:'user', content: String(question || '').slice(0, 300) }
  ]);
  const line = String(q || '').split('\n').map(x => x.trim()).filter(Boolean)[0] || '';
  const clean = line.replace(/^["'«»]+|["'«»]+$/g, '').trim();
  return clean.length >= 3 && clean.length <= 120 ? clean : '';
 }catch(e){ return ''; }
}

function queryVariants(q){
 const t = String(q || '').trim();
 const out = [t];
 if(/إصدار|اصدار|نسخة|نسخه|version|release|latest|أحدث|احدث|آخر|اخر/i.test(t)){
  const latin = (t.match(/[A-Za-z][A-Za-z0-9.+#-]{1,}/g) || []).join(' ');
  if(latin) out.push(latin + ' latest version release notes');
  else out.push(t + ' latest version');
 }
 return [...new Set(out.filter(Boolean))].slice(0, 2);
}

async function searchWeb(q, extra){
 const chain = [];
 const merged = []; const seen = {};
 let firstProvider = '';
 const variants = [ ...(extra ? [extra] : []), ...queryVariants(q) ].filter((v, i, a) => v && a.indexOf(v) === i);
 for(const variant of variants){
  for(const name of SEARCH_ORDER){
   const p = SEARCHERS[name];
   if(!p) { chain.push(name + ':unknown'); continue; }
   const available = p.has ? p.has() : (!p.needsKey || !!process.env[p.needsKey]);
   if(!available) { chain.push(name + ':no-key'); continue; }
   let results = null;
   try{ results = await p.run(variant); }catch(e){ results = null; }
   if(results && results.length){
    if(!firstProvider) firstProvider = name;
    chain.push(name + ':' + (variant === q ? 'q' : 'q2'));
    for(const r of results){ if(r && r.url && !seen[r.url]){ seen[r.url] = 1; merged.push(r); } }
    break;
   }
   chain.push(name + ':empty');
  }
  if(merged.length >= 8) break;
 }
 if(merged.length) return { provider: firstProvider, results: merged.slice(0, 8), chain };
 return { provider:'none', results: [], tried: chain };
}

async function searchWebLegacy(q){
 const chain = [];
 for(const name of SEARCH_ORDER){
 const p = SEARCHERS[name];
 if(!p) { chain.push(name + ':unknown'); continue; }
 const available = p.has ? p.has() : (!p.needsKey || !!process.env[p.needsKey]);
 if(!available) { chain.push(name + ':no-key'); continue; }
 let results = null;
 try{ results = await p.run(q); }catch(e){ results = null; }
 if(results && results.length) return { provider: name, results, chain };
 chain.push(name + ':empty');
 }
 return { provider:'none', results: [], tried: chain };
}

async function askModel(messages, maxTokens, imgs){
 const r = await fetch(ROUTER + '/v1/chat/completions', {
 method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(Object.assign(maxTokens ? { messages, max_tokens: maxTokens } : { messages }, (imgs && imgs.length) ? { images: imgs } : {}))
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

/* ==== تنظيف الإجابة: مفيش أرقام مصادر ولا علامات أدوات، ومفيش سطر «جاري البحث» ==== */
function cleanAnswer(t){
 return String(t || '')
  .replace(/[\u3010\u3011\[\]]\s*\d{1,2}\s*(?=[\s.,،؛;:!؟?]|$)/g, '')
  .replace(/\[\s*(?:source|مصدر|ref)\s*\d*\s*\]/gi, '')
  .replace(/【[^】]*】/g, '')
  .replace(/\[[^\]]*†[^\]]*\]/g, '')
  .replace(/<\/?\s*(tool|tool_call|function_call|search)[^>]*>/gi, '')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();
}
const PROCESS_ONLY = /^(جاري|جارٍ|دعني|دعيني|سأبحث|سابحث|هبحث|أبحث|ابحث|سأقوم|ساقوم|هقوم|لحظة|انتظر|استنى|أتحقق|اتحقق|سأتحقق|ببحث|أنا الآن|انا الان|الآن سأ|حالياً أقوم)/i;
function isProcessOnly(t){
 const x = String(t || '').trim();
 if(!x) return true;
 if(x.length > 260) return false;
 const firstLine = x.split('\n')[0].trim();
 if(!PROCESS_ONLY.test(firstLine)) return false;
 const hasFact = /\d/.test(x);
 return !hasFact || x.length < 140;
}

export const config = { maxDuration: 30 };

/* ميزانية زمنية صارمة: الرد لازم يطلع قبل ٢٠ ثانية حتى لو البحث أو الموديل اتأخر */
const BUDGET_MS = Number(process.env.ANSWER_BUDGET_MS || 25000);
let T0 = Date.now();
const LEFT = () => BUDGET_MS - (Date.now() - T0);
const step = (p, cap) => race(p, Math.max(600, Math.min(cap, LEFT() - 400)));
const race = (p, ms) => Promise.race([
 p,
 new Promise(resolve => setTimeout(() => resolve(null), ms))
]);



export default async function handler(req, res){
 if(req.method === 'OPTIONS'){ cors(res); res.statusCode = 204; return res.end(); }
 T0 = Date.now();
 const url = new URL(req.url, 'http://x');
 let question = url.searchParams.get('q') || '';
 let persona = url.searchParams.get('persona') || '';
 let storeFlag = url.searchParams.get('store') !== 'false';
 let voice = url.searchParams.get('voice') || '';
 let contextLine = url.searchParams.get('context') || '';
 let historyRaw = url.searchParams.get('history') || '';
 let convId = url.searchParams.get('conv') || url.searchParams.get('conversation') || '';
 let images = [];
 if(req.method === 'POST'){
 let b = '';
 await new Promise(r => { req.on('data', c => b += c); req.on('end', r); });
 try{
  const p = JSON.parse(b || '{}');
  question = p.question || question;
  persona = p.persona || persona;
  if(p.store === false || p.store === 'false') storeFlag = false;
  if(p.voice) voice = String(p.voice);
  if(p.context) contextLine = String(p.context);
  if(p.history) historyRaw = typeof p.history === 'string' ? p.history : JSON.stringify(p.history);
  if(p.conv) convId = String(p.conv);
  if(Array.isArray(p.images)) images = p.images.filter(u => typeof u === 'string' && /^data:image\//.test(u)).slice(0, 4);
  if(p.conversation) convId = String(p.conversation);
 }catch(e){}
 }
 if(url.searchParams.get('search')){
 const q = url.searchParams.get('search') || '';
 const web = await searchWeb(q);
 return send(res, 200, { query: q, provider: web.provider, chain: web.chain || [], results: web.results || [] });
 }
 if(url.searchParams.get('stats')){
 try{
  const tok = await token();
  const day = new Date().toISOString().slice(0,10);
  const out = {};
  for(const p of [day, '_totals']){
   const r = await fetch(FS_BASE() + '/searchStats/' + p, { headers:{ Authorization:'Bearer ' + tok } });
   if(!r.ok) continue;
   const j = await r.json().catch(()=>null);
   const f = (j && j.fields) || {};
   const flat = {};
   for(const k of Object.keys(f)){ flat[k] = Number(f[k].integerValue || 0); }
   out[p] = flat;
  }
  const used = (out._totals && out._totals.serperUsed) || 0;
  if(out._totals) out._totals.creditsLeft = Math.max(0, SERPER_CREDITS_START - used);
  return send(res, 200, { date: day, stats: out, serperCreditsStart: SERPER_CREDITS_START });
 }catch(e){ return send(res, 500, { error:String(e && e.message || e) }); }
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
 if(TAVILY_KEYS[0]){ const tv = await searchTavilyKey(q, TAVILY_KEYS[0]); out['tavily'] = tv ? tv.length : 0; }
 if(TAVILY_KEYS[1]){ const tv2 = await searchTavilyKey(q, TAVILY_KEYS[1]); out['tavily2'] = tv2 ? tv2.length : 0; }
 if(SERPER_KEY){ const sp = await searchSerper(q); out['serper'] = (sp.results || []).length; }
 return send(res, 200, { query: q, results: out, ms: Date.now() - t0, tavilyConfigured: !!TAVILY_KEY });
 }
 if(!question) return send(res, 400, { error: 'question required' });

 const helperMode = String(voice).toLowerCase() === 'helper';
 let history = [];
 if(historyRaw){
  try{
   const arr = typeof historyRaw === 'string' ? JSON.parse(historyRaw) : historyRaw;
   if(Array.isArray(arr)){
    history = arr.slice(-120).map(m => ({
     role: (m && String(m.role).toLowerCase() === 'assistant') ? 'assistant' : 'user',
     content: String((m && m.content) || '').slice(0, 600)
    })).filter(m => m.content.trim());
    { let tot = 0; const keep = []; for(let i = history.length - 1; i >= 0; i--){ tot += history[i].content.length; if(tot > 24000) break; keep.unshift(history[i]); } history = keep; }
   }
  }catch(e){ history = []; }
 }
 const REFERENTIAL = /(بينهم|بين الاتنين|الاتنين|اللي قبله|اللي قبلها|اللي فات|(^|\s)كده(\s|$)|(^|\s)دول(\s|$)|(^|\s)ده(\s|$|[؟?!.,])|(^|\s)دي(\s|$|[؟?!.,])|(^|\s)برضه(\s|$)|(^|\s)نفسه(\s|$)|(^|\s)نفسها(\s|$)|^طب )/;
 const looksLikeTopic = (q) => { const t = String(q).trim(); const w = t.split(/\s+/).length; return w >= 4 && !REFERENTIAL.test(t) && !/^(طب|طيب|و |ماشي|ايوه|أيوه)/.test(t); };
 const contextDependent = !images.length && !history.length && String(question).trim().split(/\s+/).length <= 6 && REFERENTIAL.test(String(question));
 if(contextDependent) return send(res, 200, { source: 'clarify', provider: 'none', sources: [], answer: 'الفرق بين مين بالظبط؟ ابعتلي الحاجتين اللي عايز أقارنهم وأنا أقولك الفرق بينهم.' });
 const hHash = (() => { let h = 5381; const s = history.map(m => m.role + ':' + m.content).join('\n'); for(let i=0;i<s.length;i++){ h = ((h*33) ^ s.charCodeAt(i)) >>> 0; } return h.toString(36); })();
 const ck = norm(question) + '|' + String(voice).toLowerCase() + '|' + String(persona || '') + '|' + (storeFlag ? '1' : '0') + '|h' + (history.length ? hHash : '0') + (convId ? '|c' + String(convId).slice(0, 60) : '');
 const cacheable = !contextDependent && (!helperMode || history.length > 0 || !!convId);
 const hit = CACHE.get(ck);
 if(hit && cacheable && Date.now() - hit.at < CACHE_TTL && !NF(hit.payload.answer)) return send(res, 200, { ...hit.payload, cached: true });

 const MS = {}; const mark = (k, t0) => { MS[k] = Date.now() - t0; };
 try{
 let tok = '';
 { const t = Date.now(); try{ tok = (await step(token(), 2500)) || ''; }catch(e){ tok = ''; } mark('token', t); }
 let entries = [];
 { const t = Date.now();
  if(tok && Date.now() - STORE_CACHE.at < STORE_TTL){ entries = STORE_CACHE.entries; }
  else if(tok){ try{ entries = (await step(readStore(tok), 2500)) || []; if(entries.length) STORE_CACHE.at = Date.now(), STORE_CACHE.entries = entries; }catch(e){ entries = []; } }
  mark('store', t); }

 let best = null, bestScore = 0;
 for(const e of entries){ const s = score(question, e); if(s > bestScore){ bestScore = s; best = e; } }
 const shortQ = String(question).trim().split(/\s+/).length <= 4;
 if(best && !images.length && !contextDependent && bestScore >= (shortQ ? 0.7 : 0.45) && String(best.answer || '').trim() !== NOT_FOUND && !NF(best.answer)){
 const payload = { source:'store', score:Number(bestScore.toFixed(2)), topic:best.topic, answer:cleanAnswer(best.answer), sources:best.sources, persona:best.persona, learnedAt:best.learnedAt };
 CACHE.set(ck, { at: Date.now(), payload });
 return send(res, 200, payload);
 }

 // live web search (model-written query first), then one model pass over the results
 const smallTalk = isSmallTalk(question);
 const selfQ = !smallTalk && SELFQ.test(String(question || ''));
 let web = { provider: 'none', results: [] };
 const botDay = tok ? await step(botCountToday(tok), 700) : 0;
 const softDay = Number(process.env.BOT_SOFT_DAY || 250);
 const slowDay = botDay >= softDay;
 if(!smallTalk && !selfQ && !images.length && !slowDay){
  const tq = Date.now();
  const betterQuery = helperMode ? '' : ((await step(searchQueryFor(question), 1800)) || '');
  mark('query', tq);
  const ts = Date.now();
  web = (await step(searchWeb(question, betterQuery), helperMode ? 4000 : 4500)) || { provider: 'none', results: [] };
  mark('search', ts);
  if(tok) await step(bumpStat(tok, web.provider), 800);
 }
 const ctx = web.results.map((x,i) => `[${i+1}] ${x.title} — ${x.url}\n${x.snippet || ''}`).join('\n\n');
 const helper = helperMode;
 const skills = helper ? [] : await personaSkills(tok, persona || 'ages');
 const skillBlock = skills.length ? ('\n\nمهاراتك المعتمدة، اتبعها حرفيًا في كل رد:\n' + skills.map((sk, i) => (i + 1) + ') ' + String(sk).trim()).join('\n')) : '';
 const idLine = contextLine ? ('\n- انت شغال جوه: ' + String(contextLine).slice(0, 300) + '. لو المستخدم سأل انت مين أو عن التطبيق، عرّف نفسك من السطر ده، ومتقولش إنك مساعد عام ولا تذكر ZYNEX.'
  + '\n- أي معلومة عن التطبيق نفسه (وظايفه، أسعاره، مميزاته) خدها من السطر ده وبس. لو السؤال عن التطبيق ومش موجود في السطر، قول صريح إنك مش متأكد ومتألّفش أي ميزة أو رقم.') : '';
 const SYS_SMALLTALK = 'أنت مساعد ودود جوه تطبيق محادثة. رد على التحية أو الشكر أو الكلام العابر بشكل طبيعي وقصير جدًا (سطر أو سطرين)، واسأله تحب تساعد في إيه. ممنوع تدوّر على النت وممنوع تقول «مش لاقي معلومة» وممنوع أي كلام عن البحث.' + idLine;
 const SYS_HELPER = 'أنت مساعد ذكي ودود جوه تطبيق محادثة. رد بالعربي وبالمصري، طبيعي ومختصر (٤ سطور كتير عليه)، من غير أي إطار بحث ولا «أنا باحث» ولا ملخص تنفيذي ولا قايمة مصادر، إلا لو المستخدم طلب مصادر صريح. لو معاك نتائج بحث استخدمها في الكلام بشكل طبيعي من غير ما تسمّيها.'
  + '\n- متقولش إنك بتدوّر ولا تنسب لمصادر إلا لو اتطلب منك.';
 const SYS_RESEARCHER = 'أنت ZYNEX، باحث. عندك نتائج بحث حقيقية تحت. مهمتك ترد بإجابة نهائية من النتائج دي، بالعربي وبالمصري، في نقاط قصيرة.'
  + '\nقواعد صارمة:'
  + '\n- ممنوع تكتب أي كلام عن عملية البحث. ممنوع «جاري البحث» أو «دعني أبحث» أو «سأتحقق» أو أي وعد بالبحث. الرد النهائي بس.'
  + '\n- ممنوع أرقام مصادر زي [1] أو [2] أو أي أقواس مراجع أو علامات أدوات. لو عايز تنسب، اكتب اسم المصدر بالكلام: «حسب GitHub Releases».'
  + '\n- لو السؤال عن إصدار أو رقم أو سعر: اكتب الرقم نفسه صريح ومعاه تاريخه لو موجود.'
  + '\n- لو السؤال مقارنة: اذكر كل طرف برقمه/حالته، وبعدين سطر «الفرق» يقول إيه اللي مختلف بالظبط.'
  + '\n- لو النتائج مفيهاش المعلومة: جاوب من معرفتك العامة بشكل عادي ومفيد، وقول في سطر إن ده مش من البحث. أما لو السؤال عن رقم أو سعر أو إصدار أو خبر ومفيش في النتائج، اكتب سطر واحد: مفيش في نتائج البحث معلومة مؤكدة عن ده، ومتخمّنش.';
 const SYS_SELF = 'أنت المساعد اللي جوه التطبيق. رد على سؤال «انت مين» أو عن التطبيق من السياق اللي تحت، بجملة أو اتنين، من غير أي تدوير ولا ذكر ZYNEX.' + idLine;
 const SYS = smallTalk ? SYS_SMALLTALK : selfQ ? SYS_SELF : (helper ? SYS_HELPER + idLine : SYS_RESEARCHER + idLine);
 const userMsg = 'السؤال: ' + question + (ctx ? '\n\nنتائج البحث:\n' + ctx : '\n\n(مفيش نتائج بحث)');
 const messages = [ { role:'system', content: SYS + skillBlock }, ...history, { role:'user', content: userMsg } ];
 const tm = Date.now();
 let answer = cleanAnswer((await step(askModel(messages, helper ? 420 : 900, images), helperMode ? Math.min(9000, Math.max(5000, LEFT() - 1200)) : Math.max(6000, LEFT() - 1200))) || '');
 mark('model', tm);
 if(!answer && LEFT() > 5000) answer = cleanAnswer((await step(askModel(messages, helper ? 420 : 900, images), Math.max(4000, LEFT() - 800))) || '');
 if(isProcessOnly(answer)){
  const strict = [ { role:'system', content: SYS + skillBlock + '\n- الرد السابق كان وعد بالبحث. دلوقتي اكتب الإجابة النهائية من النتائج اللي تحت، بأرقامها، من غير أي كلام عن البحث.' }, { role:'user', content: userMsg } ];
  answer = cleanAnswer((await step(askModel(strict, 900), 4000)) || '');
 }
 if(!smallTalk && /^مفيش في نتائج البحث/.test(String(answer).trim()) && /v?\d+\.\d+/.test(ctx)){
  const extract = [ { role:'system', content: SYS + '\n- النتائج تحت فيها أرقام إصدارات. اكتب الرقم الظاهر نفسه ومعاه المصدر والتاريخ، ومتقولش إنك مش لاقي.' }, { role:'user', content: userMsg } ];
  answer = cleanAnswer((await step(askModel(extract, 900), 5000)) || answer);
 }
 if(!smallTalk && !answer) answer = 'مش لاقي إجابة واضحة عن ده دلوقتي.';
 if(!smallTalk && (isProcessOnly(answer) || /^مفيش في نتائج البحث/.test(String(answer).trim()))) answer = helper ? 'مش لاقي معلومة مؤكدة عن ده دلوقتي.' : NOT_FOUND;
 if(smallTalk && (!answer || isProcessOnly(answer))) answer = 'أهلاً بيك! تحب أساعدك في إيه؟';
 if(!answer) return send(res, 200, { source:'answer', answer:'مش لاقي إجابة واضحة عن ده دلوقتي.', sources:[] });

 let learned = null;
 if(storeFlag && tok && web.results.length && !contextDependent && !history.length && looksLikeTopic(question) && durable(question) && String(answer || '').trim() !== NOT_FOUND && !(best && bestScore >= 0.35)){
 learned = await step(writeStore(tok, { topic: question.trim(), answer: answer.trim(), persona: persona || 'max', sources: web.results.map(x => ({ title:x.title, url:x.url })) }), 1500);
 }
 if(tok) await step(bumpBot(tok), 700);
 const payload = { ms: MS, source:'web', provider: web.provider, chainTried: web.chain || [], answer, sources: web.results.map(x => ({ title:x.title, url:x.url })), learned: !!learned, storeSize: entries.length + (learned ? 1 : 0) };
 if(!NF(payload.answer) && cacheable) CACHE.set(ck, { at: Date.now(), payload });
 if(CACHE.size > CACHE_MAX) CACHE.delete(CACHE.keys().next().value);
 return send(res, 200, payload);
 }catch(e){
 return send(res, 200, { source:'fallback', answer:'مش قادر أجاوب على ده دلوقتي. اسألني حاجة تانية.', sources:[], error: String(e && e.message || e).slice(0,120) });
 }
}

