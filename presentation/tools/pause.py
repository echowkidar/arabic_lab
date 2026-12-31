"""Hold a breath before a phrase: python tools/pause.py reveal 1 0.95  (sets the gap before phrase 1 to 0.95 s)"""
import json, sys; from pathlib import Path; import numpy as np
D = Path(__file__).resolve().parents[1] / "public/audio/vo"; sid, k, gap = sys.argv[1], int(sys.argv[2]), float(sys.argv[3])
J = json.loads((D / "phrases.json").read_text(encoding="utf-8")); m = J[sid]; ph = m["phrases"]; x = np.load(D / f"{sid}.npy")
add = round(gap - (ph[k][0] - ph[k - 1][1]), 3); cut = int((ph[k][0] + ph[k - 1][1]) / 2 * 24000)
if add > .02:
    np.save(D / f"{sid}.npy", np.concatenate([x[:cut], np.zeros(int(add * 24000), x.dtype), x[cut:]]))
    m["phrases"] = [p if i < k else [round(p[0] + add, 3), round(p[1] + add, 3)] for i, p in enumerate(ph)]; m["dur"] = round(m["dur"] + add, 3)
    (D / "phrases.json").write_text(json.dumps(J, ensure_ascii=False), encoding="utf-8")
print(m)
