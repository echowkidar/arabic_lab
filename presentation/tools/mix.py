"""Voice + music -> public/audio/mix.wav (music ducks under the voice, -16 LUFS, no clipping)."""
import json
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, fftconvolve, oaconvolve
from scipy.ndimage import minimum_filter1d, uniform_filter1d
ROOT = Path(__file__).resolve().parents[1]; SR = 48000
TL = json.loads((ROOT / "src/data/timeline.json").read_text(encoding="utf-8")); FPS = TL["fps"]
n = int(TL["frames"] / FPS * SR)
_, m = wavfile.read(ROOT / "public/audio/music.wav"); m = m.astype(np.float64) / 32768
m = np.pad(m, ((0, max(0, n - len(m))), (0, 0)))[:n]
v = np.zeros(n)
for s in TL["scenes"]:
    _, x = wavfile.read(ROOT / f"public/audio/vo/{s['id']}.wav"); x = x.astype(np.float64) / 32768
    i = int((s["from"] + s["vo"]) / FPS * SR); k = min(len(x), n - i); v[i:i + k] += x[:k]

def kw(x):   # K-weighting approximation (BS.1770)
    from scipy.signal import lfilter
    x = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, .73248077421585], x)
    return lfilter([1, -2, 1], [1, -1.99004745483398, .99007225036621], x)
def lufs(ch):
    ch = [kw(c) for c in ch]; w = int(.4 * SR); h = w // 4
    p = np.array([sum((c[i:i + w] ** 2).mean() for c in ch) for i in range(0, len(ch[0]) - w, h)])
    g = p[-.691 + 10 * np.log10(p + 1e-12) > -70]; g = g[g > g.mean() * .1]
    return -.691 + 10 * np.log10(g.mean())

v *= 10 ** ((-17.0 - lufs([v, v])) / 20)
# side-chain: music falls ~10 dB under the voice, breathes back in the gaps; mid range gives way most
e = np.sqrt(np.maximum(0, uniform_filter1d(v ** 2, int(.05 * SR)))); gate = (e > .012).astype(float)
gate = uniform_filter1d(np.maximum.reduce([np.roll(gate, -int(.12 * SR)), gate]), int(.28 * SR))
lo = sosfilt(butter(2, 260, "low", fs=SR, output="sos"), m, axis=0); hi = m - lo
mus = lo * (10 ** (-9.0 * gate / 20))[:, None] + hi * (10 ** (-13.0 * gate / 20))[:, None]
mus = mus - .45 * sosfilt(butter(1, 140, 'low', fs=SR, output='sos'), mus, axis=0) + .8 * sosfilt(butter(1, 5000, 'high', fs=SR, output='sos'), mus, axis=0)   # less mud, more air
mus *= 10 ** ((-20.5 - lufs([mus[:, 0], mus[:, 1]])) / 20)
# the score breathes: hushed question, a held breath, the hit, a steady groove, a hush for trust, the rise at the end
S = {x["id"]: x["from"] / 30 for x in TL["scenes"]}; hit = S["reveal"] + TL["revealHit"] / 30; fin = S["finale"] + TL["finaleHit"] / 30
rise = S["finale"] + next(x for x in TL["scenes"] if x["id"] == "finale")["p"][3][0] / 30
pts = [(0, -2), (S["problem"], -4), (S["reveal"] - 1, -5), (hit - .32, 0), (hit - .27, -26), (hit - .01, -26), (hit, 7), (hit + 2.5, 5), (S["dashboard"] + 2, 0),
       (S["broadcast"] + 3.2, -3), (S["broadcast"] + 4.66, -3), (S["broadcast"] + 4.8, 3), (S["studio"], 0), (S["trust"], -2), (S["finale"], -4), (rise - .2, -2), (fin - .3, 3), (fin + .8, 7), (n / SR, 5)]
mus *= (10 ** (np.interp(np.arange(n) / SR, *zip(*pts)) / 20))[:, None]
# a little of the hall on the voice so both live in one room
rng = np.random.default_rng(3); t = np.arange(int(1.1 * SR)) / SR; wet = []
for c in range(2):
    ir = rng.normal(0, 1, len(t)) * np.exp(-t * 6.5); ir = sosfilt(butter(2, [350, 4200], "band", fs=SR, output="sos"), ir); ir /= np.sqrt((ir ** 2).sum()); wet.append(oaconvolve(v, ir)[:n] * .075)
out = mus + np.stack([v + wet[0], v + wet[1]], 1)
# the mouse click in "one click"
i = int((S["connect"] + (next(x for x in TL["scenes"] if x["id"] == "connect")["p"][0][0] + 17) / 30) * SR); q = np.arange(int(.05 * SR)) / SR
for d, g in ((0, .06), (.075, .04)): out[i + int(d * SR):i + int(d * SR) + len(q)] += (g * np.exp(-q * 260) * np.sin(2 * np.pi * 2300 * q) + g * .8 * np.exp(-q * 700) * rng.normal(0, 1, len(q)))[:, None]
out *= 10 ** ((-15.5 - lufs([out[:, 0], out[:, 1]])) / 20)
pk = np.abs(out).max(1); g = np.minimum(1, .86 / np.maximum(pk, 1e-9)); g = uniform_filter1d(minimum_filter1d(g, int(.008 * SR)), int(.008 * SR)); out *= g[:, None]; out = np.clip(out, -.9, .9)
wavfile.write(ROOT / "public/audio/mix.wav", SR, (out * 32767).astype(np.int16))
speech = gate > .9
speech = e > .03
r = lambda x: 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
print(f"mix {n/SR:.1f}s  {lufs([out[:,0],out[:,1]]):.1f} LUFS  peak {20*np.log10(np.abs(out).max()):.1f} dBFS  voice over music during speech: {r(v[speech]) - r(mus[speech].mean(1)):.1f} dB")
