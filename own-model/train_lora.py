#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""LoRA fine-tune of Qwen2.5-1.5B-Instruct on the ZYNEX style set.

Runs on a free Colab T4 (16 GB). Writes:
  /content/zynex-lora/       LoRA adapter (small, what a retrain produces)
  /content/zynex-merged/     merged fp16 model (input for GGUF export)
  /content/DONE.json         metrics: loss, steps, seconds, eval loss
  /content/train.log         step log

Retraining later = replace /content/train.jsonl and re-run this file.
"""
import json
import math
import os
import time

import torch
from peft import LoraConfig, get_peft_model
from torch.utils.data import DataLoader, Dataset
from transformers import AutoModelForCausalLM, AutoTokenizer

MODEL = os.environ.get("BASE_MODEL", "Qwen/Qwen2.5-1.5B-Instruct")
DATA = "/content/train.jsonl"
EVAL = "/content/eval.jsonl"
OUT_LORA = "/content/zynex-lora"
OUT_MERGED = "/content/zynex-merged"
MAX_LEN = int(os.environ.get("MAX_LEN", "1024"))
EPOCHS = float(os.environ.get("EPOCHS", "3"))
BATCH = int(os.environ.get("BATCH", "2"))
ACCUM = int(os.environ.get("ACCUM", "4"))
LR = float(os.environ.get("LR", "2e-4"))


def log(msg):
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    with open("/content/train.log", "a", encoding="utf-8") as f:
        f.write(line + "\n")


class ChatSet(Dataset):
    def __init__(self, path, tok):
        self.rows = [json.loads(l) for l in open(path, encoding="utf-8")]
        self.tok = tok

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        msgs = self.rows[i]["messages"]
        prompt = self.tok.apply_chat_template(
            msgs[:-1], tokenize=False, add_generation_prompt=True)
        full = self.tok.apply_chat_template(
            msgs, tokenize=False, add_generation_prompt=False)
        p_ids = self.tok(prompt, add_special_tokens=False)["input_ids"]
        f_ids = self.tok(full, add_special_tokens=False)["input_ids"][:MAX_LEN]
        labels = list(f_ids)
        for j in range(min(len(p_ids), len(labels))):
            labels[j] = -100
        return {"input_ids": f_ids, "labels": labels}


def collate(batch, pad_id):
    width = max(len(b["input_ids"]) for b in batch)
    ids, labels, attn = [], [], []
    for b in batch:
        pad = width - len(b["input_ids"])
        ids.append(b["input_ids"] + [pad_id] * pad)
        labels.append(b["labels"] + [-100] * pad)
        attn.append([1] * len(b["input_ids"]) + [0] * pad)
    return (torch.tensor(ids), torch.tensor(labels), torch.tensor(attn))


@torch.no_grad()
def eval_loss(model, loader, device):
    model.eval()
    total, n = 0.0, 0
    for ids, labels, attn in loader:
        out = model(input_ids=ids.to(device), attention_mask=attn.to(device),
                    labels=labels.to(device))
        total += float(out.loss)
        n += 1
    model.train()
    return total / max(n, 1)


def main():
    open("/content/train.log", "w").close()
    t0 = time.time()
    log(f"torch {torch.__version__} cuda {torch.cuda.is_available()}")
    log(f"base model {MODEL}")
    tok = AutoTokenizer.from_pretrained(MODEL)
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token

    model = AutoModelForCausalLM.from_pretrained(
        MODEL, torch_dtype=torch.float16, device_map={"": 0})
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    model.enable_input_require_grads()

    cfg = LoraConfig(
        r=16, lora_alpha=32, lora_dropout=0.05, bias="none",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                        "gate_proj", "up_proj", "down_proj"],
        task_type="CAUSAL_LM")
    model = get_peft_model(model, cfg)
    model.print_trainable_parameters()

    train_ds = ChatSet(DATA, tok)
    eval_ds = ChatSet(EVAL, tok)
    log(f"train examples {len(train_ds)}, eval examples {len(eval_ds)}")

    dl = DataLoader(train_ds, batch_size=BATCH, shuffle=True,
                    collate_fn=lambda b: collate(b, tok.pad_token_id))
    edl = DataLoader(eval_ds, batch_size=BATCH,
                     collate_fn=lambda b: collate(b, tok.pad_token_id))

    steps_per_epoch = math.ceil(len(dl) / ACCUM)
    total_steps = int(steps_per_epoch * EPOCHS)
    warmup = max(1, int(total_steps * 0.05))
    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=LR, weight_decay=0.01)
    sched = torch.optim.lr_scheduler.OneCycleLR(
        opt, max_lr=LR, total_steps=total_steps,
        pct_start=max(0.03, warmup / total_steps))

    log(f"steps {total_steps} (batch {BATCH} x accum {ACCUM}, epochs {EPOCHS})")
    model.train()
    step, running, seen = 0, 0.0, 0
    for epoch in range(int(math.ceil(EPOCHS))):
        for i, (ids, labels, attn) in enumerate(dl):
            out = model(input_ids=ids.to("cuda"), attention_mask=attn.to("cuda"),
                        labels=labels.to("cuda"))
            loss = out.loss / ACCUM
            loss.backward()
            running += float(out.loss)
            seen += 1
            if (i + 1) % ACCUM == 0 or (i + 1) == len(dl):
                torch.nn.utils.clip_grad_norm_(params, 1.0)
                opt.step()
                sched.step()
                opt.zero_grad(set_to_none=True)
                step += 1
                if step % 5 == 0 or step == 1:
                    log(f"epoch {epoch + 1} step {step}/{total_steps} "
                        f"loss {running / seen:.4f} "
                        f"lr {sched.get_last_lr()[0]:.2e} "
                        f"{time.time() - t0:.0f}s")
                running, seen = 0.0, 0
            if step >= total_steps:
                break
        if step >= total_steps:
            break

    eloss = eval_loss(model, edl, "cuda")
    log(f"eval loss {eloss:.4f}")

    model.save_pretrained(OUT_LORA)
    log(f"saved adapter to {OUT_LORA}")
    merged = model.merge_and_unload()
    merged.save_pretrained(OUT_MERGED, safe_serialization=True)
    tok.save_pretrained(OUT_MERGED)
    log(f"saved merged model to {OUT_MERGED}")

    done = {
        "base_model": MODEL, "examples": len(train_ds), "eval_examples": len(eval_ds),
        "steps": total_steps, "epochs": EPOCHS, "batch": BATCH, "accum": ACCUM,
        "lr": LR, "max_len": MAX_LEN, "final_eval_loss": round(eloss, 4),
        "seconds": round(time.time() - t0, 1), "gpu": torch.cuda.get_device_name(0),
    }
    with open("/content/DONE.json", "w", encoding="utf-8") as f:
        json.dump(done, f, indent=2)
    log("DONE " + json.dumps(done))


if __name__ == "__main__":
    main()
