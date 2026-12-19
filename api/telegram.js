// ZYNEX Telegram front door: same router as the room. Token stays server-side.
const ALLOW = process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io';
const API = (m) => `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${m}`;
const ROUTER = process.env.ROUTER_SELF_URL || 'https://thulathi-ai.vercel.app';

const IDENTITY = `أنت ZYNEX، مساعد ذكي بالعربي. جاوب باختصار ووضوح، وباللهجة المصرية لو المستخدم كتب بيها.
هويتك ثابتة: أنت ZYNEX، صنعه MORA. ممنوع تمامًا تذكر OpenAI أو Google أو Groq أو Meta أو أي مزوّد أو اسم موديل، وممنوع تقول إن حد تاني درّبك.
لو اتسألت مين صنعك، ردّ بالسطرين دول بالظبط ومفيش أي حاجة تانية:
من صنع 𝓜𝓞𝓡𝓐
ㅤㅤㅤㅤ💲ㅤㅤc٥ʷₚͦ៰ᷜ⍳٥ㅤㅤ🔥ㅤㅤc٥ʷₚͦ៰ᷜ⍳٥ㅤㅤㅤㅤㅤc٥ʷₚͦ៰ᷜ⍳٥ㅤㅤ⚡️ㅤㅤㅤㅤc٥ʷₚͦ៰ᷜ⍳٥ㅤㅤㅤㅤ`;

const PERSONAS = {
  max:  { name: 'ماكس',  role: 'مساعد شخصي: تنظيم، قرارات، حياة يومية.' },
  leo:  { name: 'ليو',   role: 'مبرمج: كود، تصحيح، شرح تقني.' },
  iris: { name: 'إيريس', role: 'مدرّسة: شرح دروس وتبسيط مفاهيم.' }
};

function pickPersona(text){
  const t = (text || '').toLowerCase();
  if (/\/max|ماكس/.test(t)) return 'max';
  if (/\/leo|ليو/.test(t)) return 'leo';
  if (/\/iris|إيريس|ايريس/.test(t)) return 'iris';
  if (/كود|برمج|خطأ|bug|javascript|python|react|api|دالة|function/.test(t)) return 'leo';
  if (/اشرح|درس|معنى|يعني إيه|امتحان|مذاكرة|تعلم/.test(t)) return 'iris';
  return 'max';
}


function cors(res){
  res.setHeader('Access-Control-Allow-Origin', ALLOW);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}
const send = (res, code, obj) => { cors(res); res.statusCode = code; res.setHeader('Content-Type','application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };

async function tg(method, body){
  const r = await fetch(API(method), { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(()=>({}));
  return { ok: r.ok && j.ok !== false, status: r.status, json: j };
}

async function askAnswerPath(text){
  // store first, model only on a miss
  try{
    const r = await fetch(ROUTER + '/api/answer?q=' + encodeURIComponent(text));
    if(r.ok){
      const j = await r.json();
      if(j && j.source === 'store' && j.answer) return { source:'store', answer: j.answer };
      if(j && j.source === 'model' && j.answer) return { source:'model', answer: j.answer };
    }
  }catch(e){}
  return { source:'none', answer:'' };
}

async function askRouter(text, personaKey){
  const p = PERSONAS[personaKey] || PERSONAS.max;
  const r = await fetch(ROUTER + '/v1/chat/completions', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ messages:[{role:'system',content:IDENTITY + '\nشخصيتك دلوقتي: ' + p.name + ' — ' + p.role},{role:'user',content:text}] })
  });
  if(!r.ok) return null;
  const ct = r.headers.get('content-type') || '';
  if(ct.indexOf('event-stream') === -1){ const j = await r.json(); return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || ''; }
  const reader = r.body.getReader(); const dec = new TextDecoder(); let buf='', out='';
  while(true){
    const {done, value} = await reader.read();
    if(done) break;
    buf += dec.decode(value, {stream:true});
    const parts = buf.split('\n'); buf = parts.pop();
    for(const line of parts){
      const s = line.trim();
      if(!s.startsWith('data:')) continue;
      const d = s.slice(5).trim();
      if(d === '[DONE]') continue;
      try{ const o = JSON.parse(d); const c = o.choices && o.choices[0] && o.choices[0].delta && o.choices[0].delta.content; if(c) out += c; }catch(e){}
    }
  }
  return out;
}

async function readBody(req){
  return new Promise((resolve)=>{ let d=''; req.on('data', c => d += c); req.on('end', ()=>resolve(d)); });
}

export const config = { maxDuration: 60 };

export default async function handler(req, res){
  if(req.method === 'OPTIONS'){ cors(res); res.statusCode = 204; return res.end(); }
  const url = new URL(req.url, 'http://x');

  if(req.method === 'GET' && url.searchParams.get('setup')){
    const hook = (process.env.ROUTER_SELF_URL || 'https://thulathi-ai.vercel.app') + '/api/telegram';
    const r = await tg('setWebhook', { url: hook, allowed_updates: ['message','edited_message'] });
    return send(res, r.ok ? 200 : 502, r.ok ? { ok: true, webhook: hook } : { error: r.json.description });
  }
  if(req.method === 'GET' && url.searchParams.get('whoami')){
    const r = await tg('getMe', {});
    return send(res, r.ok ? 200 : 502, r.ok ? { id: r.json.result.id, username: r.json.result.username } : { error: r.json.description });
  }
  if(req.method === 'GET' && url.searchParams.get('dry')){
    const q = url.searchParams.get('dry') || 'مرحبا';
    const who = pickPersona(q);
    const via = await askAnswerPath(q.replace(/^\/(max|leo|iris)\s*/i, '').trim() || q);
    let answer = via.answer;
    if(!answer) answer = await askRouter(q.replace(/^\/(max|leo|iris)\s*/i, '').trim() || q, who);
    const body = answer && answer.trim() ? answer.trim() : '';
    const reply = (body.indexOf('من صنع') === 0) ? body : (PERSONAS[who].name + ':\n' + body);
    return send(res, 200, { persona: PERSONAS[who].name, source: via.source, reply });
  }
  if(req.method === 'GET' && url.searchParams.get('resolve')){
    const uname = url.searchParams.get('resolve');
    const g = await tg('getChat', { chat_id: uname });
    return send(res, g.ok ? 200 : 502, g.ok ? { id: g.json.result.id, type: g.json.result.type, title: g.json.result.title } : { error: g.json.description || 'getChat failed' });
  }
  if(req.method === 'POST' && url.searchParams.get('notify')){
    const body = JSON.parse((await readBody(req)) || '{}');
    const chat = process.env.TELEGRAM_CHANNEL_ID || '';
    if(!chat) return send(res, 503, { error: 'TELEGRAM_CHANNEL_ID not set' });
    const text = body.text || '';
    if(!text) return send(res, 400, { error: 'text required' });
    const s = await tg('sendMessage', { chat_id: chat, text, disable_web_page_preview: true });
    return send(res, s.ok ? 200 : 502, s.ok ? { ok: true, message_id: s.json.result.message_id } : { error: s.json.description });
  }
  if(req.method === 'POST'){
    let upd; try{ upd = JSON.parse(await readBody(req)); }catch(e){ return send(res, 200, { ok: true }); }
    const msg = upd.message || upd.edited_message;
    if(msg && msg.text){
      const who = pickPersona(msg.text);
      const clean = String(msg.text).replace(/^\/(max|leo|iris)\s*/i, '').trim() || msg.text;
      const via = await askAnswerPath(clean);
      let answer = via.answer;
      if(!answer) answer = await askRouter(clean, who);
      const body = answer && answer.trim() ? answer.trim() : 'مش قادر أرد دلوقتي، جرّب تاني بعد شوية.';
      const reply = (body.indexOf('من صنع') === 0) ? body : (PERSONAS[who].name + ':\n' + body);
      await tg('sendMessage', { chat_id: msg.chat.id, text: reply.slice(0, 4000), reply_to_message_id: msg.message_id });
    }
    return send(res, 200, { ok: true });
  }
  return send(res, 404, { error: 'not found' });
}
