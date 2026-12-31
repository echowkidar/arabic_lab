"""Voice lengths -> scene timeline. Every cut, title and musical hit follows the voice."""
import json
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
FPS = 30
script = json.loads((ROOT / "src/data/script.json").read_text(encoding="utf-8"))
ph = json.loads((ROOT / "public/audio/vo/phrases.json").read_text(encoding="utf-8"))
#            lead  tail   (seconds of picture before / after the voice)
PAD = {"hook": (2.6, 1.3), "problem": (.9, 1.1), "reveal": (.7, 2.3), "dashboard": (1.9, 1.3), "connect": (.8, 1.1),
       "broadcast": (.8, 1.6), "studio": (.8, 1.2), "grading": (.7, 1.2), "languages": (.7, 1.3), "trust": (.7, 1.3), "finale": (1.0, 6.2)}
scenes, at = [], 0
for s in script:
    lead, tail = PAD[s["id"]]; m = ph[s["id"]]
    dur = round((lead + m["dur"] + tail) * FPS)
    scenes.append({"id": s["id"], "from": at, "dur": dur, "vo": round(lead * FPS),
                   "p": [[round((lead + a) * FPS), round((lead + b) * FPS)] for a, b in m["phrases"]]})
    at += dur
g = {s["id"]: s for s in scenes}
out = {"fps": FPS, "frames": at, "scenes": scenes,
       "revealHit": g["reveal"]["p"][0][1] + 10,
       "finaleHit": g["finale"]["p"][-1][1] + 14}
# voice loudness per film frame (0..1): the 3D waveform and beams move with the real voice
import numpy as np
from scipy.io import wavfile
lv = np.zeros(at)
for sc in scenes:
    sr, x = wavfile.read(ROOT / f"public/audio/vo/{sc['id']}.wav"); x = x.astype(float) / 32768; h = sr // FPS
    for k in range(len(x) // h):
        i = sc["from"] + sc["vo"] + k
        if i < at: lv[i] = np.sqrt((x[k * h:(k + 1) * h] ** 2).mean())
lv = np.clip(lv / (np.percentile(lv[lv > .01], 95) + 1e-9), 0, 1)
for i in range(1, at): lv[i] = max(lv[i], lv[i - 1] * .8)
out["levels"] = [round(float(v), 2) for v in lv]
(ROOT / "src/data/timeline.json").write_text(json.dumps(out), encoding="utf-8")

def ts(f):
    ms = round(f / FPS * 1000); return f"{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}"
cues, n = [], 0
for s, sc in zip(script, scenes):
    for (a, b), txt in zip(sc["p"], s["ur"]):
        n += 1; cues.append(f"{n}\n{ts(sc['from'] + a)} --> {ts(sc['from'] + max(b, a + 24))}\n{txt}\n")
(ROOT / "out").mkdir(exist_ok=True)
(ROOT / "out/Arabic_Lab_Film.srt").write_text("\n".join(cues), encoding="utf-8")
for s in scenes: print(f"{s['id']:10} {s['from']/FPS:6.1f}s  {s['dur']/FPS:5.1f}s")
print("film", at / FPS, "s", at, "frames")
