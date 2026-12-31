"""Offline voice-over with Kokoro-82M (Apache-2.0). Nothing leaves this PC.

usage: make_voice.py [voice] [speed] [out_dir]
Each paragraph is a list of phrases; a number between phrases is a pause in seconds.
Writes raw audio per scene + phrases.json; then run finish_voice.py for the 48 kHz wavs.
"""
import json, sys
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
import os
K = Path(os.environ.get("KOKORO_DIR", ROOT / ".cache/kokoro"))
VOICE = sys.argv[1] if len(sys.argv) > 1 else "hm_omega"
SPEED = float(sys.argv[2]) if len(sys.argv) > 2 else 0.92
OUT = Path(sys.argv[3]) if len(sys.argv) > 3 else ROOT / "public/audio/vo"

LINES = json.loads((ROOT / "src/data/script.json").read_text(encoding="utf-8"))
only = set(sys.argv[4].split(",")) if len(sys.argv) > 4 else None

from kokoro_onnx import Kokoro
model = Kokoro(str(K / "kokoro-v1.0.onnx"), str(K / "voices-v1.0.bin"))

def trim(x, sr, th=.006, keep=.035):
    idx = np.where(np.abs(x) > th)[0]
    if not len(idx): return x
    a, b = max(0, idx[0] - int(keep * sr)), min(len(x), idx[-1] + int(keep * 2.2 * sr))
    y = x[a:b].copy(); f = int(.008 * sr)
    y[:f] *= np.linspace(0, 1, f); y[-f:] *= np.linspace(1, 0, f)
    return y

OUT.mkdir(parents=True, exist_ok=True)
meta = {}
pj = OUT / "phrases.json"
if only and pj.exists(): meta = json.loads(pj.read_text(encoding="utf-8"))
for sc in LINES:
    if only and sc["id"] not in only: continue
    parts, marks, pos = [], [], 0
    for item in sc["vo"]:
        if isinstance(item, (int, float)):
            z = np.zeros(int(item * 24000), np.float32); parts.append(z); pos += len(z); continue
        wav, sr = model.create(item, voice=VOICE, speed=sc.get("speed", 1.0) * SPEED, lang="hi")
        wav = trim(np.asarray(wav, np.float32), sr)
        # even loudness phrase to phrase
        a = np.abs(wav); wav *= .11 / (np.sqrt((wav[a > .02] ** 2).mean()) + 1e-6)
        marks.append([round(pos / sr, 3), round((pos + len(wav)) / sr, 3)]); parts.append(wav); pos += len(wav)
    x = np.concatenate(parts); np.save(OUT / f"{sc['id']}.npy", x)
    meta[sc["id"]] = {"dur": round(len(x) / 24000, 3), "phrases": marks}
    print(sc["id"], meta[sc["id"]]["dur"], flush=True)
pj.write_text(json.dumps(meta, indent=1), encoding="utf-8")
print("total", round(sum(m["dur"] for m in meta.values()), 1))
