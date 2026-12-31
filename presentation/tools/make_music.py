"""Original score for the Arabic Lab film (numpy only, no samples, royalty-free).

Reads src/data/timeline.json (scene starts, written by build_timeline.py) so every
musical event lands on a cut. Mode: D Hijaz (D Eb F# G A Bb C) for the "question",
opening to D major pentatonic colour after the reveal.
Writes public/audio/music.wav (stereo, 48 kHz).
"""
import json, sys
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve, oaconvolve
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parents[1]
SR = 48000
rng = np.random.default_rng(7)
TL = json.loads((ROOT / "src/data/timeline.json").read_text(encoding="utf-8"))
FPS = TL["fps"]
DUR = TL["frames"] / FPS
N = int((DUR + 1) * SR)
S = {s["id"]: s["from"] / FPS for s in TL["scenes"]}
END = {s["id"]: (s["from"] + s["dur"]) / FPS for s in TL["scenes"]}
DROP = S["reveal"] + TL["revealHit"] / FPS     # the big hit
FIN = S["finale"]

dry = np.zeros((N, 2), np.float32)      # goes to the output as is
wet = np.zeros((N, 2), np.float32)      # feeds the hall reverb

NOTE = {"C": 0, "Db": 1, "D": 2, "Eb": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "Ab": 8, "A": 9, "Bb": 10, "B": 11}
def hz(n):
    name, octv = n[:-1], int(n[-1])
    return 440.0 * 2 ** ((NOTE[name] + 12 * (octv + 1) - 69) / 12)

def lp(x, f, o=2): return sosfilt(butter(o, min(f, SR * .45), "low", fs=SR, output="sos"), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x)
def bp(x, a, b, o=2): return sosfilt(butter(o, [a, b], "band", fs=SR, output="sos"), x)

def put(sig, t, gain=1.0, pan=0.0, send=0.3):
    i = int(t * SR)
    if i >= N or i < 0: return
    sig = np.asarray(sig, np.float32)
    n = min(len(sig), N - i)
    l, r = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
    st = np.stack([sig[:n] * l, sig[:n] * r], 1) * gain * 1.2
    dry[i:i + n] += st * (1 - send * .5)
    wet[i:i + n] += st * send

def adsr(n, a, r):
    e = np.ones(n, np.float32); a = max(1, int(a * SR)); r = max(1, int(r * SR))
    a = min(a, n // 2); r = min(r, n - a)
    e[:a] = np.sin(np.linspace(0, np.pi / 2, a)) ** 2
    e[-r:] *= np.cos(np.linspace(0, np.pi / 2, r)) ** 2
    return e

def pad(notes, t, dur, gain=.05, bright=900, a=1.6, r=2.4):
    """Warm string-like pad: detuned saws, gentle filter, slow vibrato."""
    n = int((dur + r) * SR); tt = np.arange(n) / SR
    for k, nt in enumerate(notes):
        f = hz(nt)
        for side in (-1, 1):
            x = np.zeros(n)
            for d in (-.0032, .0011, .0041):
                ph = 2 * np.pi * f * (1 + d * side) * tt + .012 * f / 5 * np.sin(2 * np.pi * 4.7 * tt + k) + rng.uniform(0, 6)
                for h in range(1, 9):
                    x += np.sin(h * ph) / h ** 1.25
            x = lp(x, bright + 60 * k)
            put(x * adsr(n, a, r), t, gain / len(notes) ** .5, side * .65, .55)

def pluck(nt, t, gain=.3, dur=2.2, pan=0.0, bright=.5, send=.4, slide=0.0):
    """Oud: Karplus-Strong double course + body resonance."""
    f = hz(nt); n = int(dur * SR); out = np.zeros(n)
    for det, g in ((1.0, 1.0), (1.0035, .7)):
        p = SR / (f * det); L = int(p); fr = p - L
        buf = lp(rng.uniform(-1, 1, L + 1), 1800 + 5200 * bright, 1)
        # one-period block recursion (vectorised per period)
        y = np.zeros(n + L + 2); y[:L + 1] = buf
        i = L + 1
        damp = .4965 + .0025 * min(1, 110 / f)
        while i < len(y):
            m = min(L, len(y) - i)
            seg = y[i - L - 1:i - L - 1 + m + 1] if i - L - 1 >= 0 else y[:m + 1]
            a_, b_ = seg[:m], seg[1:m + 1]
            y[i:i + m] = damp * 2 * (a_ * (.5 + fr * 0) + b_ * .5)
            i += m
        out += g * y[:n]
    body = bp(out, 90, 260) * .7 + bp(out, 380, 800) * .35
    att = bp(rng.normal(0, 1, n), 1500, 4000) * np.exp(-np.arange(n) / (SR * .006)) * .25
    s = out * .75 + body + att
    s *= np.exp(-np.arange(n) / (SR * dur * .42)); s[-400:] *= np.linspace(1, 0, 400)
    put(s / (np.abs(s).max() + 1e-9), t, gain, pan, send)

def frame_drum(t, kind="dum", gain=.5, pan=0.0):
    n = int(.7 * SR); tt = np.arange(n) / SR
    if kind == "dum":
        f = 62 + 46 * np.exp(-tt * 26)
        s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 7.5) + .18 * lp(rng.normal(0, 1, n), 900) * np.exp(-tt * 60)
    elif kind == "tek":
        s = (np.sin(2 * np.pi * 410 * tt) * .5 + np.sin(2 * np.pi * 655 * tt) * .3) * np.exp(-tt * 42) + bp(rng.normal(0, 1, n), 1800, 7000) * np.exp(-tt * 60) * .8
    else:  # shaker / riq jingles
        s = hp(rng.normal(0, 1, n), 6500) * np.exp(-tt * 38) * .6
    put(s, t, gain, pan, .22 if kind != "dum" else .12)

def impact(t, gain=1.0, size=3.5):
    n = int(size * SR); tt = np.arange(n) / SR
    f = 34 + 60 * np.exp(-tt * 9)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 1.5)
    s += lp(rng.normal(0, 1, n), 420) * np.exp(-tt * 5) * .5 + bp(rng.normal(0, 1, n), 700, 5000) * np.exp(-tt * 14) * .12
    put(np.tanh(s * 1.5), t, gain * .55, 0, .35)

def riser(t_end, dur, gain=.2):
    n = int(dur * SR); x = np.linspace(0, 1, n); nz = rng.normal(0, 1, n); out = np.zeros(n)
    edges = [(0, 700), (700, 1800), (1800, 4200), (4200, 9500)]
    for k, (a, b) in enumerate(edges):
        w = np.clip(1 - np.abs(x * 3.6 - k - .3) / 1.5, 0, 1)
        out += (lp(nz, b) if a == 0 else bp(nz, a, b)) * w
    tone = np.sin(2 * np.pi * np.cumsum(hz("D3") * 2 ** (x * 1.0)) / SR) * .35
    env = x ** 2.6; env[-int(.02 * SR):] *= np.linspace(1, 0, int(.02 * SR))
    put((out + tone) * env, t_end - dur, gain, 0, .4)

def whoosh(t, dur=.9, gain=.12, d=1):
    n = int(dur * SR); x = np.linspace(0, 1, n); nz = rng.normal(0, 1, n)
    env = np.sin(np.pi * x ** .75) ** 2
    s = bp(nz, 300, 1400) * (1 - x) + bp(nz, 1400, 6000) * x * .6
    i = int((t - dur * .5) * SR)
    if i < 0: return
    n = min(n, N - i); p = (x[:n] * 2 - 1) * .8 * d
    st = np.stack([s[:n] * env[:n] * np.sqrt((1 - p) / 2), s[:n] * env[:n] * np.sqrt((1 + p) / 2)], 1) * gain
    dry[i:i + n] += st; wet[i:i + n] += st * .4

def bell(nt, t, gain=.08, pan=0.0, dur=3.0):
    f = hz(nt); n = int(dur * SR); tt = np.arange(n) / SR
    s = sum(g * np.sin(2 * np.pi * f * m * tt) * np.exp(-tt * k) for m, g, k in ((1, 1, 1.6), (2.0, .45, 2.6), (3.01, .22, 4.2), (5.4, .1, 8)))
    put(s * np.minimum(1, tt * 400), t, gain, pan, .6)

def sub(nt, t, dur, gain=.12):
    n = int(dur * SR); tt = np.arange(n) / SR; f = hz(nt)
    put((np.sin(2 * np.pi * f * tt) + .25 * np.sin(4 * np.pi * f * tt)) * adsr(n, .05, .25), t, gain, 0, .02)

# ------------------------------------------------------------------ ACT 1: the question
pad(["D2", "A2", "D3"], 0, S["problem"] + 1, .055, 420, 3.5, 3)
pad(["D4", "A4"], 3, S["problem"] - 2, .012, 1300, 3, 3)
# free oud taqsim in Hijaz, leaving holes for the voice
taqsim = [(.6, "D3", .30), (1.5, "Eb3", .22), (1.85, "D3", .20), (3.2, "F#3", .26), (3.65, "G3", .22), (4.0, "F#3", .2), (4.35, "Eb3", .2), (4.8, "D3", .28),
          (6.6, "A3", .26), (7.1, "Bb3", .2), (7.45, "A3", .2), (7.8, "G3", .2), (8.3, "F#3", .24), (9.6, "Eb3", .2), (10.0, "D3", .28), (10.0, "D2", .24)]
for t, nt, g in taqsim:
    if t < S["problem"] - .3: pluck(nt, t, g * .8, 2.8, rng.uniform(-.25, .25), .45, .55)
p0, p1 = S["problem"], DROP
pad(["D2", "Bb2", "D3", "G3"], p0, (p1 - p0) * .5, .055, 520, 1.2, 1.5)
pad(["Eb2", "Bb2", "Eb3", "G3"], p0 + (p1 - p0) * .5, (p1 - p0) * .5 - .7, .06, 640, 1.2, .5)
t = p0; k = 0
while t < p1 - .8:                                   # heartbeat, tightening
    x = (t - p0) / (p1 - p0)
    frame_drum(t, "dum", .22 + .28 * x); frame_drum(t + .24, "dum", .12 + .16 * x)
    t += 1.35 - .5 * x; k += 1
riser(DROP, 4.2, .20)

# ------------------------------------------------------------------ ACT 2: the lab (maqsum groove)
impact(DROP, 1.0, 4.5)
for i, nt in enumerate(["D4", "F#4", "A4", "D5"]): bell(nt, DROP + i * .09, .07, -.4 + i * .27, 4)
BPM = 92; B = 60 / BPM; BAR = 4 * B
prog = [("D2", ["D3", "A3", "D4", "F#4"]), ("G1", ["D3", "G3", "Bb3", "D4"]), ("C2", ["E3", "G3", "C4", "E4"]), ("D2", ["D3", "F#3", "A3", "D4"])]
riffs = [
    [(0, "D3"), (1, "A3"), (1.5, "Bb3"), (2, "A3"), (2.5, "G3"), (3, "F#3"), (3.5, "G3")],
    [(0, "G3"), (.75, "Bb3"), (1.5, "A3"), (2, "G3"), (3, "D3"), (3.5, "Eb3")],
    [(0, "E3"), (1, "G3"), (1.5, "C4"), (2, "Bb3"), (2.5, "A3"), (3, "G3")],
    [(0, "F#3"), (.5, "G3"), (1, "A3"), (2, "D4"), (3, "A3"), (3.5, "F#3")]]
level = {"reveal": .55, "dashboard": .8, "connect": .75, "broadcast": 1.0, "studio": .55, "grading": .7, "languages": .85, "trust": .6}
def scene_at(t):
    cur = "reveal"
    for s in TL["scenes"]:
        if t >= s["from"] / FPS - .05: cur = s["id"]
    return cur
t = DROP; bar = 0
while t < FIN - .2:
    sc = scene_at(t + .01); L = level.get(sc, .7); root, chord = prog[bar % 4]
    d = min(BAR, FIN - t)
    pad(chord, t, d, .052 + .012 * L, 700 + 900 * L, .5, 1.1)
    sub(root if root != "G1" else "G2", t, d * .96, .10)
    first = bar == 0
    if not first and sc != "reveal":
        for b, kd, g in ((0, "dum", .42), (.5, "tek", .10), (1.5, "tek", .13), (2, "dum", .32), (3, "tek", .14)):
            if t + b * B < FIN - .1: frame_drum(t + b * B, kd, g * L, .0 if kd == "dum" else .25)
        if L >= .7:
            for e in range(8):
                if t + e * B / 2 < FIN - .1: frame_drum(t + e * B / 2 + .006 * rng.uniform(), "riq", (.055 if e % 2 else .03) * L, -.35)
    if not first:
        for b, nt in riffs[bar % 4]:
            if t + b * B < FIN - .1:
                pluck(nt, t + b * B, (.17 if sc != "studio" else .11) * (.85 + .25 * (b == 0)), 1.5, rng.uniform(-.35, -.05), .5, .35)
                if L >= 1: pluck(nt[:-1] + str(int(nt[-1]) + 1), t + b * B, .06, 1.2, .4, .7, .5)
    if L >= .8 and bar % 2 == 0: bell(chord[-1][:-1] + "5", t, .022, .5)
    t += BAR; bar += 1
for s in TL["scenes"]:
    if s["id"] in ("problem", "dashboard", "connect", "broadcast", "studio", "grading", "languages", "trust", "finale"):
        whoosh(s["from"] / FPS, .95, .11, 1 if TL["scenes"].index(s) % 2 else -1)
impact(S["broadcast"] + .1, .35, 2.5)

# ------------------------------------------------------------------ ACT 3: resolution
flash = FIN + TL["finaleHit"] / FPS
riser(flash, min(3.5, flash - FIN + .5), .13)
pad(["D2", "A2", "D3", "F#3", "A3"], FIN, flash - FIN, .075, 700, 1.2, 1.6)
for i, nt in enumerate(["D3", "F#3", "A3", "Bb3", "A3", "F#3", "G3", "F#3", "Eb3"]):
    tt = FIN + .4 + i * (flash - FIN - .8) / 9
    pluck(nt, tt, .2, 2.4, rng.uniform(-.2, .2), .45, .5)
impact(flash, .85, 5)
pad(["D2", "A2", "D3", "A3", "D4", "F#4"], flash, max(1.5, DUR - flash - 3.2), .10, 1500, .15, 3)
for i, nt in enumerate(["D4", "A4", "D5", "F#5", "A5"]): bell(nt, flash + i * .11, .06, -.5 + i * .25, 4.5)
pluck("D2", flash, .34, 4, 0, .5, .5); pluck("D3", flash + .02, .28, 4, .1, .5, .5)

# ------------------------------------------------------------------ hall + master
ir_n = int(2.8 * SR); tt = np.arange(ir_n) / SR
out = dry.astype(np.float64)
for c in range(2):
    ir = rng.normal(0, 1, ir_n) * np.exp(-tt * 2.5) * np.minimum(1, tt / .018)
    ir = lp(hp(ir, 180), 5200); ir /= np.sqrt((ir ** 2).sum())
    out[:, c] += oaconvolve(wet[:, c], ir)[:N] * .55
out = np.stack([hp(out[:, c], 28) for c in range(2)], 1)[: int(DUR * SR)]
fo = int(2.2 * SR); out[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo))[:, None] ** 1.5
out = np.tanh(out / np.percentile(np.abs(out), 99.9) * .85) * .8
(ROOT / "public/audio").mkdir(parents=True, exist_ok=True)
wavfile.write(ROOT / "public/audio/music.wav", SR, (out * 32767).astype(np.int16))
print("music", round(DUR, 2), "s  drop", round(DROP, 2), " flash", round(flash, 2), " peak", round(np.abs(out).max(), 3))
