# ZYNEX backend — how it works today

Last updated: 2026-12-25. Everything here is live on https://thulathi-ai.vercel.app.

## Endpoints

| Endpoint | What it does |
| --- | --- |
| `POST /v1/chat/completions` | OpenAI-shaped chat, SSE stream. Accepts `images: [data URL]` (max 4, body < 4.4 MB). Response headers say who answered: `X-Zynex-Provider`, `X-Zynex-Model`, `X-Zynex-Tier`, `X-Zynex-Pass`, `X-Zynex-Fallback`, `X-Zynex-Diag`. |
| `GET /v1/route?q=` | The plan that *would* run for a question, without calling any provider. |
| `GET /health` | Per provider: configured, disabled, and for Cloudflare the neurons spent today. |
| `POST /api/answer` | Search-backed answer. Fields: `question`, `store`, `history`, `images`. |
| `POST /api/github` | GitHub tools for the caller's own connection. |
| `/api/github-oauth` | `GET ?idToken=` start · callback · `POST` status/disconnect. |
| `POST /api/apk` | APK build jobs (upload, inspect, build, download). |

## Provider chain

1. Gemini (3.5 flash lite / flash)
2. Groq (`openai/gpt-oss-120b`, `gpt-oss-20b`)
3. Cloudflare Workers AI (llama-4-scout, then llama-3.3-70b). Also the **vision fallback**: an image goes to Gemini first, then to Cloudflare's llama-4-scout, which reads it correctly (proved: with Gemini forced down, the image was described in 2.8 s with `X-Zynex-Fallback: 1`).
4. OpenRouter (configured but disabled — the free tier rate-limits behind a paid provider)
5. **ZYNEX's own model** — `@cf/mistral/mistral-7b-instruct-v0.2-lora` with `lora: zynex-mistral-v1`

Duplicate model ids are dropped from a plan. The own model is filtered out of the normal tiers and appended at the very end of every plan, so it only answers when everything above it failed. It runs on Cloudflare's native `/ai/run` endpoint, not the OpenAI-compatible one, with `temperature: 0` hard-coded — above zero it invents numbers and version strings.

Cloudflare has a 9000-neuron daily budget. The provider drops out of the plan by itself when it is spent.

No provider or model name is ever shown to a user. Server logs carry `[zynex] answer provider=… model=… pass=… fallback=1 diag=…` for operators only.

## Secrets

* Provider keys live in Vercel env only. Nothing is read from the client.
* A member's GitHub OAuth token is **sealed** with AES-256-GCM before it touches Firestore: fresh 12-byte IV per write, tag stored with the ciphertext, format `enc1.<iv>.<tag>.<data>`. The key is `ZYNEX_TOKEN_KEY`, 32 random bytes, Production Secret only.
* There is no plaintext fallback: `putToken` refuses to save when the key is missing, and `openToken` rejects any stored value that is not `enc1.*`, so an old raw token is treated as no token at all.
* The token is decrypted per request inside the server function and never returned in a response.

## GitHub permissions

* Each member connects their own account. `api/github.js` acts as the caller: writes are limited to repos their own GitHub login owns.
* The owner account (`phdgxt4@gmail.com`, `ZYNEX_TOOL_EMAILS`) keeps the wider allowlist (`thulathi-ai`, `zynex-apk`).
* No shared token across members.

## Memory

* The app keeps the last **120 messages** of a conversation in view.
* `/api/answer` keeps the last **120 messages**, capped at **24,000 characters** in total.
* The stored chat keeps up to **100,000 messages**.

## What a user sees when everything fails

One line, in Egyptian Arabic: «مش قادر أجاوب على ده دلوقتي. اسألني حاجة تانية.»

There is no quota message, no "try again later", no provider name, no error code.

## Known gaps

* **Video** is read as four frames grabbed in the browser and sent as four images. No video file is decoded server-side.
* **APK builds** need the owner's GitHub connection: job files live in the build repo, so the upload stage needs the sealed token too. Until he connects, `/api/apk` answers «أداة البناء مش متظبطة على السيرفر دلوقتي.»
