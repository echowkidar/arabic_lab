"""Is every line understandable WITH the music on? Local Whisper listens to mix.wav scene by scene (offline)."""
import os; os.environ["HF_HUB_OFFLINE"] = "1"
import json, sys, time; from pathlib import Path; import numpy as np, torch
from scipy.io import wavfile; from scipy.signal import resample_poly
from transformers import WhisperForConditionalGeneration, WhisperProcessor
R = Path(__file__).resolve().parents[1]; T = json.load(open(R / "src/data/timeline.json")); ids = sys.argv[1].split(",") if len(sys.argv) > 1 else [s["id"] for s in T["scenes"]]
sr, x = wavfile.read(R / "public/audio/mix.wav"); x = x.mean(1).astype(np.float32) / 32768
m = "openai/whisper-large-v3-turbo"; torch.set_num_threads(5); t = time.time()
P = WhisperProcessor.from_pretrained(m); M = WhisperForConditionalGeneration.from_pretrained(m, torch_dtype=torch.float32, low_cpu_mem_usage=True).eval()
M = torch.quantization.quantize_dynamic(M, {torch.nn.Linear}, dtype=torch.qint8, inplace=True); print('ready', round(time.time() - t), 's', flush=True)
for s in T["scenes"]:
    if s["id"] not in ids: continue
    a = (s["from"] + s["vo"] - 8) / 30; b = (s["from"] + s["p"][-1][1] + 12) / 30
    f = P(resample_poly(x[int(a * sr):int(b * sr)], 1, 3), sampling_rate=16000, return_tensors="pt").input_features
    with torch.no_grad(): o = M.generate(f, language="hi", task="transcribe", max_new_tokens=120, num_beams=1)
    print(s["id"], "|", P.batch_decode(o, skip_special_tokens=True)[0].strip(), "|", round(time.time() - t), "s", flush=True)
