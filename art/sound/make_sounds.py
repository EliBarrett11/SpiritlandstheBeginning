"""Step 197: every sound of the world and of the music, worked out here from noise and sine waves: no recordings, nobody else's work.

  python art/sound/make_sounds.py [names...]      (needs numpy, scipy, soundfile; about half a minute)

Writes public/sound/*.mp3, mono (the game plays a bed twice, left and right, from two places in it, which makes it wide).
All files are equally loud; how loud each one plays is in src/ui/soundscape.ts. Beds need no seam: the game fades one
run into the next.
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt

OUT = Path(__file__).resolve().parents[2] / "public" / "sound"
SR = 44100
REF_DB = -26
BED_S = 26


def secs(d):
    return np.arange(int(d * SR)) / SR


def band(x, lo, hi, order=2):
    if lo and hi:
        s = butter(order, [lo, hi], "bandpass", fs=SR, output="sos")
    else:
        s = butter(order, lo or hi, "highpass" if lo else "lowpass", fs=SR, output="sos")
    return sosfilt(s, x)


def white(r, n):
    return r.standard_normal(n)


def pink(r, n):
    f = np.fft.rfft(r.standard_normal(n))
    f /= np.sqrt(np.maximum(np.arange(len(f)), 20))
    x = np.fft.irfft(f, n)
    return x / x.std()


def slow(r, d, every, lo, hi):
    """A smooth random curve with a new height about every `every` seconds."""
    t = secs(d)
    i = t / every
    a = np.floor(i).astype(int)
    f = i - a
    f = f * f * (3 - 2 * f)
    p = r.uniform(lo, hi, int(d / every) + 3)
    return p[a] * (1 - f) + p[a + 1] * f


def far(x, r, seconds, bright, wet, tail=None):
    """The air between the sound and the ear: soft echoes that die away."""
    n = int(SR * seconds)
    ir = band(white(r, n), 150, bright) * np.exp(-6.9 * np.arange(n) / n)
    ir /= np.sqrt((ir ** 2).sum())
    x = np.concatenate([x, np.zeros(int(SR * (seconds * 0.8 if tail is None else tail)))])
    return x * (1 - wet * 0.5) + fftconvolve(x, ir)[: len(x)] * wet


def put(mix, x, at, vol=1.0):
    i = int(at * SR)
    n = min(len(x), len(mix) - i)
    if n > 0:
        mix[i:i + n] += x[:n] * vol


# ---- beds

def breeze(r):
    g = slow(r, BED_S, 6, 0.3, 1)
    n = len(g)
    return band(pink(r, n), 60, 260) * (0.5 + 0.5 * g) * 0.6 + band(pink(r, n), 250, 900) * g ** 2 * slow(r, BED_S, 2.2, 0.6, 1) * 0.7


def gust(r):
    g = slow(r, BED_S, 3.2, 0.15, 1)
    n = len(g)
    x = band(pink(r, n), 70, 420) * (0.4 + 0.6 * g) + band(pink(r, n), 400, 1500) * g ** 2 * 0.9
    for f in (520, 760, 1130):  # it whistles a little over rock and grass
        x += band(white(r, n), f * 0.96, f * 1.04) * g ** 4 * slow(r, BED_S, 1.7, 0, 1) * 0.5
    return x


def leaves(r):
    # (No single leaves: Elliott heard them as a constant crackle.)
    g = slow(r, BED_S, 5, 0.15, 1) ** 1.4
    n = len(g)
    return (band(pink(r, n), 700, 2600) + band(white(r, n), 1500, 3800) * 0.12) * g * slow(r, BED_S, 1.1, 0.75, 1)


def sea(r):
    n = len(secs(BED_S))
    return band(pink(r, n), 60, 420) * slow(r, BED_S, 3.5, 0.55, 1) + band(white(r, n), 500, 2600) * slow(r, BED_S, 2.4, 0.2, 1) * 0.1


def bubbles(r, d, per_s, lo, hi):
    x = np.zeros(int(d * SR))
    for _ in range(int(per_s * d)):
        f, k = np.exp(r.uniform(np.log(lo), np.log(hi))), r.uniform(0.012, 0.05)
        t = secs(k * 4)
        put(x, np.sin(2 * np.pi * (f * t + f * r.uniform(1, 5) * t * t)) * np.exp(-t / k) * np.minimum(1, t / 0.002), r.uniform(0, d - 0.3), r.uniform(0.1, 1) ** 2)
    return x


def river(r):
    n = len(secs(BED_S))
    return band(pink(r, n), 200, 1100) * slow(r, BED_S, 1.2, 0.7, 1) * 0.5 + band(white(r, n), 1200, 4200) * slow(r, BED_S, 0.8, 0.5, 1) * 0.12 + bubbles(r, BED_S, 42, 350, 1500) * 0.55


def fall(r):
    n = len(secs(BED_S))
    return band(pink(r, n), 55, 700) * slow(r, BED_S, 1.5, 0.85, 1) + band(white(r, n), 700, 6000) * slow(r, BED_S, 0.6, 0.8, 1) * 0.3


def rain(r):
    n = len(secs(BED_S))
    x = band(white(r, n), 900, 8000) * slow(r, BED_S, 3, 0.8, 1) * 0.35
    for lo, hi, per_s, size in ((1800, 5200, 260, 0.5), (700, 1800, 45, 0.8)):  # drops on leaves, and on hides and wood
        for _ in range(int(per_s * BED_S)):
            t = secs(r.uniform(0.004, 0.016))
            put(x, np.sin(2 * np.pi * r.uniform(lo, hi) * t) * np.exp(-t * 5 / t[-1]), r.uniform(0, BED_S - 0.1), r.uniform(0.2, 1) ** 2 * size)
    return x


def fire(r):
    # A low, soft flutter, and now and then a small dull pop: no crackle.
    n = len(secs(BED_S))
    x = band(pink(r, n), 60, 300) * slow(r, BED_S, 0.3, 0.55, 1) + band(pink(r, n), 300, 900) * slow(r, BED_S, 0.22, 0.2, 0.6) * 0.35
    t = 0.5
    while t < BED_S - 0.3:
        u = secs(0.09)
        put(x, np.sin(2 * np.pi * r.uniform(260, 620) * u) * np.exp(-u / 0.018) * np.minimum(1, u / 0.003), t, r.uniform(0.1, 0.4))
        t += r.uniform(0.7, 2.8)
    return x


def crickets(r):
    t = secs(BED_S)
    x = np.zeros(len(t))
    for _ in range(9):
        f, rate, chirps, ph = r.uniform(3000, 4100), r.uniform(20, 28), r.uniform(0.35, 1.1), r.uniform(0, 1)
        call = band((((t * chirps + ph + 0.02 * np.sin(t * 0.7 + ph * 9)) % 1) < r.uniform(0.25, 0.5)).astype(float), None, 40)
        x += np.sin(2 * np.pi * f * t) * np.maximum(0, np.sin(2 * np.pi * rate * t)) ** 1.5 * call * slow(r, BED_S, 9, 0.2, 1) * r.uniform(0.2, 1) ** 1.5
    return far(x, r, 0.9, 6000, 0.4, 0)


def cicadas(r):
    t = secs(BED_S)
    x = np.zeros(len(t))
    for _ in range(5):
        f, rate = r.uniform(4200, 6400), r.uniform(70, 120)
        x += band(white(r, len(t)), f * 0.93, f * 1.07) * (0.55 + 0.45 * np.sin(2 * np.pi * rate * t)) * slow(r, BED_S, r.uniform(3, 6), 0, 1) ** 2 * r.uniform(0.3, 1)
    return far(x, r, 0.7, 6000, 0.35, 0)


# ---- now and then

def wave(r):
    d = r.uniform(7, 9)
    u = secs(d) / d
    n = len(u)
    env = np.where(u < 0.32, (u / 0.32) ** 2.2, np.exp(-4.2 * (u - 0.32))) * np.minimum(1, (1 - u) * 6)
    hiss = np.exp(-((u - 0.42) / 0.2) ** 2) + 0.4 * np.exp(-((u - 0.66) / 0.14) ** 2)
    return band(pink(r, n), 90, 600) * env + band(white(r, n), 900, 5200) * hiss * env * 0.24 + bubbles(r, d, 30, 900, 2600)[:n] * hiss * env * 0.12


def note(f0, f1, d, wob=0.0, rate=30, bend=0.0, rough=0.12):
    u = secs(d) / d
    f = f0 + (f1 - f0) * u + bend * np.sin(np.pi * u) + wob * np.sin(2 * np.pi * rate * u * d)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return (np.sin(ph) + rough * np.sin(2 * ph) + rough * 0.4 * np.sin(3 * ph)) * np.sin(np.pi * u) ** 1.2


def song(parts, r, room=1.6, bright=4500, wet=0.5):
    x = np.zeros(int((max(at + len(p) / SR for p, at in parts) + 0.05) * SR))
    for p, at in parts:
        put(x, p, at, r.uniform(0.75, 1))
    return far(x, r, room, bright, wet)


def songbird(r):
    """Eight kinds of singer, low and soft enough to live with; each file is another bird with another song."""
    kind = r.integers(8)
    k = r.uniform(0.8, 1.05)
    if kind == 0:
        return song([(note(2700 * k, r.uniform(2000, 2300) * k, 0.22), i * r.uniform(0.34, 0.42)) for i in range(r.integers(2, 4))], r, 2)
    if kind == 1:  # a soft trill
        return song([(note(2900 * k, 3150 * k, 0.07, 120, 30), i * 0.12) for i in range(r.integers(4, 8))], r, 2)
    if kind == 2:
        return song([(note(1700 * k, 1950 * k, 0.4, 20, 7), 0), (note(1950 * k, 1500 * k, 0.6, 20, 7), 0.5)], r, 2.2)
    if kind == 3:  # a dove
        return song([(note(520 * k, 560 * k, d, 6, 9, 30, 0.2), at) for d, at in ((0.22, 0), (0.6, 0.34), (0.4, 1.2), (0.4, 1.8))], r, 2, 2500)
    if kind == 4:  # two notes, up
        return song([(note(1500 * k, 1520 * k, 0.3), 0), (note(2000 * k, 2020 * k, 0.5), 0.38)], r, 2.4)
    if kind == 5:  # a thrush: a few clear notes, no two alike
        at = np.cumsum(r.uniform(0.25, 0.5, 5))
        return song([(note(*(r.uniform(1500, 2700, 2) * k), r.uniform(0.14, 0.32), bend=r.uniform(-150, 250)), t) for t in at], r, 2.6, 4000, 0.6)
    if kind == 6:  # one long falling whistle
        return song([(note(2400 * k, 1500 * k, 0.9, 12, 6), 0)], r, 2.6, 4000, 0.6)
    at = np.cumsum(r.uniform(0.12, 0.3, r.integers(5, 9)))
    return song([(note(*(r.uniform(1900, 3100, 2) * k), r.uniform(0.08, 0.18), bend=r.uniform(-200, 300)), t) for t in at], r, 2.2)


def junglebird(r):
    k = r.uniform(0.85, 1.15)
    if r.random() < 0.5:  # a rising whoop, over and over
        return song([(note(620 * k, (980 + 60 * i) * k, 0.24, bend=120, rough=0.3), i * 0.34) for i in range(r.integers(3, 6))], r, 2.2, 3500, 0.6)
    return song([(note(2600 * k, 1500 * k, 0.5, 60, 18, rough=0.2), 0), (note(1700 * k, 2500 * k, 0.3), 0.62)], r, 2.2, 4000, 0.6)


def gull(r):
    k, parts, t = r.uniform(0.9, 1.1), [], 0.0
    for i in range(r.integers(2, 5)):
        d = r.uniform(0.22, 0.42)
        parts.append((note(1150 * k, 820 * k, d, 35, 45, 330, 0.7), t))
        t += d + r.uniform(0.06, 0.16)
    return song(parts, r, 1.4, 4500, 0.5)


def hawk(r):
    return song([(note(2900 * r.uniform(0.95, 1.05), 1900, 1.1, 90, 60, 250, 0.45), 0)], r, 2.8, 4500, 0.65)


def owl(r):
    k = r.uniform(0.9, 1.1)
    return song([(note(330 * k, 315 * k, d, 4, 6, 18, 0.25), at) for d, at in ((0.32, 0), (0.16, 0.55), (0.16, 0.8), (0.75, 1.1))], r, 2.4, 2500, 0.6)


def frog(r):
    k, parts = r.uniform(0.8, 1.25), []
    for i in range(r.integers(2, 5)):
        t = secs(0.26)
        pulses = np.maximum(0, np.sin(2 * np.pi * 26 * k * t)) ** 3
        parts.append(((np.sin(2 * np.pi * 480 * k * t) + 0.5 * np.sin(2 * np.pi * 960 * k * t)) * pulses * np.sin(np.pi * t / t[-1]), i * r.uniform(0.42, 0.5)))
    return song(parts, r, 0.9, 3000, 0.35)


def thunder(r):
    d = r.uniform(7, 9)
    t = secs(d)
    n = len(t)
    roll = np.zeros(n)
    for _ in range(r.integers(7, 12)):
        a = r.exponential(1.3)
        roll += np.exp(-np.maximum(0, t - a) / r.uniform(0.35, 0.9)) * np.clip((t - a) / 0.07, 0, 1) * r.uniform(0.3, 1)
    x = band(pink(r, n), 28, 160) * roll + band(pink(r, n), 150, 700) * roll * np.exp(-t / 1.6) * 0.5
    return x * np.minimum(1, (d - t) / 2.5)


# ---- the music: thumb piano, balafon, hand drums, a shaker, humming voices and a wooden flute, in a bright five-note scale

def hz(note_):
    return 440 * 2 ** ((note_ - 69) / 12)


def tone(r, note_):
    d = 8.0
    t = secs(d)
    env = np.minimum(1, t / 1.6) * np.minimum(1, (d - t) / 4.5) ** 1.3
    x = np.zeros(len(t))
    for _ in range(3):
        at = np.arange(0, d + 3, 2.5)
        ph = 2 * np.pi * np.cumsum(hz(note_) * (1 + r.normal(0, 0.0014) + np.interp(t, at, r.normal(0, 0.0016, len(at))))) / SR + r.uniform(0, 6.28)
        swell = 0.75 + 0.25 * np.sin(2 * np.pi * t / r.uniform(7, 13) + r.uniform(0, 6.28))
        for k in range(1, 9):
            x += np.sin(k * ph) * swell * np.exp(-(k - 1) / (2.6 * (0.7 + 0.3 * np.sin(2 * np.pi * t / 17)))) / k ** 0.35
    return far(band(x * env, 45, 2600, 1), r, 2, 2400, 0.35, 1.2)


def flute(r, notes):
    d = sum(x[1] for x in notes)
    n = int(d * SR)
    pitch, env, at = np.full(n, float(notes[-1][0])), np.zeros(n), 0.0
    for m, sec in notes:
        i = int(at * SR)
        u = np.arange(min(int(sec * SR), n - i)) / SR
        pitch[i:i + len(u)] = m - 0.5 * np.exp(-u / 0.05)
        env[i:i + len(u)] = np.minimum(1, u / 0.12) * (0.8 + 0.2 * np.exp(-u / 0.8)) * np.clip((sec - u) / min(0.35, sec / 2), 0, 1) ** 0.8
        at += sec
    pad = 700
    pitch = np.convolve(np.pad(pitch, pad, "edge"), np.ones(2 * pad + 1) / (2 * pad + 1), "valid")
    t = np.arange(n) / SR
    vib = np.sin(2 * np.pi * 4.6 * t) * np.interp(t, [0, 0.8, 2.2], [0, 0, 1])
    f = hz(pitch + 0.13 * vib)
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) + 0.22 * np.sin(2 * ph) + 0.1 * np.sin(3 * ph) + 0.03 * np.sin(4 * ph)
    mid = float(np.median(f))
    breath = band(white(r, n), mid * 0.8, mid * 2.6) * 0.35 + band(white(r, n), 2000, 5000) * 0.05
    return far((x * (1 + 0.12 * vib) + breath) * env, r, 3, 3000, 0.5, 2)


FLUTES = [
    ((69, .9), (71, .5), (74, 2.6)), ((66, .6), (69, .6), (71, .6), (69, 2.6)), ((74, 1.1), (71, .5), (69, .6), (71, 2.4)), ((62, .6), (66, .6), (69, 2.8)),
    ((69, .5), (71, .5), (74, .9), (76, .5), (74, 2.4)), ((78, 1.2), (76, .5), (74, 2.6)), ((71, .6), (69, .6), (66, .7), (69, 2.6)), ((64, .6), (66, .6), (69, .6), (71, 2.5)),
    ((74, .5), (76, .5), (78, 2.6)), ((69, 1.4), (74, 2.6)), ((66, .5), (64, .5), (62, .7), (66, 2.4)), ((71, .7), (74, .7), (76, .5), (74, 2.4)),
]


def struck(r, freqs, decays, vols, d):
    t = secs(d)
    return sum(v * np.sin(2 * np.pi * f * t + r.uniform(0, 0.6)) * np.exp(-t / k) for f, k, v in zip(freqs, decays, vols)) * np.minimum(1, t / 0.002)


def kalimba(r, m):
    f = hz(m)
    x = struck(r, [f, f * 1.003, f * 2, f * 5.4], [0.85, 0.7, 0.3, 0.05], [1, 0.4, 0.14, 0.1], 2.6)
    return far(x + struck(r, [190], [0.03], [0.18], 2.6), r, 1.4, 3500, 0.32)


def balafon(r, m):
    f = hz(m)
    x = struck(r, [f, f * 3.98, f * 9.2], [0.42, 0.09, 0.03], [1, 0.22, 0.07], 1.6)
    return far(x + band(white(r, len(x)), 300, 1500) * np.exp(-secs(1.6) / 0.012) * 0.12, r, 1.2, 3000, 0.3)


def handdrum(r, low):
    t = secs(1.0)
    k = r.uniform(0.97, 1.03)
    if low:
        x = np.sin(2 * np.pi * (84 * k * t + 0.9 * (1 - np.exp(-t / 0.03)))) * np.exp(-t / 0.2)
        return far(x + band(white(r, len(t)), 150, 900) * np.exp(-t / 0.014) * 0.35, r, 1.3, 2200, 0.3)
    x = struck(r, [205 * k, 318 * k, 455 * k], [0.09, 0.06, 0.04], [1, 0.6, 0.35], 1.0)
    return far(x + band(white(r, len(t)), 500, 2600) * np.exp(-t / 0.012) * 0.35, r, 1.3, 2800, 0.3)


def shaker(r):
    t = secs(0.3)
    return far(band(white(r, len(t)), 2200, 5200) * np.minimum(1, t / 0.03) * np.exp(-np.maximum(0, t - 0.03) / 0.035), r, 0.8, 4500, 0.25)


def hum(r, m):
    """A few people humming one warm note, mouths half open."""
    d = 7.5
    t = secs(d)
    x = np.zeros(len(t))
    for _ in range(5):
        f = hz(m + r.normal(0, 0.06)) * (1 + 0.004 * np.sin(2 * np.pi * r.uniform(4.4, 5.4) * t + r.uniform(0, 6)))
        ph = 2 * np.pi * np.cumsum(f) / SR + r.uniform(0, 6)
        x += sum(np.sin(k * ph) / k ** 1.2 for k in range(1, 8))
    x = band(x, 160, 700) + band(x, 700, 1300) * 0.35
    return far(x * np.minimum(1, t / 1.6) * np.minimum(1, (d - t) / 2.6), r, 2.4, 2600, 0.4)


def level(x, struck=False):
    """The same loudness for every file (its louder quarter seconds; a struck note: its loudest), and no peak cut off hard."""
    n = SR // 4
    y = np.pad(x, (0, -len(x) % n)).reshape(-1, n)
    ref = np.percentile(np.sqrt((y ** 2).mean(axis=1)), 100 if struck else 85)
    x = x * 10 ** (REF_DB / 20) / ref
    over = np.abs(x) > 0.5
    x[over] = np.sign(x[over]) * (0.5 + 0.45 * np.tanh((np.abs(x[over]) - 0.5) / 0.45))
    edge = int(0.002 * SR)
    x[:edge] *= np.linspace(0, 1, edge)
    x[-edge * 6:] *= np.linspace(1, 0, edge * 6)
    return x


JOBS = {n: (f, 100 + i, ()) for i, (n, f) in enumerate((("breeze", breeze), ("gust", gust), ("leaves", leaves), ("sea", sea), ("river", river), ("fall", fall), ("rain", rain), ("fire", fire), ("crickets", crickets), ("cicadas", cicadas)))}
for name, f, count in (("wave", wave, 8), ("songbird", songbird, 18), ("junglebird", junglebird, 8), ("gull", gull, 3), ("hawk", hawk, 2), ("owl", owl, 2), ("frog", frog, 3), ("thunder", thunder, 3), ("shaker", shaker, 3)):
    JOBS.update({f"{name}{i + 1}": (f, 1000 + 37 * i + len(name), ()) for i in range(count)})
JOBS.update({f"tone{m}": (tone, 2000 + m, (m,)) for m in (50, 57, 62)})
JOBS.update({f"kalimba{m}": (kalimba, 2100 + m, (m,)) for m in (62, 67, 72, 77, 82)})
JOBS.update({f"balafon{m}": (balafon, 2200 + m, (m,)) for m in (43, 48, 53, 58, 63)})
JOBS.update({f"hum{m}": (hum, 2300 + m, (m,)) for m in (52, 57, 62, 67)})
JOBS.update({f"{n}{i + 1}": (handdrum, 2400 + 10 * low + i, (low,)) for n, low in (("doum", 1), ("tap", 0)) for i in range(3)})
JOBS.update({f"flute{i + 1}": (flute, 3000 + i, (n,)) for i, n in enumerate(FLUTES)})

STRUCK = ("kalimba", "balafon", "doum", "tap", "shaker")


def make(name):
    f, seed, args = JOBS[name]
    x = level(f(np.random.default_rng(seed), *args), name.startswith(STRUCK))
    file = OUT / f"{name}.mp3"
    sf.write(file, x.astype(np.float32), SR, format="MP3", bitrate_mode="VARIABLE", compression_level=0.55)
    return f"{name:12} {len(x) / SR:5.1f} s  peak {20 * np.log10(np.abs(x).max()):5.1f} dB  {file.stat().st_size // 1024} KB", file.stat().st_size


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(6) as pool:
        done = list(pool.map(make, sys.argv[1:] or JOBS))
    print("\n".join(d[0] for d in done), f"\n{len(done)} files, {sum(d[1] for d in done) / 1e6:.1f} MB")
