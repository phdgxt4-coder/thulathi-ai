# ZYNEX's own model

A small open model fine-tuned on ZYNEX's own instructions and knowledge topics, kept free
end to end: free GPU for training, free hosting, and used **only as the last fallback** in
the provider chain.

This document is the recipe, and it records what the runs actually produced, not what was
hoped for. Anyone can repeat it, and anyone can retrain it later with new data.

## Honest status (24 Dec 2026)

| Piece | Result |
| --- | --- |
| Dataset | 217 Arabic pairs built from ZYNEX's own prompts, persona roles and knowledge topics (208 train / 9 eval) |
| Tune #1 | Qwen2.5-1.5B-Instruct, LoRA r16, 69 steps, 230 s on a free Colab T4, eval loss 1.6242 |
| Tune #1 behaviour | Voice transfers well (right tone, right shape of answer). **It invented a version number**, so the discipline set was written |
| Tune #2 | Mistral-7B-Instruct-v0.2, 4-bit QLoRA r8, 48/52 steps, eval loss 0.9687 |
| Tune #2 factual probes | **0 of 12 invented a figure**; 6 of 12 passed fully (honest + no figure). The other 6 stalled vaguely instead of saying "I'm not sure" |
| Tune #2 Arabic quality | Noticeably worse than tune #1: rambling, repetitive, sometimes unparseable. Mistral-7B-v0.2 is weak in Egyptian Arabic and the adapter did not fix that |
| Self-hosted serving | **No free option exists.** GGUF exported and published as a file (see Hosting) |
| Live serving | Cloudflare Workers AI LoRA (free open beta), last fallback only |

Read that as: the model can talk in ZYNEX's voice, and it can be taught not to invent
facts. It cannot be trusted with facts, and at 1.5-7B on free compute it should never be
the first answer to a question that needs a live figure.

## 1. Why these models

* **Qwen2.5-1.5B-Instruct** (Apache-2.0) — the smallest size that still handles Arabic
  well, and the only size that could plausibly run on a free CPU host. This is the
  export/self-host target and the better Arabic model of the two.
* **Mistral-7B-Instruct-v0.2** — Cloudflare's long-standing LoRA-capable base
  (`@cf/mistral/mistral-7b-instruct-v0.2-lora`). Their limits: adapter under 300 MB, rank
  up to 32 (8 is plenty), `model_type` must be `mistral`/`gemma`/`llama` in
  `adapter_config.json`. Chosen because it is the only LoRA base that is both free and
  trainable on a T4 in 4-bit.

Cloudflare's LoRA line-up (their April 2025 changelog) also lists
`@cf/meta/llama-3.2-11b-vision-instruct`, `@cf/meta/llama-3.3-70b-instruct-fp8-fast`,
`@cf/qwen/qwen2.5-coder-32b-instruct`, `@cf/qwen/qwq-32b` and
`@cf/meta/llama-3.1-8b-instruct-fast`. Two of those are interesting and neither is usable
here today:

* **Llama-3.1-8B** would very likely beat Mistral-7B-v0.2 on Arabic. Its weights are gated:
  the account must accept the Llama 3.1 Community License, which also obliges products
  built on it to carry "Built with Llama" attribution. That is a product decision for the
  owner, not a build step.
* **Qwen2.5-Coder-32B / QwQ-32B** are 32B: they do not fit a free T4 (16 GB) even in 4-bit
  for training, and they are code/reasoning models rather than Arabic chat models.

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
  and money questions. Every pair says plainly that it is not sure and points at the real
  source. This file exists because tune #1 invented `3.10.8` for "newest Python", and it
  is the file that took the invented-figure count to zero.

Format is chat JSONL, one record per line:

```json
{"messages":[{"role":"system","content":"..."},{"role":"user","content":"..."},{"role":"assistant","content":"..."}],"persona":"leo"}
```

Rules that keep it honest:

* No third-party conversation, no private messages, nothing that identifies a user.
* The probes in `FACTUAL_EVAL` are **never** in the training file — `build_dataset.py`
  drops them — so the score measures behaviour on unseen questions.

### Growing it

Add pairs to the example modules and re-run `python data/build_dataset.py`. When the app
starts logging real conversations, export only the **assistant** side plus the user's own
question, strip names, phones, addresses and account numbers, and append them as new
modules. Keep `FACTUAL_EVAL` untouched.

What the current set does *not* fix yet: the "stall" answers. Six of twelve probes avoided
inventing a figure but also avoided saying "I am not sure", producing vague offers
instead. More pairs that model the exact shape of a good refusal (a plain sentence, then
the source) are the next improvement, together with more than one epoch.

## 3. Training (free)

Free GPU comes from Google Colab through the Colab CLI (`google-colab-cli`, needs Python
3.12+; install with `uv tool install google-colab-cli`). The owner's own Google account
signs in once; there is no card and no subscription anywhere in this path.

```bash
colab new -s zyn --gpu T4                     # free T4, 16 GB
colab upload -s zyn data/train.jsonl /content/train.jsonl
colab upload -s zyn data/eval.jsonl  /content/eval.jsonl
colab install -s zyn peft bitsandbytes accelerate

colab exec -s zyn -f train_lora.py --timeout 100          # 1.5B fp16 LoRA
colab exec -s zyn -f train_mistral_resume.py --timeout 100 # 7B 4-bit QLoRA, checkpointed
```

Hyperparameters, tune #1 (`DONE.json`): LoRA r16, alpha 32, dropout 0.05, all seven
projection modules, lr 2e-4 with OneCycle, batch 2 × accum 4, 3 epochs, max_len 1024,
fp16. 69 steps, 230 s, eval loss 1.6242.

Tune #2 (`DONE_MISTRAL.json`): 4-bit NF4 QLoRA, r8, alpha 16, lr 1e-4, batch 1 × accum 8,
max_len 768, 1-2 epochs. 48 of 52 planned steps (two VM recycles), eval loss 0.9687.

Lessons that cost time:

* **The free VM gets recycled every 25-30 minutes.** Two runs died mid-training. The fix
  that made the work finish was checkpointing the adapter to the HF Hub every 4-6 steps
  plus resume-from-checkpoint (`train_mistral_resume.py`). Do not start a long run on a
  free Colab VM without it.
* A bash call cannot leave processes running, so training is launched *inside* the VM as a
  detached process (`nohup`, or `subprocess.Popen(start_new_session=True)`).
* `colab exec` aborts on 30 s of silence; pass `--timeout`. `colab ssh -s zyn -- CMD` is
  the better channel for polling, because it does not queue behind a busy kernel.
* A fresh Colab VM needs `pip install --upgrade torchvision --index-url
  https://download.pytorch.org/whl/cu130`, `pip install --upgrade protobuf` and
  `bitsandbytes>=0.46.1` before a 7B will load in 4-bit.
* The Colab CLI stores its OAuth token in the OS keyring; a container has none, so write
  the `authorized_user` JSON to `~/.config/colab-cli/token.json` instead.

## 4. Export

* Adapter + base is a runnable artifact on its own (the HF repo).
* GGUF for a CPU host: `build_gguf.py` merges the adapter, converts to f16 with llama.cpp,
  downloads a prebuilt `llama-quantize`, and produces `Q4_K_M`. Both files are published to
  the HF repo under `gguf/`.
* **Converter gotcha:** `convert_hf_to_gguf.py` fails with
  `AttributeError: 'list' object has no attribute 'keys'` when the saved
  `tokenizer_config.json` carries a list-valued `extra_special_tokens`. Dropping that key
  before conversion is what makes it work.

## 5. Hosting — what is actually free

Checked 2026-12-24:

| Option | Verdict |
| --- | --- |
| Hugging Face Spaces (Gradio/Docker, cpu-basic) | **Not free.** The API refuses without PRO ($9/month). Static Spaces only. |
| Render free web service | 512 MB RAM, 0.1 CPU — cannot serve a 1.5B model |
| Koyeb | No free tier |
| Oracle / Google always-free VMs | Free, but both want a card |
| **Cloudflare Workers AI LoRA adapters** | **Free during the open beta.** Adapter < 300 MB, rank ≤ 32, base must be one of their LoRA-capable models |

So the self-hosted model is a downloadable file, not a live service, and the only free live
home for our own fine-tune is a Cloudflare LoRA adapter. That is not "our own server" and
the code must not pretend it is: it is our fine-tuned behaviour on their GPUs over their
base weights.

## 6. Serving it in the chain

See `chain-integration.md`. The rules the chain keeps:

1. Anything factual goes to the big providers **first**. This model is last, after every
   other provider has failed.
2. It is allowed to answer "I am not sure". The prompts say so, the training data says so,
   and `eval_factual.py` scores it.
3. It never gets a question that needs a live figure as its only attempt.

## 7. Retraining later, start to finish

```bash
python data/build_dataset.py                      # rebuild JSONL from the modules
uv tool install google-colab-cli                  # once per machine
colab new -s zyn --gpu T4
colab upload -s zyn data/train.jsonl /content/train.jsonl
colab upload -s zyn data/eval.jsonl  /content/eval.jsonl
colab upload -s zyn train_mistral_resume.py /content/train_mistral_resume.py
colab exec -s zyn -f train_mistral_resume.py --timeout 100
colab exec -s zyn -f eval_factual.py --timeout 100     # score the held-out probes
colab download -s zyn /content/eval_report.json .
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
| `train_mistral_resume.py` | 7B 4-bit QLoRA with HF checkpoint/resume (Cloudflare target) |
| `eval_factual.py` | scores the held-out factual probes |
| `build_gguf.py` | merge, convert to GGUF, quantize Q4_K_M, publish |
| `chain-integration.md` | the `zynex` provider patch for `api/chat.js` |
