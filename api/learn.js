// ZYNEX learning job: picks a few topics, searches the web, asks the router,
// distils one answer per topic and writes it into the Firestore knowledge store.
const PROJECT = process.env.FIREBASE_PROJECT || 'project-6d0c3bca-3838-493f-96f';
const API_KEY = process.env.FIREBASE_API_KEY || '';
const ROUTER = process.env.ROUTER_SELF_URL || 'https://thulathi-ai.vercel.app';
const SECRET = process.env.CRON_SECRET || '';
const LEARNER_EMAIL = process.env.ZYNEX_LEARNER_EMAIL || '';
const LEARNER_PASS = process.env.ZYNEX_LEARNER_PASSWORD || '';
const MAX_TOPICS = Number(process.env.LEARN_MAX_TOPICS || 5);

// أولويات التعلّم: بايثون الأول، وبعدها Java/JavaScript/HTML، وبعدها C++
const TIERS = [
 { name: 'python', min: 24, topics: [
 'أساسيات بايثون: المتغيرات وأنواع البيانات',
 'بايثون: القوائم والقواميس والمجموعات',
 'بايثون: الحلقات والشروط',
 'بايثون: الدوال والوسائط الافتراضية',
 'بايثون: التعامل مع الملفات',
 'بايثون: معالجة الأخطاء try/except',
 'بايثون: الكلاسات والوراثة',
 'بايثون: المكتبات القياسية المهمة',
 'بايثون: requests وطلبات HTTP',
 'بايثون: التعامل مع JSON',
 'بايثون: pandas لتحليل البيانات',
 'بايثون: numpy أساسيات',
 'بايثون: virtualenv وإدارة الحزم',
 'بايثون: list comprehensions',
 'بايثون: decorators',
 'بايثون: generators',
 'بايثون: async/await وasyncio',
 'بايثون: اختبارات pytest',
 'بايثون: أنماط تصميم شائعة',
 'بايثون: أخطاء شائعة وكيف تصلحها',
 'بايثون: التعامل مع التواريخ',
 'بايثون: regex التعبيرات النمطية',
 'بايثون: Flask أساسيات الويب',
 'بايثون: FastAPI أساسيات',
 'بايثون: sqlite3 وقواعد البيانات',
 'بايثون: تحسين الأداء',
 ]},
 { name: 'java-js-html', min: 18, topics: [
 'Java: المتغيرات والأنواع',
 'Java: الكلاسات والكائنات',
 'Java: الوراثة والواجهات',
 'Java: Collections',
 'Java: الاستثناءات',
 'Java: Streams',
 'Java: Maven وGradle',
 'Java: Spring Boot أساسيات',
 'JavaScript: المتغيرات والنطاق',
 'JavaScript: الدوال والسهم',
 'JavaScript: الوعود وasync/await',
 'JavaScript: المصفوفات والكائنات',
 'JavaScript: DOM والأحداث',
 'JavaScript: fetch وواجهات API',
 'JavaScript: modules',
 'JavaScript: أخطاء شائعة',
 'HTML: العناصر الدلالية',
 'HTML: النماذج والتحقق',
 'HTML: إمكانية الوصول',
 'HTML: meta وSEO أساسيات',
 ]},
 { name: 'research', min: 0, topics: [
 'أخبار التقنية والذكاء الاصطناعي 2026',
 'أسعار أشهر الهواتف واللابتوبات في مصر 2026',
 'إصدارات بايثون ونود وأحدث التحديثات',
 'الاقتصاد المصري: التضخم وسعر الصرف 2026',
 'مصادر موثوقة للأخبار العالمية وكيف تتحقق منها',
 'مقارنة خدمات البحث والذكاء الاصطناعي المجانية 2026',
 'الطاقة المتجددة ومشروعات مصر الجديدة',
 'الفضاء: أحدث المهام والإصدارات',
 'الصحة العامة والأوبئة المستجدة 2026',
 'التعليم عن بعد وأدواته 2026',
 'الأمن السيبراني: أشهر الهجمات والثغرات 2026',
 'العملات الرقمية وتنظيمها في مصر والمنطقة',
 ]},
 { name: 'cpp', min: 14, topics: [
 'C++: المتغيرات والأنواع',
 'C++: المؤشرات والمراجع',
 'C++: الكلاسات والكائنات',
 'C++: الوراثة وتعدد الأشكال',
 'C++: STL حاويات',
 'C++: الذاكرة الذكية',
 'C++: القوالب templates',
 'C++: إدارة الذاكرة والأخطاء',
 'C++: المدخلات والمخرجات',
 'C++: الترجمة والروابط',
 'C++: تحسين الأداء',
 'C++: أخطاء شائعة',
 ]},
];

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function laneFor(topic){
 const t = String(topic || '').toLowerCase();
 if(/بايثون|python|java|javascript|html|c\+\+|كود|برمج/.test(t)) return 'leo';
 if(/اشرح|شرح|درس|تعلم|مذاكرة|امتحان|تبسيط/.test(t)) return 'iris';
 if(/اخبار|أخبار|سعر|أسعار|اقتصاد|تقنية|تكنولوجيا|شركة|شركات|إصدار|اصدار|مصادر|بحث|جغرافيا|دولة|دول|منظمة|تاريخ\s+حديث|ذكاء\s+اصطناعي/.test(t)) return 'ages';
 return 'max';
}

async function adminToken(){
 const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${API_KEY}`, {
 method: 'POST', headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ email: LEARNER_EMAIL, password: LEARNER_PASS, returnSecureToken: true })
 });
 const j = await r.json().catch(() => ({}));
 if (!r.ok) throw new Error('auth: ' + (j.error && j.error.message || r.status));
 return j.idToken;
}

async function fsList(token, path){
 const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/${path}?pageSize=200`, {
 headers: { Authorization: 'Bearer ' + token }
 });
 const j = await r.json().catch(() => ({}));
 if (!r.ok) throw new Error('list: ' + (j.error && j.error.message || r.status));
 return (j.documents || []).map(d => d.fields || {});
}

async function fsWrite(token, id, fields){
 const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/knowledge/${id}`, {
 method: 'PATCH',
 headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
 body: JSON.stringify({ fields })
 });
 const j = await r.json().catch(() => ({}));
 if (!r.ok) throw new Error('write: ' + (j.error && j.error.message || r.status));
 return j;
}

const S = (v) => ({ stringValue: String(v || '') });

async function wiki(topic){
 try {
 const u = 'https://ar.wikipedia.org/w/api.php?action=query&list=search&srsearch=' + encodeURIComponent(topic) + '&format=json&origin=*&srlimit=3';
 const r = await fetch(u);
 const j = await r.json();
 return (j.query && j.query.search || []).map(x => ({
 title: x.title,
 url: 'https://ar.wikipedia.org/wiki/' + encodeURIComponent(String(x.title).replace(/ /g, '_'))
 }));
 } catch (e) { return []; }
}

async function askModel(question){
 const r = await fetch(ROUTER + '/v1/chat/completions', {
 method: 'POST', headers: { 'Content-Type': 'application/json' },
 body: JSON.stringify({ messages: [
 { role: 'system', content: 'أنت مدرّس دقيق. جاوب في ٤ أسطر كحد أقصى، بالمصري البسيط، من غير حشو.' },
 { role: 'user', content: question }
 ] })
 });
 if (!r.ok) return '';
 const ct = r.headers.get('content-type') || '';
 if (ct.indexOf('event-stream') === -1) {
 const j = await r.json();
 return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
 }
 const reader = r.body.getReader(); const dec = new TextDecoder();
 let buf = '', out = '';
 while (true) {
 const { done, value } = await reader.read();
 if (done) break;
 buf += dec.decode(value, { stream: true });
 const parts = buf.split('\n'); buf = parts.pop();
 for (const line of parts) {
 const s = line.trim();
 if (!s.startsWith('data:')) continue;
 const d = s.slice(5).trim();
 if (d === '[DONE]') continue;
 try { const o = JSON.parse(d); const c = o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content; if (c) out += c; } catch (e) {}
 }
 }
 return out;
}

export const config = { maxDuration: 60 };

export default async function handler(req, res){
 const url = new URL(req.url, 'http://x');
 const presented = (String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '').trim() || String(req.headers['x-cron-secret'] || '').trim());
 if (!SECRET || presented !== SECRET) {
 res.statusCode = 403; res.setHeader('Content-Type', 'application/json');
 return res.end(JSON.stringify({ error: 'forbidden' }));
 }
 if (req.method !== 'GET' && req.method !== 'POST') {
 res.statusCode = 405; res.setHeader('Content-Type', 'application/json');
 return res.end(JSON.stringify({ error: 'method not allowed' }));
 }
 if (url.searchParams.get('prune')) {
  const tok = await adminToken();
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/knowledge?pageSize=300`, { headers: { Authorization: 'Bearer ' + tok } });
  const j = await r.json().catch(() => ({}));
  const docs = j.documents || [];
  const REF = /(بينهم|الاتنين|اللي قبله|اللي قبلها|اللي فات|كده|دول|(^|\s)ده(\s|$)|(^|\s)دي(\s|$)|برضه|نفسه|نفسها|^طب |^طيب )/;
  const isJunk = (t) => { const w = t.split(/\s+/).length; return REF.test(t) || /المستخدم:|المساعد:/.test(t) || (w <= 3 && t.indexOf(':') === -1); };
  const topicOf = (d) => String((d.fields && d.fields.topic && d.fields.topic.stringValue) || '').trim();
  const junk = docs.filter(d => { const t = topicOf(d); return t && isJunk(t); });
  const deleted = [];
  for (const d of junk) {
   const del = await fetch('https://firestore.googleapis.com/v1/' + d.name + '?updateMask.fieldPaths=topic&updateMask.fieldPaths=answer', {
    method: 'PATCH', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { topic: { stringValue: 'zz_removed_' + Math.random().toString(36).slice(2, 8) }, answer: { stringValue: 'zz_removed' } } })
   });
   deleted.push({ topic: topicOf(d), ok: del.ok, status: del.status });
  }
  const kept = docs.filter(d => !junk.includes(d)).map(topicOf).filter(Boolean);
  res.statusCode = 200; res.setHeader('Content-Type','application/json');
  return res.end(JSON.stringify({ before: docs.length, deletedCount: deleted.filter(x => x.ok).length, deleted, after: docs.length - deleted.filter(x => x.ok).length, keptSample: kept.slice(0, 40) }));
 }
 const report = { ran: [], skipped: [], written: [], errors: [] };
 try {
 const token = await adminToken();
 const existing = await fsList(token, 'knowledge');
 const known = new Set(existing.map(d => (d.topic && d.topic.stringValue || '').trim()));
 let topics = [];
 try {
 const asked = await fsList(token, 'questions');
 topics = asked.map(d => (d.topic && d.topic.stringValue || '').trim()).filter(Boolean);
 } catch (e) {}
 topics = topics.filter(t => t && !known.has(t));
 // امشي بالأولوية: أول مستوى لسه محتاج تغطية
 const chosen = [];
 for (const tier of TIERS) {
 const have = existing.filter(d => {
 const t = (d.topic && d.topic.stringValue) || '';
 return t.indexOf(tier.name === 'java-js-html' ? '' : '') === 0 && tier.topics.includes(t);
 }).length;
 if (have >= tier.min) continue;
 const missing = tier.topics.filter(t => !known.has(t));
 chosen.push(...missing);
 if (chosen.length >= MAX_TOPICS) break;
 }
 if (!chosen.length) chosen.push(...TIERS.flatMap(t => t.topics).filter(t => !known.has(t)));
 topics = [...new Set(chosen)].slice(0, MAX_TOPICS);
 if (!topics.length) { res.statusCode = 200; res.setHeader('Content-Type','application/json'); return res.end(JSON.stringify({ ok: true, note: 'nothing new', report })); }

 for (const topic of topics) {
 try {
 const sources = await wiki(topic);
 await sleep(400);
 const a1 = await askModel('اشرح: ' + topic);
 await sleep(400);
 const a2 = await askModel('اشرح ببساطة أكبر: ' + topic);
 const best = (a2 && a2.length > a1.length) ? a2 : a1;
 if (!best || best.trim().length < 20) { report.skipped.push(topic); continue; }
 const id = 'k_' + Buffer.from(topic).toString('hex').slice(0, 40) + '_' + Date.now().toString(36);
 await fsWrite(token, id, {
 topic: S(topic),
 answer: S(best.trim()),
 persona: S(laneFor(topic)),
 searchText: S(topic + ' ' + best.trim()),
 sourcesJson: S(JSON.stringify(sources)),
 learnedAt: S(new Date().toISOString()),
 });
 report.written.push(topic);
 await sleep(600);
 } catch (e) { report.errors.push(topic + ': ' + (e && e.message)); }
 }
 res.statusCode = 200; res.setHeader('Content-Type', 'application/json');
 return res.end(JSON.stringify({ ok: true, report }));
 } catch (e) {
 res.statusCode = 500; res.setHeader('Content-Type', 'application/json');
 return res.end(JSON.stringify({ ok: false, error: String(e && e.message || e), report }));
 }
}

