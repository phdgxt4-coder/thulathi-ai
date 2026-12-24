#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Export the merged ZYNEX model to GGUF and quantize it to Q4_K_M.

Runs on the same free Colab VM after train_lora.py. Steps:
  1. clone llama.cpp (converter + quantizer)
  2. convert merged HF weights -> f16 GGUF
  3. fetch a prebuilt llama.cpp release binary (no compile on 2 vCPU)
  4. quantize f16 -> Q4_K_M
Writes /content/export.log and /content/zynex-q4_k_m.gguf
"""
import json
import os
import subprocess
import sys
import time
import urllib.request

LOG = "/content/export.log"


def log(msg):
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    with open(LOG, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def sh(cmd, cwd=None, check=True):
    log("$ " + " ".join(cmd))
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    tail = (p.stdout or "")[-800:] + (p.stderr or "")[-800:]
    log(f"  rc={p.returncode} {tail.strip()[-600:]}")
    if check and p.returncode != 0:
        raise SystemExit(f"failed: {cmd}")
    return p


def main():
    open(LOG, "w").close()
    if not os.path.exists("/content/llama.cpp"):
        sh(["git", "clone", "--depth", "1", "https://github.com/ggml-org/llama.cpp",
            "/content/llama.cpp"])
    sh([sys.executable, "-m", "pip", "install", "-q", "-r",
        "/content/llama.cpp/requirements/requirements-convert_hf_to_gguf.txt"], check=False)

    out_f16 = "/content/zynex-f16.gguf"
    if not os.path.exists(out_f16):
        sh([sys.executable, "/content/llama.cpp/convert_hf_to_gguf.py",
            "/content/zynex-merged", "--outfile", out_f16, "--outtype", "f16"])

    # prebuilt binaries: pick the ubuntu-x64 asset of the latest release
    if not os.path.exists("/content/llama-bin/llama-quantize"):
        api = "https://api.github.com/repos/ggml-org/llama.cpp/releases/latest"
        with urllib.request.urlopen(api, timeout=60) as r:
            rel = json.load(r)
        url = None
        for asset in rel.get("assets", []):
            name = asset["name"].lower()
            if "ubuntu" in name and "x64" in name and name.endswith(".zip"):
                url = asset["browser_download_url"]
                break
        log(f"release {rel.get('tag_name')} asset {url}")
        if not url:
            raise SystemExit("no ubuntu-x64 asset in latest release")
        os.makedirs("/content/llama-bin", exist_ok=True)
        sh(["curl", "-sL", url, "-o", "/content/llama-bin/bin.zip"])
        sh(["unzip", "-o", "-q", "/content/llama-bin/bin.zip", "-d", "/content/llama-bin"])
        found = subprocess.run(["bash", "-lc", "find /content/llama-bin -name 'llama-quantize*' -type f | head -1"],
                               capture_output=True, text=True).stdout.strip()
        log("quantizer: " + found)
        if not found:
            raise SystemExit("llama-quantize not found in release zip")

    q = subprocess.run(["bash", "-lc", "find /content/llama-bin -name 'llama-quantize*' -type f | head -1"],
                       capture_output=True, text=True).stdout.strip()
    out_q4 = "/content/zynex-q4_k_m.gguf"
    if not os.path.exists(out_q4):
        sh(["chmod", "+x", q])
        sh([q, out_f16, out_q4, "Q4_K_M"])

    sizes = {p: os.path.getsize(p) for p in (out_f16, out_q4) if os.path.exists(p)}
    log("sizes " + json.dumps({os.path.basename(k): v for k, v in sizes.items()}))
    with open("/content/EXPORT_DONE.json", "w") as f:
        json.dump({"files": {os.path.basename(k): v for k, v in sizes.items()}}, f, indent=2)
    log("EXPORT DONE")


if __name__ == "__main__":
    main()
