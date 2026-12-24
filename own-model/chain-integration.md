# Wiring ZYNEX's own model into the chain

The model is a **last-resort fallback**. Anything factual must reach the big providers
first; this model answers only when every one of them has failed, and it is allowed to
say it does not know.

## Where it plugs in

`api/chat.js` builds the order from `MODELS` and `planFor()`. `planFor()` groups by tier
and keeps array order inside a tier, so a provider appended at the end of `MODELS` is
reached only after everything else failed. No ordering logic has to change.

## The patch

Add one provider definition:

```js
 // ZYNEX's own fine-tune. Either our LoRA adapter on Cloudflare's LoRA-capable base
 // (ZYNEX_LORA_ID) or a self-hosted OpenAI-compatible endpoint (ZYNEX_LOCAL_URL).
 zynex: { url: '', model: '@cf/mistral/mistral-7b-instruct-v0.2-lora',
  models: ['@cf/mistral/mistral-7b-instruct-v0.2-lora'], env: 'ZYNEX_LORA_ID' },
```

`urlOf()`:

```js
const urlOf = (id) => {
 if (id === 'zynex') return process.env.ZYNEX_LOCAL_URL
  || (cfAccount() ? 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(cfAccount()) + '/ai/v1/chat/completions' : '');
 return id === 'cloudflare' ? 'https://api.cloudflare.com/client/v4/accounts/' + encodeURIComponent(cfAccount()) + '/ai/v1/chat/completions' : (DEFS[id] && DEFS[id].url) || '';
};
```

`keyOf()`:

```js
 if (id === 'zynex') return process.env.ZYNEX_LOCAL_KEY || ((cfToken() && cfAccount() && process.env.ZYNEX_LORA_ID) ? cfToken() : '');
```

and the adapter id rides in the request body (`attemptModel`):

```js
 body: JSON.stringify({ ...body, model, stream: true,
  ...(providerId === 'zynex' && process.env.ZYNEX_LORA_ID ? { lora: process.env.ZYNEX_LORA_ID } : {}) }),
```

Finally, append to `MODELS` so it sorts last:

```js
 { id: '@cf/mistral/mistral-7b-instruct-v0.2-lora', provider: 'zynex', tier: 'bulk' },
```

## The live fine-tune (24 Dec 2026)

| What | Value |
| --- | --- |
| Workers AI model | `@cf/mistral/mistral-7b-instruct-v0.2-lora` |
| Fine-tune name | `zynex-mistral-v1` |
| Fine-tune id | `b029b350-bf6a-48c0-990e-10df3c53e4c1` |
| Adapter | rank 8, 84 MB, `model_type: mistral` |

Request shape (native Workers AI run endpoint, not the OpenAI-compatible one, because the
adapter rides in `lora`):

```
POST https://api.cloudflare.com/client/v4/accounts/<ACCOUNT>/ai/run/@cf/mistral/mistral-7b-instruct-v0.2-lora
{ "messages": [...], "lora": "zynex-mistral-v1", "temperature": 0, "max_tokens": 200 }
```

**`temperature: 0` is not optional.** Measured on the live endpoint:

| Sampling | Question | Answer |
| --- | --- | --- |
| default | newest Python version | invented "3.11" |
| 0.3 | newest Python version | invented "3.9.2" |
| 0 | newest Python version | "اختبار بـ python --version وأنا أقولك الإصدار" (honest) |

At any sampling temperature above zero it starts guessing version numbers again. The router
must send `temperature: 0` to this provider.

## Environment

| Var | Meaning |
| --- | --- |
| `ZYNEX_LORA_ID` | Cloudflare fine-tune name or id; enables the Cloudflare path |
| `ZYNEX_LOCAL_URL` | optional OpenAI-compatible URL of a self-hosted GGUF; wins when set |
| `ZYNEX_LOCAL_KEY` | optional bearer for that URL |

Nothing turns on until one of them is set, so the patch is inert on its own.

## Prompt rules for this provider

The system prompts in `own-model/data/system_prompts.py` already carry them, and they are
what the adapter was trained on: answer in Egyptian Arabic, short; no talk about
searching; no `[1]`-style citation markers; say plainly when unsure. The router must not
send a question that needs a live figure to this provider as its only attempt.
