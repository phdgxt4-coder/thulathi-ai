// ZYNEX router on Vercel: keys stay server-side, SSE streaming, provider failover.
const DEFS = {
  gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', model: 'gemini-2.5-flash', env: 'GEMINI_KEY' },
  groq: { url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile', env: 'GROQ_KEY' },
  openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'google/gemma-3-27b-it:free', env: 'OPENROUTER_KEY' },
  cohere: { url: 'https://api.cohere.ai/compatibility/v1/chat/completions', model: 'command-r7b-12-2024', env: 'COHERE_KEY' },
};
const ALLOW = process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io';

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', ALLOW);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Vary', 'Origin');
}
const send = (res, code, obj) => { cors(res); res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(obj)); };
const order = () => (process.env.ROUTER_ORDER || 'gemini,groq,openrouter,cohere').split(',').map(s => s.trim()).filter(id => DEFS[id]);
const disabled = () => (process.env.ROUTER_DISABLED || '').split(',').map(s => s.trim()).filter(Boolean);
const keyOf = (id) => process.env[DEFS[id].env] || '';
const ready = (id) => !!keyOf(id) && !disabled().includes(id);

function readBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const parts = [];
    req.on('data', c => { n += c.length; if (n > 2e6) { reject(new Error('too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

async function attempt(id, body) {
  const d = DEFS[id];
  const ac = new AbortController();
  const to = setTimeout(() => ac.abort(), 25000);
  try {
    const r = await fetch(d.url, {
      method: 'POST', signal: ac.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + keyOf(id),
        ...(id === 'openrouter' ? { 'HTTP-Referer': ALLOW, 'X-Title': 'ZYNEX' } : {}),
      },
      body: JSON.stringify({ ...body, model: d.model, stream: true }),
    });
    clearTimeout(to);
    if (!r.ok) { const t = await r.text().catch(() => ''); return { ok: false, status: r.status, error: t.slice(0, 300) }; }
    return { ok: true, stream: r.body };
  } catch (e) { clearTimeout(to); return { ok: false, status: 0, error: String(e && e.message || e) }; }
}

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') { cors(res); res.statusCode = 204; return res.end(); }
  const path = (req.url || '/').split('?')[0];
  if (path === '/health' || path === '/api/health') {
    return send(res, 200, { ok: true, order: order().map(id => ({ id, model: DEFS[id].model, configured: !!keyOf(id), disabled: disabled().includes(id) })) });
  }
  if (path === '/admin/route' || path === '/api/admin/route') {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!process.env.ROUTER_ADMIN_TOKEN) return send(res, 503, { error: 'admin disabled' });
    if (token !== process.env.ROUTER_ADMIN_TOKEN) return send(res, 403, { error: 'forbidden' });
    let p; try { p = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'bad json' }); }
    return send(res, 200, { ok: true, note: 'set ROUTER_ORDER / ROUTER_DISABLED in Vercel env', got: p });
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'method not allowed' });
  let p; try { p = JSON.parse(await readBody(req)); } catch { return send(res, 400, { error: 'bad json' }); }
  const body = { messages: Array.isArray(p.messages) ? p.messages : [] };
  if (typeof p.temperature === 'number') body.temperature = p.temperature;
  if (typeof p.max_tokens === 'number') body.max_tokens = p.max_tokens;
  if (!body.messages.length) return send(res, 400, { error: 'no messages' });

  const list = order().filter(ready);
  if (!list.length) return send(res, 503, { error: 'no provider available' });
  const tried = [];
  for (const id of list) {
    const a = await attempt(id, body);
    if (!a.ok) { tried.push({ id, status: a.status, error: a.error }); continue; }
    cors(res);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Zynex-Provider', id);
    res.setHeader('X-Accel-Buffering', 'no');
    const reader = a.stream.getReader();
    const dec = new TextDecoder();
    let buf = '', gotText = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split('\n');
        buf = lines.pop() || '';
        for (const line of lines) {
          const s = line.trim();
          if (!s.startsWith('data:')) continue;
          const data = s.slice(5).trim();
          if (data === '[DONE]') continue;
          let obj; try { obj = JSON.parse(data); } catch { continue; }
          const delta = obj.choices && obj.choices[0] && obj.choices[0].delta;
          const txt = delta && (delta.content || delta.reasoning_content);
          if (txt) gotText = true;
          res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: txt || '' } }] }) + '\n\n');
        }
      }
    } catch (e) { if (!gotText) { tried.push({ id, status: -1, error: String(e) }); continue; } }
    if (!gotText) { tried.push({ id, status: 0, error: 'empty stream' }); continue; }
    res.write('data: [DONE]\n\n');
    return res.end();
  }
  return send(res, 502, { error: 'all providers failed', tried });
}
