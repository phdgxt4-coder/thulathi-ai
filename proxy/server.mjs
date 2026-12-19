// ZYNEX router: keeps provider keys server-side, streams SSE, fails over.
// The browser never sees a key and never picks a provider.
import http from 'node:http';

const PORT = process.env.PORT || 10000;
const ALLOW = (process.env.ALLOW_ORIGIN || 'https://phdgxt4-coder.github.io').split(',');

const DEFS = {
  gemini: {
    label: 'Gemini', env: 'GEMINI_KEY',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  },
  groq: {
    label: 'Groq', env: 'GROQ_KEY',
    url: 'https://api.groq.com/openai/v1/chat/completions',
    model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
  },
  openrouter: {
    label: 'OpenRouter', env: 'OPENROUTER_KEY',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    model: process.env.OPENROUTER_MODEL || 'google/gemma-3-27b-it:free',
  },
  cohere: {
    label: 'Cohere', env: 'COHERE_KEY',
    url: 'https://api.cohere.ai/compatibility/v1/chat/completions',
    model: process.env.COHERE_MODEL || 'command-r7b-12-2024',
  },
};

let ORDER = (process.env.ROUTER_ORDER || 'gemini,groq,openrouter,cohere').split(',').map(s => s.trim()).filter(s => DEFS[s]);
let DISABLED = (process.env.ROUTER_DISABLED || '').split(',').map(s => s.trim()).filter(Boolean);
const ADMIN_TOKEN = process.env.ROUTER_ADMIN_TOKEN || '';

const keyOf = (id) => process.env[DEFS[id].env] || '';
const ready = (id) => !!keyOf(id) && !DISABLED.includes(id);

function cors(res) {
  const o = ALLOW[0] === '*' ? '*' : ALLOW[0];
  res.setHeader('Access-Control-Allow-Origin', o);
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Vary', 'Origin');
}

function json(res, code, obj) {
  cors(res);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

function readBody(req, limit = 2000000) {
  return new Promise((resolve, reject) => {
    let n = 0; const parts = [];
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('too large')); req.destroy(); } else parts.push(c); });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

async function attempt(id, body, signal) {
  const d = DEFS[id];
  const r = await fetch(d.url, {
    method: 'POST', signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + keyOf(id),
      ...(id === 'openrouter' ? { 'HTTP-Referer': ALLOW[0], 'X-Title': 'ZYNEX' } : {}),
    },
    body: JSON.stringify({ ...body, model: d.model, stream: true }),
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    return { ok: false, status: r.status, error: t.slice(0, 300) };
  }
  return { ok: true, stream: r.body };
}

async function handleChat(req, res) {
  let payload;
  try { payload = JSON.parse(await readBody(req)); } catch { return json(res, 400, { error: 'bad json' }); }
  const body = { messages: Array.isArray(payload.messages) ? payload.messages : [] };
  if (typeof payload.temperature === 'number') body.temperature = payload.temperature;
  if (typeof payload.max_tokens === 'number') body.max_tokens = payload.max_tokens;
  if (!body.messages.length) return json(res, 400, { error: 'no messages' });

  const order = ORDER.filter(ready);
  if (!order.length) return json(res, 503, { error: 'no provider available' });

  const tried = [];
  for (const id of order) {
    const ac = new AbortController();
    const to = setTimeout(() => ac.abort(), 25000);
    let a;
    try { a = await attempt(id, body, ac.signal); }
    catch (e) { a = { ok: false, status: 0, error: String(e && e.message || e) }; }
    clearTimeout(to);
    if (!a.ok) { tried.push({ id, status: a.status, error: a.error }); continue; }

    const reader = a.stream.getReader();
    const dec = new TextDecoder();
    let buf = '', gotText = false, wrote = false;
    const writeHead = () => {
      if (wrote) return;
      wrote = true;
      cors(res);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        'X-Zynex-Provider': id,
      });
    };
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
          writeHead();
          res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: txt || '' } }] }) + '\n\n');
        }
      }
    } catch (e) {
      if (!wrote) { tried.push({ id, status: -1, error: String(e && e.message || e) }); continue; }
    }
    if (!gotText) { tried.push({ id, status: 0, error: 'empty stream' }); continue; }
    res.write('data: [DONE]\n\n');
    res.end();
    return;
  }
  if (!res.headersSent) return json(res, 502, { error: 'all providers failed', tried });
  res.end();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'OPTIONS') { cors(res); res.writeHead(204); return res.end(); }
  if (url.pathname === '/health') {
    return json(res, 200, {
      ok: true,
      order: ORDER.map(id => ({ id, label: DEFS[id].label, model: DEFS[id].model, configured: !!keyOf(id), disabled: DISABLED.includes(id) })),
    });
  }
  if (url.pathname === '/admin/route' && req.method === 'POST') {
    if (!ADMIN_TOKEN) return json(res, 503, { error: 'admin disabled' });
    const auth = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (auth !== ADMIN_TOKEN) return json(res, 403, { error: 'forbidden' });
    let p; try { p = JSON.parse(await readBody(req, 10000)); } catch { return json(res, 400, { error: 'bad json' }); }
    if (Array.isArray(p.order)) {
      const next = p.order.map(String).filter(id => DEFS[id]);
      const rest = ORDER.filter(id => !next.includes(id));
      ORDER = [...next, ...rest];
    }
    if (Array.isArray(p.disabled)) DISABLED = p.disabled.map(String).filter(id => DEFS[id]);
    return json(res, 200, { ok: true, order: ORDER, disabled: DISABLED });
  }
  if (url.pathname === '/v1/chat/completions' && req.method === 'POST') return handleChat(req, res);
  return json(res, 404, { error: 'not found' });
});

server.listen(PORT, () => console.log('zynex router on ' + PORT));
