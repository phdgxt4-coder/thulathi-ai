# ZYNEX's own model

A small open model fine-tuned on ZYNEX's own instructions and knowledge topics, kept
free end to end: free GPU for training, free hosting, and used **only as the last
fallback** in the provider chain.

This document is the recipe. Anyone can repeat it, and anyone can retrain it later with
new data without guessing how the first version was made.

## Honest status

| Piece | State |
| --- | --- |
| Dataset | 217 Arabic pairs built from ZYNEX's own prompts, persona roles and knowledge topics |
| Tune #1 | Qwen2.5-1.5B-Instruct, LoRA r16, 230 s on a free Colab T4, eval loss 1.62 |
| Tune #1 behaviour | Voice transfers well; it still invented a version number, so the discipline set was added |
| Tune #2 | Mistral-7B-Instruct-v0.2 QLoRA r8 — the base Cloudflare serves for custom adapters |
| Self-hosted serving | **No free option exists.** Exported, not served (see Hosting) |
| Live serving | Cloudflare Workers AI LoRA (free open beta), as the last fallback only |

## 1. Why these models

* **Qwen2.5-1.5B-Instruct** (Apache-2.0) — the smallest size that still handles Arabic
  well, and the only size that could plausibly run on a free CPU host. This is the
  export/self-host target.
* **Mistral-7B-Instruct-v0.2** — Cloudflare's LoRA-capable base
  (`@cf/mistral/mistral-7b-instruct-v0.2-lora`). Their limits: adapter under 300 MB,
  rank 8 or less, `model_type` must be `mistral`/`gemma`/`llama` in `adapter_config.json`.
  Heavier than the 1.5B, so it is a fallback, never the daily driver.

Both are fine-tuned from the same dataset, so the behaviour is one thing with two homes.

## 2. Dataset

`data/` holds the whole thing and `data/build_dataset.py` rebuilds the JSONL.

Sources, all of them ZYNEX's own:

* `data/system_prompts.py` — the four persona instructions, taken from the live prompts
  in `api/answer.js` (`SYS_RESEARCHER`, `SYS_HELPER`, `SYS_SMALLTALK`, `SYS_SELF`) and the
  persona roles in `api/learn.js`. Retraining reads the same text the app uses, so the
  model and the app cannot drift apart.
* `data/examples_assistant.py`, `examples_coding.py`, `examples_teach_research.py` —
  Arabic pairs written in ZYNEX's voice for Max (assistant), Leo (code), Iris (teaching)
  and Ages (research), including answers built on the 70 knowledge-store topics the
  learning job works through (`api/learn.js` → `TIERS`).
* `data/examples_discipline.py` — what the model does when it does not know: version
  numbers, prices, exchange rates, news, other people's contact details, medical, legal
  and money questions. Every pair says plainly that it is not sure and points at the
  real source. This file exists because tune #1 invented `3.10.8` for "newest Python".

Format is chat JSONL, one record per line:

```json
{"messages":[{"role":"system","content":"..."},{"role":"user","content":"..."},{"role":"assistant","content":"..."}],"persona":"leo"}
```

Rules that keep it honest:

* No third-party conversation, no private messages, nothing that identifies a user.
* The probes in `FACTUAL_EVAL` are **never** in the training file — `build_dataset.py`
  drops them — so the score measures behaviour on unseen questions.

Current split: 208 train / 9 eval, ~9.7k assistant tokens.

### Growing it

Add pairs to the example modules and re-run `python data/build_dataset.py`. When the app
starts logging real conversations, export only the **assistant** side plus the user's own
question, strip names, phones, addresses and account numbers, and append them as new
modules. Keep `FACTUAL_EVAL` untouched.

## 3. Training (free)

Free GPU comes from Google Colab through the Colab CLI (`google-colab-cli`, needs Python
3.12+; install with `uv tool install google-colab-cli`). The owner's own Google account
signs in once; there is no card and no subscription anywhere in this path.

```bash
colab new -s zyn --gpu T4                     # free T4, 16 GB
colab upload -s zyn data/train.jsonl /content/train.jsonl
colab upload -s zyn data/eval.jsonl  /content/eval.jsonl
colab install -s zyn peft bitsandbytes accelerate

# 1.5B, fp16 LoRA
colab exec -s zyn -f train_lora.py --timeout 100

# 7B for Cloudflare, 4-bit QLoRA (rank 8 is their limit)
colab exec -s zyn -f train_mistral_qlora.py --timeout 100
colab download -s zyn /content/mistral-zynex-lora/adapter_model.safetensors .
colab stop -s zyn
```

Hyperparameters, tune #1 (recorded in `DONE.json`): LoRA r16, alpha 32, dropout 0.05, all
seven projection modules, lr 2e-4 with OneCycle, batch 2 × accum 4, 3 epochs, max_len
1024, fp16. 69 steps, 230 s, eval loss 1.6242, GPU Tesla T4.

Notes that cost time the first run:

* A bash call cannot leave processes running, so training is launched *inside* the VM as a
  detached process and polled with `colab exec`. Session loss kills it — download the
  adapter as soon as `DONE*.json` appears.
* `colab exec` aborts on 30 s of silence; pass `--timeout`.
* A fresh Colab VM needed `pip install --upgrade torchvision --index-url
  https://download.pytorch.org/whl/cu130` and `pip install --upgrade protobuf` before a 7B
  would load (torchvision/protobuf version clashes).

## 4. Export

* Adapter + base model is a runnable artifact on its own (see the HF repo).
* GGUF for a CPU host: `llama.cpp` → `convert_hf_to_gguf.py <merged> --outtype f16` then
  `llama-quantize <f16.gguf> <q4.gguf> Q4_K_M`. **Known issue:** on the Colab image the
  converter fails with `AttributeError: 'list' object has no attribute 'keys'` in
  `tokenization_utils_base` under both transformers 4.49 and the preinstalled newer one.
  Fix is to pin a transformers version the converter supports in a clean venv; it is a
  packaging problem, not a model problem.

## 5. Hosting — what is actually free

Checked 2026-12-24:

| Option | Verdict |
| --- | --- |
| Hugging Face Spaces (Gradio/Docker, cpu-basic) | **Not free.** The API refuses without PRO ($9/month). Static Spaces only. |
| Render free web service | 512 MB RAM, 0.1 CPU — cannot serve a 1.5B model |
| Koyeb | No free tier |
| Oracle / Google always-free VMs | Free, but both want a card |
| **Cloudflare Workers AI LoRA adapters** | **Free during the open beta.** Adapter < 300 MB, rank ≤ 8, base must be their LoRA-capable model |

So the self-hosted model is an export, not a live service, and the only free live home for
our own fine-tune is a Cloudflare LoRA adapter. That is not "our own server" and the code
must not pretend it is: it is our fine-tuned behaviour on their GPUs over their base
weights.

## 6. Serving it in the chain

Rules the chain must keep:

1. Anything factual goes to the big providers **first**. This model is last, after every
   other provider has failed.
2. It is allowed to answer "I am not sure". The prompts say so, the training data says so,
   and the eval scores it.
3. It never gets a question that needs a live figure as its only attempt.

`api/chat.js` gains one provider, `zynex`, at the end of `MODELS`, with its URL in
`ZYNEX_LOCAL_URL` (or the Cloudflare adapter id in `ZYNEX_LORA`). Nothing else changes:
`planFor()` already orders by tier and preserves array order inside a tier, so a provider
appended last is only reached when everything before it failed.

## 7. Retraining later, start to finish

```bash
python data/build_dataset.py                      # rebuild JSONL from the modules
uv tool install google-colab-cli                  # once per machine
colab new -s zyn --gpu T4
colab upload -s zyn data/train.jsonl /content/train.jsonl
colab upload -s zyn data/eval.jsonl  /content/eval.jsonl
colab upload -s zyn train_mistral_qlora.py /content/train_mistral_qlora.py
colab exec -s zyn -f train_mistral_qlora.py --timeout 100
colab exec -s zyn -f eval_factual.py --timeout 100     # score the held-out probes
colab download -s zyn /content/eval_report.json .
colab download -s zyn /content/mistral-zynex-lora/adapter_model.safetensors .
colab stop -s zyn
```

Then upload the adapter (HF model repo, and Cloudflare for the live fallback) and record
the new eval score next to the old one. A change that lowers the factual score is not an
improvement, however good the style looks.

## 8. Files

| File | What |
| --- | --- |
| `data/build_dataset.py` | rebuilds train/eval JSONL from the modules |
| `data/system_prompts.py` | the four persona prompts, shared with the app |
| `data/examples_*.py` | the training pairs, by persona and by purpose |
| `train_lora.py` | 1.5B fp16 LoRA (self-host target) |
| `train_mistral_qlora.py` | 7B 4-bit QLoRA (Cloudflare target) |
| `eval_factual.py` | scores the held-out factual probes |
| `export_gguf.py` | GGUF + Q4_K_M export for a CPU host |
