#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the ZYNEX fine-tune dataset (JSONL, chat format).

Sources
-------
* system_prompts.py  - the four persona instructions taken from the live ZYNEX
                       server (api/answer.js) and persona roles (api/learn.js).
* examples_*.py      - Arabic question/answer pairs written in ZYNEX's voice,
                       including answers built on the knowledge-store topics the
                       learning job works through.

No third-party or user-private conversation is used. To grow the set later, add
pairs to the example modules (or export them from the app with
export_from_firestore.md) and re-run this script.

Output: train.jsonl, eval.jsonl, stats.json
"""
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from system_prompts import PERSONAS, DEFAULT_PERSONA  # noqa: E402
from examples_assistant import SMALLTALK, ASSISTANT_TASKS  # noqa: E402
from examples_coding import CODING  # noqa: E402
from examples_teach_research import TEACHING, RESEARCH, TOPICS  # noqa: E402
from examples_discipline import DISCIPLINE, FACTUAL_EVAL  # noqa: E402

ALL = SMALLTALK + ASSISTANT_TASKS + CODING + TEACHING + RESEARCH + TOPICS + DISCIPLINE

# held-out factual probes never appear in training
HELD_OUT = {q.strip() for q, _p, _n, _c in FACTUAL_EVAL}


def to_record(persona, user, assistant):
    sys_prompt = PERSONAS.get(persona, PERSONAS[DEFAULT_PERSONA])
    return {
        "messages": [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user},
            {"role": "assistant", "content": assistant},
        ],
        "persona": persona,
    }


def split_key(rec):
    return int(hashlib.sha1(rec["messages"][1]["content"].encode()).hexdigest(), 16) % 100


def main():
    seen = set()
    records = []
    for persona, user, assistant in ALL:
        user = " ".join(user.split())
        if user in seen or user in HELD_OUT:
            continue
        seen.add(user)
        records.append(to_record(persona, user, assistant))

    train, evals = [], []
    for rec in records:
        (evals if split_key(rec) < 6 else train).append(rec)

    for name, rows in (("train.jsonl", train), ("eval.jsonl", evals)):
        with open(os.path.join(HERE, name), "w", encoding="utf-8") as f:
            for rec in rows:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    by_persona = {}
    for rec in records:
        by_persona[rec["persona"]] = by_persona.get(rec["persona"], 0) + 1
    chars = sum(len(r["messages"][2]["content"]) for r in records)
    stats = {
        "total": len(records),
        "train": len(train),
        "eval": len(evals),
        "by_persona": by_persona,
        "assistant_chars": chars,
        "approx_tokens": chars // 3,
    }
    with open(os.path.join(HERE, "stats.json"), "w", encoding="utf-8") as f:
        json.dump(stats, f, ensure_ascii=False, indent=2)
    print(json.dumps(stats, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
