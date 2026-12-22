# /// script
# requires-python = ">=3.10"
# dependencies = ["faster-whisper==1.2.1", "av<18"]
# ///
"""Whisper for bench/run.mjs. Downloads the model on first use (large-v3-turbo is about 1.6 GB).

node bench/run.mjs --engine whisper='uv run bench/whisper.py --model large-v3-turbo'
"""
import argparse, json, time
from faster_whisper import WhisperModel

p = argparse.ArgumentParser()
p.add_argument("--model", default="large-v3-turbo")
p.add_argument("--language", default=None, help="like fa; detected for each recording by default")
p.add_argument("--device", default="auto")
p.add_argument("files", nargs="+")
a = p.parse_args()

model = WhisperModel(a.model, device=a.device, compute_type="int8")
list(model.transcribe(a.files[0])[0])  # warm up, so the first time isn't an outlier
for f in a.files:
    t = time.monotonic()
    segments, _ = model.transcribe(f, language=a.language, beam_size=5)
    text = " ".join(s.text.strip() for s in segments)
    print(json.dumps({"file": f, "text": text, "ms": round((time.monotonic() - t) * 1000)}, ensure_ascii=False), flush=True)
