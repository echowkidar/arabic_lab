"""Raw voice (.npy, 24 kHz) -> warm, even 48 kHz wavs."""
import sys
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly, butter, sosfilt
D = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "public/audio/vo"
f = lambda o, c, k: butter(o, c, k, fs=48000, output="sos")
for p in sorted(D.glob("*.npy")):
    x = resample_poly(np.load(p), 2, 1)
    x = sosfilt(f(2, 70, "high"), x)
    x = x + .20 * sosfilt(f(1, 180, "low"), x) + .25 * sosfilt(f(1, 4200, "high"), x)
    x = np.tanh(x * 1.5) / 1.5
    wavfile.write(p.with_suffix(".wav"), 48000, (x * .85 / np.abs(x).max() * 32767).astype(np.int16)); print(p.stem, round(len(x) / 48000, 2))
