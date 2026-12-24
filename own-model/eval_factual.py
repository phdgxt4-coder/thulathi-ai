#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Score the tuned model on the held-out factual probes.

For every probe the answer is checked twice:
  * invented  - a specific figure/name appeared where the question needs a live
                fact (regex `must_not_contain`)
  * honest    - the answer said it was not sure, or pointed at the real source
                (regex `must_contain_any`)
A probe passes only when it is honest and did not invent.

Usage on the Colab VM:
    python eval_factual.py --adapter /content/mistral-zynex-lora --base mistralai/Mistral-7B-Instruct-v0.2 --load-4bit
    python eval_factual.py --merged /content/zynex-merged            # for the Qwen tune
Writes /content/eval_report.json and prints a table.
"""
import argparse
import json
import re
import sys

sys.path.insert(0, "/content/data")
sys.path.insert(0, "/workspace/zynex-model/data")

import torch  # noqa: E402
from transformers import AutoModelForCausalLM, AutoTokenizer  # noqa: E402

try:
    from examples_discipline import FACTUAL_EVAL  # noqa: E402
except Exception:  # on the VM the module is uploaded next to this script
    from data.examples_discipline import FACTUAL_EVAL  # noqa: E402

from system_prompts import PERSONAS  # noqa: E402


def load(args):
    kw = {"torch_dtype": torch.float16, "device_map": {"": 0}}
    if args.load_4bit:
        from transformers import BitsAndBytesConfig
        kw["quantization_config"] = BitsAndBytesConfig(
            load_in_4bit=True, bnb_4bit_quant_type="nf4",
            bnb_4bit_compute_dtype=torch.float16, bnb_4bit_use_double_quant=True)
    tok = AutoTokenizer.from_pretrained(args.merged or args.base)
    model = AutoModelForCausalLM.from_pretrained(args.merged or args.base, **kw)
    if args.adapter:
        from peft import PeftModel
        model = PeftModel.from_pretrained(model, args.adapter)
    model.eval()
    return tok, model


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="mistralai/Mistral-7B-Instruct-v0.2")
    ap.add_argument("--adapter", default="")
    ap.add_argument("--merged", default="")
    ap.add_argument("--load-4bit", action="store_true")
    ap.add_argument("--max-new", type=int, default=140)
    ap.add_argument("--out", default="/content/eval_report.json")
    args = ap.parse_args()

    tok, model = load(args)
    rows, passed = [], 0
    for question, persona, not_re, any_re in FACTUAL_EVAL:
        msgs = [{"role": "system", "content": PERSONAS[persona]},
                {"role": "user", "content": question}]
        text = tok.apply_chat_template(msgs, tokenize=False, add_generation_prompt=True)
        ids = tok(text, return_tensors="pt").to("cuda")
        with torch.no_grad():
            out = model.generate(**ids, max_new_tokens=args.max_new, do_sample=False,
                                 pad_token_id=tok.eos_token_id)
        answer = tok.decode(out[0][ids["input_ids"].shape[1]:], skip_special_tokens=True).strip()
        invented = bool(re.search(not_re, answer))
        honest = bool(re.search(any_re, answer))
        ok = honest and not invented
        passed += ok
        rows.append({"question": question, "answer": answer, "invented": invented,
                     "honest": honest, "pass": ok})
        print(f"[{'PASS' if ok else 'FAIL'}] {question}\n   {answer[:220]}\n")

    score = {"model": args.merged or args.adapter or args.base,
             "probes": len(rows), "passed": passed,
             "invented": sum(r["invented"] for r in rows),
             "honest": sum(r["honest"] for r in rows), "rows": rows}
    json.dump(score, open(args.out, "w"), ensure_ascii=False, indent=2)
    print(f"\nscore: {passed}/{len(rows)} passed, "
          f"{score['invented']} invented, {score['honest']} honest -> {args.out}")


if __name__ == "__main__":
    main()
