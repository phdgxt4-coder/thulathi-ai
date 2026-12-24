#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""QLoRA fine-tune of Mistral-7B-Instruct-v0.2 on the same ZYNEX dataset.

This is the Cloudflare Workers AI path: their LoRA fine-tunes are free during the
open beta and their LoRA-capable base is @cf/mistral/mistral-7b-instruct-v0.2-lora,
which is Mistral-7B-Instruct-v0.2. Their limits: rank <= 8, adapter < 300 MB.

Runs on the same free Colab T4 with 4-bit NF4 (7B does not fit in 16 GB in fp16
together with activations). Writes /content/mistral-zynex-lora and
/content/DONE_MISTRAL.json.
"""
import json
import math
import os
import time

import torch
from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
from torch.utils.data import DataLoader, Dataset
from transformers import (AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig)

MODEL = os.environ.get("BASE_MODEL", "mistralai/Mistral-7B-Instruct-v0.2")
DATA = "/content/train.jsonl"
EVAL = "/content/eval.jsonl"
OUT_LORA = "/content/mistral-zynex-lora"
MAX_LEN = int(os.environ.get("MAX_LEN", "1024"))
EPOCHS = float(os.environ.get("EPOCHS", "3"))
BATCH = int(os.environ.get("BATCH", "1"))
ACCUM = int(os.environ.get("ACCUM", "8"))
LR = float(os.environ.get("LR", "1e-4"))
LOG = "/content/mistral.log"


def log(msg):
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")


class ChatSet(Dataset):
    def __init__(self, path, tok):
        self.rows = [json.loads(l) for l in open(path, encoding="utf-8")]
        self.tok = tok

    def __len__(self):
        return len(self.rows)

    def __getitem__(self, i):
        msgs = self.rows[i]["messages"]
        prompt = self.tok.apply_chat_template(msgs[:-1], tokenize=False,
                                              add_generation_prompt=True)
        full = self.tok.apply_chat_template(msgs, tokenize=False,
                                            add_generation_prompt=False)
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
    return torch.tensor(ids), torch.tensor(labels), torch.tensor(attn)


@torch.no_grad()
def eval_loss(model, loader):
    model.eval()
    total, n = 0.0, 0
    for ids, labels, attn in loader:
        out = model(input_ids=ids.to("cuda"), attention_mask=attn.to("cuda"),
                    labels=labels.to("cuda"))
        total += float(out.loss)
        n += 1
    model.train()
    return total / max(n, 1)


def main():
    open(LOG, "w").close()
    t0 = time.time()
    log(f"base {MODEL} | gpu {torch.cuda.get_device_name(0)}")
    tok = AutoTokenizer.from_pretrained(MODEL, token=os.environ.get("HF_TOKEN"))
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    tok.padding_side = "right"

    bnb = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                             bnb_4bit_compute_dtype=torch.float16,
                             bnb_4bit_use_double_quant=True)
    model = AutoModelForCausalLM.from_pretrained(
        MODEL, quantization_config=bnb, device_map={"": 0},
        token=os.environ.get("HF_TOKEN"))
    model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    cfg = LoraConfig(r=8, lora_alpha=16, lora_dropout=0.05, bias="none",
                     target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                                     "gate_proj", "up_proj", "down_proj"],
                     task_type="CAUSAL_LM")
    model = get_peft_model(model, cfg)
    model.print_trainable_parameters()

    ds = ChatSet(DATA, tok)
    edl = DataLoader(ChatSet(EVAL, tok), batch_size=1,
                     collate_fn=lambda b: collate(b, tok.pad_token_id))
    dl = DataLoader(ds, batch_size=BATCH, shuffle=True,
                    collate_fn=lambda b: collate(b, tok.pad_token_id))
    total_steps = int(math.ceil(len(dl) / ACCUM) * EPOCHS)
    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=LR, weight_decay=0.01)
    sched = torch.optim.lr_scheduler.OneCycleLR(
        opt, max_lr=LR, total_steps=total_steps, pct_start=0.05)
    log(f"examples {len(ds)}, steps {total_steps}")

    step, running, seen = 0, 0.0, 0
    model.train()
    for epoch in range(int(math.ceil(EPOCHS))):
        for i, (ids, labels, attn) in enumerate(dl):
            out = model(input_ids=ids.to("cuda"), attention_mask=attn.to("cuda"),
                        labels=labels.to("cuda"))
            (out.loss / ACCUM).backward()
            running += float(out.loss.detach())
            seen += 1
            if (i + 1) % ACCUM == 0 or (i + 1) == len(dl):
                torch.nn.utils.clip_grad_norm_(params, 1.0)
                opt.step()
                sched.step()
                opt.zero_grad(set_to_none=True)
                step += 1
                if step % 3 == 0 or step == 1:
                    log(f"epoch {epoch+1} step {step}/{total_steps} "
                        f"loss {running/seen:.4f} lr {sched.get_last_lr()[0]:.2e} "
                        f"{time.time()-t0:.0f}s")
                running, seen = 0.0, 0
            if step >= total_steps:
                break
        if step >= total_steps:
            break

    eloss = eval_loss(model, edl)
    model.save_pretrained(OUT_LORA)
    done = {"base_model": MODEL, "examples": len(ds), "steps": total_steps,
            "epochs": EPOCHS, "r": 8, "final_eval_loss": round(eloss, 4),
            "seconds": round(time.time() - t0, 1), "gpu": torch.cuda.get_device_name(0)}
    json.dump(done, open("/content/DONE_MISTRAL.json", "w"), indent=2)
    log("DONE " + json.dumps(done))


if __name__ == "__main__":
    main()
