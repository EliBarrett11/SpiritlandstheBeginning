"""Steps 197 and 198: every sound of the world, of the music and of what people do, worked out here from noise and sine waves: no recordings, nobody else's work.

  python art/sound/make_sounds.py [names...]      (needs numpy, scipy, soundfile; about half a minute)

Writes public/sound/*.mp3, mono (the game plays a bed twice, left and right, from two places in it, which makes it wide).
All files are equally loud; how loud each one plays is in src/ui/soundscape.ts. Beds need no seam: the game fades one
run into the next.
"""
import sys
import zlib
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, fftconvolve, sosfilt

from clear_sounds import sounds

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
    """Step 223 (Elliott: "softer and better quality"): a soft curtain far off, a patter close by, and now and then a fat
    drop from a leaf or on a hide. It was a bright hiss with hundreds of tiny tones in it, like frying; no tones now.
    """
    n = len(secs(BED_S))
    # The curtain: dark noise that breathes, the treble of it only a haze.
    x = band(pink(r, n), 180, 1500, 1) * slow(r, BED_S, 2.5, 0.82, 1)[:n] * 0.55 + band(white(r, n), 1500, 4200, 1) * slow(r, BED_S, 1.7, 0.7, 1)[:n] * 0.07

    def patter(lo, hi, k, per_s, size, kinds=14):
        """Drops of many kinds, each a breath of noise with a soft edge, falling at random."""
        y = np.zeros(n)
        for _ in range(kinds):
            f = np.exp(r.uniform(np.log(lo), np.log(hi)))
            t = secs(0.12)
            drop = band(white(r, len(t) + 2000), f * 0.6, f * 1.6)[2000:] * np.minimum(1, t / 0.0025) * np.exp(-t / (k * r.uniform(0.6, 1.5)))
            drop /= np.sqrt((drop ** 2).sum())
            at = np.zeros(n)
            m = int(per_s * BED_S / kinds)
            at[r.integers(0, n, m)] = np.minimum(4, r.lognormal(-0.6, 0.75, m))  # (most are faint)
            y += fftconvolve(at, drop)[:n]
        return y * size

    x += patter(900, 2800, 0.006, 420, 1.5) + patter(380, 1000, 0.011, 70, 2.6) + patter(170, 380, 0.02, 5, 4.5)
    # (The air rounds it off.)
    room = band(white(r, int(0.35 * SR)), 150, 2600) * np.exp(-secs(0.35) / 0.07)
    room /= np.sqrt((room ** 2).sum())
    return band(x + fftconvolve(x, room)[:n] * 0.45, 0, 5200, 1)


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


# ---- step 198: what people do and what happens (src/ui/effects.ts)

def ring(r, freqs, decays, d, vols=None):
    """Something struck: its own tones dying away."""
    t = secs(d)
    x = np.zeros(len(t))
    for i, (f, k) in enumerate(zip(freqs, decays)):
        x += np.sin(2 * np.pi * f * t + r.uniform(0, 1)) * np.exp(-t / k) * (vols[i] if vols else 1 / (i + 1))
    return x * np.minimum(1, t / 0.0008)


def tick(r, lo, hi, k, d=0.4):
    t = secs(d)
    return band(white(r, len(t)), lo, hi) * np.exp(-t / k) * np.minimum(1, t / 0.0005)


def swish(r, d, lo, hi, peak=0.5, sharp=2):
    """Something going by: noise that rises in pitch and falls again."""
    u = secs(d) / d
    n = len(u)
    env = np.where(u < peak, (u / peak) ** sharp, ((1 - u) / (1 - peak)) ** sharp)
    return band(pink(r, n), lo, (lo + hi) / 2) * env + band(white(r, n), (lo + hi) / 2, hi) * env ** 2 * 0.4


def add(*parts):
    """Sounds laid together: (sound, when, how loud)."""
    x = np.zeros(int(max(at * SR + len(p) for p, at, _ in parts)) + 1)
    for p, at, v in parts:
        put(x, p, at, v)
    return x


def crumble(r, d, per_s, lo, hi, fade=1.0):
    """Many small knocks, fewer and fewer."""
    x = np.zeros(int(d * SR))
    for _ in range(int(per_s * d)):
        at = d * r.random() ** (1 + fade)
        put(x, ring(r, np.exp(r.uniform(np.log(lo), np.log(hi), 2)), r.uniform(0.01, 0.05, 2), 0.2) + tick(r, lo, hi * 3, 0.008, 0.2) * 0.4, min(at, d - 0.2), r.uniform(0.1, 1) ** 2)
    return x


def chop(r):
    k = r.uniform(0.9, 1.12)
    return far(ring(r, [210 * k, 390 * k, 640 * k, 1150 * k], [0.06, 0.05, 0.03, 0.018], 0.35, [1, 0.8, 0.5, 0.35]) + tick(r, 900, 5000, 0.012) [: int(0.35 * SR)] * 0.9, r, 0.7, 3500, 0.3)


def hammer(r):
    k = r.uniform(0.88, 1.15)
    return far(ring(r, [330 * k, 545 * k, 910 * k], [0.05, 0.035, 0.02], 0.3, [1, 0.7, 0.4]) + tick(r, 600, 3000, 0.008)[: int(0.3 * SR)] * 0.5, r, 0.6, 3200, 0.28)


def dig(r):
    return far(add((ring(r, [r.uniform(80, 100)], [0.05], 0.3), 0, 0.7), (tick(r, 400, 2600, 0.05), 0, 0.9), (crumble(r, 0.4, 40, 500, 1600), 0.05, 0.12)), r, 0.4, 2500, 0.2)


def timber(r):
    # (As felling.ts draws it: half a second of creaking, a second and a half of falling, then the ground.)
    d = 2.0
    t = secs(d)
    x = np.zeros(int(4.2 * SR))
    at = 0.0
    while at < 0.95:
        put(x, ring(r, [r.uniform(240, 420), r.uniform(600, 900)], [0.02, 0.012], 0.12), at, r.uniform(0.2, 0.7))
        at += r.uniform(0.015, 0.07)
    put(x, tick(r, 500, 4500, 0.05), 0.5, 1.0)
    put(x, band(white(r, len(t)), 700, 5000) * np.clip((t - 0.5) / 1.5, 0, 1) ** 2.2, 0, 0.55)
    put(x, ring(r, [48, 74, 118], [0.35, 0.22, 0.12], 1.4), 2.0, 2.6)
    put(x, band(white(r, SR), 400, 5000) * np.exp(-secs(1) / 0.22), 2.0, 0.9)
    put(x, crumble(r, 1.4, 35, 300, 1500), 2.05, 0.7)
    return far(x, r, 1.6, 2500, 0.35)


def step(r):
    return add((tick(r, 90, 500, 0.03, 0.18), 0, 1), (tick(r, 1200, 4500, 0.025, 0.18), 0.015, 0.25))


def wade(r):
    return add((swish(r, 0.4, 300, 2600, 0.25), 0, 1), (bubbles(r, 0.5, 45, 500, 1800), 0, 0.5))


def cut(r):
    k = r.uniform(0.9, 1.1)
    return far(add((swish(r, 0.16, 900, 5000, 0.8, 2), 0, 0.5), (tick(r, 300, 2600, 0.03), 0.13, 1.1), (ring(r, [95 * k, 160 * k], [0.05, 0.04], 0.3), 0.13, 0.9),
                   (ring(r, [1850 * k, 2740 * k, 4100 * k], [0.09, 0.06, 0.04], 0.35), 0.13, 0.16)), r, 0.6, 3500, 0.22)


def thump(r):
    k = r.uniform(0.85, 1.15)
    return far(add((swish(r, 0.12, 300, 1600, 0.8), 0, 0.35), (ring(r, [82 * k, 160 * k, 330 * k], [0.05, 0.05, 0.035], 0.35, [0.7, 0.8, 0.6]), 0.1, 1.2), (tick(r, 400, 2600, 0.02), 0.1, 1.5)), r, 0.5, 2500, 0.2)


def shield(r):
    k = r.uniform(0.9, 1.12)
    return far(add((ring(r, [175 * k, 290 * k, 470 * k, 820 * k], [0.12, 0.09, 0.06, 0.03], 0.5, [1, 0.8, 0.6, 0.4]), 0, 1), (tick(r, 800, 5000, 0.01), 0, 0.8)), r, 0.8, 3500, 0.3)


def hew(r):
    return far(add((chop(r), 0, 1), (crumble(r, 0.5, 40, 300, 1400), 0.03, 0.5)), r, 0.6, 3000, 0.2)


def body(r):
    return far(add((ring(r, [68, 125, 260], [0.06, 0.05, 0.03], 0.4), 0, 1), (tick(r, 300, 2200, 0.045), 0, 1.1), (tick(r, 200, 1500, 0.06), 0.11, 0.35)), r, 0.4, 2000, 0.2)


def splash(r):
    return far(add((swish(r, 0.9, 250, 4500, 0.08, 1.8), 0, 1), (ring(r, [90], [0.08], 0.3), 0, 0.6), (bubbles(r, 1.3, 60, 350, 1700), 0.1, 0.7)), r, 0.9, 3500, 0.3)


def hurl(r):
    t = secs(0.8)
    roar_ = band(pink(r, len(t)), 90, 700) * (0.7 + 0.3 * np.sin(2 * np.pi * 23 * t)) * np.minimum(1, t / 0.05) * np.exp(-t / 0.3)
    return far(add((roar_, 0, 1), (swish(r, 0.5, 500, 3500, 0.3), 0, 0.5)), r, 0.7, 2500, 0.25)


def blast(r):
    t = secs(1.6)
    n = len(t)
    boom = np.sin(2 * np.pi * (45 * t + 2.2 * (1 - np.exp(-t / 0.05)))) * np.exp(-t / 0.28)
    return far(boom * 1.3 + band(pink(r, n), 60, 900) * np.exp(-t / 0.22) + band(white(r, n), 900, 5000) * np.exp(-t / 0.07) * 0.5 + crumble(r, 1.6, 30, 400, 2500) * 0.25, r, 1.6, 1800, 0.35)


def raised(r):
    # The last pegs driven home, then the people's low drum and a call on the horn.
    return far(add((hammer(r), 0, 0.7), (hammer(r), 0.22, 0.8), (drumhit(r, 70), 0.55, 1), (drumhit(r, 70), 0.85, 0.8), (horn(r, [(50, 0.5), (57, 1.1)]), 0.9, 0.6)), r, 1.6, 2500, 0.35)


def collapse(r):
    return far(add((crumble(r, 0.5, 60, 200, 900, 0), 0, 0.5), (ring(r, [42, 66, 104], [0.5, 0.3, 0.16], 1.8), 0.4, 1.8), (band(pink(r, 2 * SR), 60, 1400) * np.exp(-secs(2) / 0.5), 0.4, 0.8), (crumble(r, 2.4, 45, 180, 1300), 0.4, 1)), r, 1.6, 2200, 0.35)


def alight(r):
    t = secs(1.8)
    return far(band(pink(r, len(t)), 70, 900) * np.minimum(1, t / 0.35) ** 2 * np.exp(-np.maximum(0, t - 0.35) / 0.5) + crumble(r, 1.8, 30, 900, 4000, 0) * 0.35, r, 0.9, 2500, 0.25)


def voices(r, notes, d, low, bright):
    """Many throats on one breath: a low hum with the mouth slowly opened."""
    t = secs(d)
    x = np.zeros(len(t))
    for m in notes:
        for _ in range(4):
            f = hz(m + r.normal(0, 0.09)) * (1 + 0.006 * np.sin(2 * np.pi * r.uniform(4.2, 5.6) * t + r.uniform(0, 6)))
            ph = 2 * np.pi * np.cumsum(f) / SR + r.uniform(0, 6)
            x += sum(np.sin(k * ph) / k for k in range(1, 9))
    open_ = np.sin(np.pi * np.minimum(1, t / d))
    return band(x, low, low * 2.2) * 0.8 + band(x, bright * 0.8, bright * 1.25) * open_ * 0.6


def call(r):
    d = 1.5
    t = secs(d)
    env = np.minimum(1, t / 0.12) * np.minimum(1, (d - t) / 0.6)
    a, b = (50, 57) if r.random() < 0.5 else (53, 60)
    rise = band(white(r, len(t)), 1500, 5000) * (t / d) ** 2 * np.minimum(1, (d - t) / 0.3)
    return far(voices(r, (a, b), d, 180, 900) * env * 0.12 + rise * 0.25, r, 2.2, 3000, 0.45)


def grains(r, d, per_s, lo, hi, fade=1.0):
    """Earth and stones falling: many small dull knocks with no note in them, fewer and fewer."""
    x = np.zeros(int(d * SR))
    for _ in range(int(per_s * d)):
        at, f = d * r.random() ** (1 + fade), np.exp(r.uniform(np.log(lo), np.log(hi)))
        put(x, tick(r, f * 0.6, f * 1.9, r.uniform(0.006, 0.03), 0.16) * 1.6 + tick(r, lo * 2, hi * 3, 0.006, 0.16) * 0.4, min(at, d - 0.17), r.uniform(0.1, 1) ** 2)
    return x


def thud(r, f=60, k=0.12):
    """A heavy blow on the ground: the air pushed out, with no note after it."""
    t = secs(1.2)
    n = len(t)
    return np.sin(2 * np.pi * (f * t + 1.8 * (1 - np.exp(-t / 0.03)))) * np.exp(-t / k) + band(pink(r, n), 28, 260) * np.exp(-t / (1.4 * k)) * 1.5 + tick(r, 250, 1800, 0.012, 1.2) * 0.4


def earth(r):
    d = 6.6
    t = secs(d)
    n = len(t)
    env = np.minimum(1, t / 0.5) * np.minimum(1, (d - t) / 1.8)
    shake = 0.55 + 0.45 * np.abs(slow(r, d, 0.09, -1, 1))[:n]
    return far((band(pink(r, n), 24, 130) * 1.3 + band(pink(r, n), 120, 650) * 0.4) * env * shake + grains(r, d, 22, 120, 900, 0.3) * 0.9, r, 1.5, 1500, 0.3, 0.4)


def bedded(r):
    # The levelled land coming to rest: one deep soft thud, a breath of dust after it, a few crumbs.
    k = r.uniform(0.95, 1.06)
    t = secs(2.2)
    sigh = band(pink(r, len(t)), 120, 900) * np.minimum(1, t / 0.12) * np.exp(-t / 0.55)
    return far(add((thud(r, 40 * k, 0.24), 0, 1.7), (band(pink(r, SR), 30, 220) * np.exp(-secs(1.0) / 0.16), 0, 1.2), (sigh, 0.05, 0.5), (grains(r, 1.4, 14, 160, 900), 0.12, 0.35)), r, 1.8, 1400, 0.32)


def grind(r):
    # Great slabs hauled up out of the earth: stone dragging on stone, a deep groan under it, each block knocking home.
    d = 5.6
    t = secs(d)
    n = len(t)
    env = np.minimum(1, t / 0.25) * np.minimum(1, (d - t) / 0.9)
    # (It catches and slips: a rough, uneven rasp.)
    slip = np.clip(slow(r, d, 0.045, -0.5, 1)[:n], 0, 1) ** 1.4 * (0.6 + 0.4 * np.abs(slow(r, d, 0.4, -1, 1))[:n])
    drag = band(pink(r, n), 90, 520) * 1.5 + band(pink(r, n), 520, 1900) * 0.5
    f = 44 + 5 * slow(r, d, 0.5, -1, 1)[:n]
    ph = 2 * np.pi * np.cumsum(f) / SR
    groan = (np.sin(ph) + 0.5 * np.sin(2.02 * ph) + 0.3 * np.sin(3.4 * ph)) * 0.35
    knocks = []
    at = 0.9
    while at < d - 0.7:
        k = r.uniform(0.8, 1.25)
        knocks.append((thud(r, 60 * k, 0.06), at, r.uniform(0.7, 1.25)))
        knocks.append((tick(r, 250, 2200, 0.05), at, r.uniform(0.3, 0.6)))
        at += r.uniform(0.2, 0.42)
    return far(add((drag * slip * env, 0, 1.1), (band(pink(r, n), 26, 110) * env, 0, 1.1), (groan * env, 0, 0.8), (grains(r, d, 26, 200, 1500, 0.3) * env, 0, 0.6), *knocks), r, 1.4, 2000, 0.3, 0.3)


def slam(r):
    # The last slab falls into its place: a huge flat blow, the ground ringing under it, rubble after.
    k = r.uniform(0.94, 1.05)
    t = secs(2.6)
    n = len(t)
    drop = np.sin(2 * np.pi * (34 * k * t + 3.0 * (1 - np.exp(-t / 0.045)))) * np.exp(-t / 0.55)
    crack_ = band(white(r, n), 350, 3200) * np.exp(-t / 0.035)
    return far(add((drop, 0, 1.9), (thud(r, 50 * k, 0.2), 0, 1.2), (band(pink(r, n), 40, 500) * np.exp(-t / 0.2), 0, 1.4), (crack_, 0, 0.7), (grains(r, 2.0, 30, 180, 1400), 0.1, 0.55)), r, 2.0, 1900, 0.35)


def wings(r):
    # A great soft bird goes over: slow feathered beats, a breath of air and a shimmer round it.
    d = 3.6
    t = secs(d)
    parts = [(band(pink(r, len(t)), 500, 3000) * np.sin(np.pi * t / d) ** 2, 0, 0.12)]
    at = 0.05
    k = 0
    while at < d - 0.6:
        v = 0.65 + 0.35 * np.sin(np.pi * at / d)
        parts.append((swish(r, 0.34, 130, 900, 0.42, 1.6), at, 1.5 * v))
        parts.append((swish(r, 0.26, 700, 3200, 0.5, 2.2), at + 0.06, 0.35 * v))
        at += r.uniform(0.43, 0.49)
        k += 1
    for i, m in enumerate((86, 81, 89, 84, 93)):
        parts.append((ring(r, [hz(m), hz(m) * 2.76], [0.6, 0.2], 1.4, [1, 0.2]), 0.2 + i * r.uniform(0.5, 0.62), 0.07))
    return far(add(*parts), r, 2.2, 3600, 0.4)


def choir(r):
    # Many low voices humming together, a drum beating under them like a heart.
    d = 5.2
    t = secs(d)
    env = np.minimum(1, t / 0.9) * np.minimum(1, (d - t) / 1.8)
    hum = voices(r, (45, 52, 57, 57, 64), d, 180, 700)[: len(t)] * env
    high = voices(r, (69, 72), d, 300, 1200)[: len(t)] * np.minimum(1, np.maximum(0, t - 1.2) / 1.5) * np.minimum(1, (d - t) / 1.6)
    parts = [(hum, 0, 0.16), (high, 0, 0.05), (swish(r, 0.9, 200, 2600, 0.2, 1.5), 0, 0.5)]
    for i in range(4):
        parts.append((skin(r, 50, 0.6), 0.25 + i * 1.05, 0.55))
        parts.append((skin(r, 45, 0.6), 0.55 + i * 1.05, 0.34))
    return far(add(*parts), r, 3.4, 2600, 0.5)


def join(r):
    # They stand up as one of the tribe: a warm chord opening upwards.
    d = 2.9
    t = secs(d)
    parts = []
    for i, m in enumerate((57, 64, 69, 73, 76)):
        n = t[: int((d - i * 0.13) * SR)]
        parts.append((voices(r, (m,), n[-1] + 1 / SR, 250, 1500)[: len(n)] * np.minimum(1, n / 0.25) * np.minimum(1, np.maximum(0, n[-1] - n) / 1.6), i * 0.13, 0.12))
        parts.append((swish(r, 0.6, 900 + 350 * i, 3200 + 700 * i, 0.3, 1.8), i * 0.13, 0.12))
    parts.append((swish(r, 0.7, 500, 3500, 0.35, 1.8), 0, 0.3))
    return far(add(*parts), r, 2.8, 4200, 0.5)


def water(r):
    d = 4.5
    t = secs(d)
    n = len(t)
    env = np.minimum(1, t / 0.6) ** 1.5 * np.exp(-np.maximum(0, t - 0.8) / 1.3)
    return far((band(pink(r, n), 50, 700) + band(white(r, n), 700, 5000) * 0.25) * env + bubbles(r, d, 60, 250, 1400) * env * 0.6, r, 1.4, 3000, 0.3, 0.6)


def twister(r):
    # Whirlwind going on: a low roar that turns, breath over it, sand hissing round and things knocking about in it.
    d = 7.0
    t = secs(d)
    n = len(t)
    phase = 2 * np.pi * (0.62 * t + 0.12 * np.sin(1.7 * t + r.uniform(0, 6)))
    turn, near = 0.62 + 0.38 * np.sin(phase), np.clip(np.sin(phase), 0, 1) ** 2
    x = band(pink(r, n), 32, 130) * (0.75 + 0.25 * turn) * 1.5 + band(pink(r, n), 130, 520) * turn * 1.1 + band(pink(r, n), 520, 1900) * turn ** 2 * 0.5
    x += band(white(r, n), 2200, 7000) * near * (0.4 + 0.6 * slow(r, d, 0.09, 0, 1)[:n]) * 0.16
    for _ in range(7):
        put(x, thud(r, r.uniform(60, 105), 0.05) * 0.5, r.uniform(0.3, d - 1), r.uniform(0.2, 0.5))
    return x * np.minimum(1, t / 1.0) * np.minimum(1, (d - t) / 1.0)


def embers(r):
    # Ember Rain going on: a wide fire that breathes overhead, embers that hiss by, and dry little snaps in the grass.
    d = 7.0
    t = secs(d)
    n = len(t)
    blow = 0.55 + 0.45 * np.sin(2.1 * t - 0.6 + 0.4 * np.sin(0.9 * t))
    x = band(pink(r, n), 38, 190) * (0.5 + 0.5 * blow) * 1.5 + band(pink(r, n), 190, 900) * (0.25 + 0.75 * blow) * slow(r, d, 0.18, 0.6, 1)[:n] * 0.6
    x += band(white(r, n), 2600, 8000) * slow(r, d, 0.12, 0, 1)[:n] ** 2 * 0.07
    for _ in range(34):  # (one that falls past: a hiss that dies)
        k = secs(r.uniform(0.18, 0.5))
        u = k / k[-1]
        put(x, band(white(r, len(k)), 1500, 6500) * u * (1 - u) ** 2 * 3, r.uniform(0, d - 0.6), r.uniform(0.05, 0.22))
    put(x, crackle(r, d - 0.3, lambda u: 9, 900, 5200), 0.1, 0.3)
    return x * np.minimum(1, t / 0.8) * np.minimum(1, (d - t) / 1.0)


def buzzing(r, d, n, pitch, spread=0.2, lo=140, hi=3600):
    """n hornets' wings, each its own wandering beat round `pitch` (Hz, at every sample), coming and going."""
    t = secs(d)
    x = np.zeros(len(t))
    for _ in range(n):
        f = pitch * r.uniform(1 - spread, 1 + spread) * (1 + 0.05 * slow(r, d, 0.18, -1, 1)[: len(t)]) * (1 + 0.012 * np.sin(2 * np.pi * r.uniform(11, 19) * t))
        ph = 2 * np.pi * np.cumsum(f) / SR + r.uniform(0, 6.28)
        x += sum(np.sin(k * ph + 0.5 * np.sin(ph)) / k ** 0.75 for k in range(1, 13)) * (0.25 + slow(r, d, 0.4, 0, 1)[: len(t)] ** 2)
    return band(x, lo, hi) / n ** 0.5


def swarm(r):
    # An angry cloud of them: a deep drone under it, and streams of them darting past, each time higher and louder.
    d = 5.4
    t = secs(d)
    dart = np.zeros(len(t))
    for at in np.arange(0.7, d - 0.8, 0.95) + r.uniform(-0.2, 0.2, 5):
        dart = np.maximum(dart, np.exp(-(((t - at) / r.uniform(0.16, 0.26)) ** 2)) * r.uniform(0.6, 1))
    x = buzzing(r, d, 12, 118 * (1 + 0.1 * dart), 0.16, 90, 1500) * 0.8 + buzzing(r, d, 9, 205 * (1 + 0.38 * dart), 0.2, 220, 4200) * (0.35 + 0.9 * dart)
    x += band(white(r, len(t)), 2500, 6500) * (0.02 + 0.09 * dart)
    return x * np.minimum(1, t / 0.6) * np.minimum(1, (d - t) / 0.8)


def glide(f0, f1, d, k):
    t = secs(d)
    f = f1 + (f0 - f1) * np.exp(-t / k)
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def bolt(r):
    t = secs(0.9)
    x = sum(glide(1500 * k, 260 * k, 0.9, 0.16) for k in (1, 1.51, 2.03)) * np.exp(-t / 0.2) * 0.4
    return far(add((x, 0, 1), (tick(r, 1200, 7000, 0.05), 0, 0.8), (swish(r, 0.7, 400, 4000, 0.2), 0, 0.8)), r, 1.3, 4000, 0.4)


def crackle(r, d, dense, lo=1800, hi=9500):
    """Lightning running: dry snaps in bursts. dense: snaps a second at a share of the way through."""
    x, at = np.zeros(int((d + 0.1) * SR)), 0.0
    while at < d:
        put(x, tick(r, lo, hi, r.uniform(0.0015, 0.007), 0.06), at, r.uniform(0.15, 1) ** 1.6)
        at += r.exponential(1 / max(4, dense(at / d))) * (r.uniform(0.2, 1) if r.random() < 0.8 else 3)
    return x


def skycall(r):
    # Her cast, 0.6 s: lightning climbs the staff, thicker and thicker, the air drawn in; it stops dead just before the strike.
    d = 0.53
    t = secs(d)
    u = t / d
    buzz = np.sign(np.sin(2 * np.pi * 50 * t)) * band(white(r, len(t)), 700, 4500)
    x = add((crackle(r, d, lambda q: 25 + 330 * q ** 2) * np.pad(0.35 + 0.65 * u, (0, int((d + 0.1) * SR) - len(t)), constant_values=1), 0, 1), (buzz * u ** 2, 0, 0.3), (band(pink(r, len(t)), 60, 900) * u ** 1.5, 0, 1.5))
    x = x[: len(t)] * np.minimum(1, (d - t) / 0.012)
    return np.concatenate([x, np.zeros(int(0.06 * SR))])


def spear(r):
    # The strike: a whip-crack that splits the air, the ground's blow, arcs leaping on, then thunder rolling off over the hills.
    d = 7.0
    t = secs(d)
    n = len(t)
    x = np.zeros(n)
    at = 0.0
    for k in range(4):  # (Each stroke of the bolt cracks.)
        for _ in range(7):
            put(x, tick(r, 1100, 11000, r.uniform(0.004, 0.02), 0.2), at + r.uniform(0, 0.022), r.uniform(0.6, 1.5) * (1 if k == 0 else 0.5))
        at += 0.085
    put(x, band(white(r, SR), 300, 5000) * np.exp(-secs(1.0) / 0.07), 0, 1.3)
    put(x, thud(r, 44, 0.3), 0.004, 2.3)
    put(x, crackle(r, 1.0, lambda q: 160 * (1 - q) + 8), 0.12, 0.55)
    # It comes back from one hill after another, lower each time.
    roll = np.zeros(n)
    for k in range(13):
        s, long = 0.12 + 0.3 * k + r.uniform(-0.1, 0.16), r.uniform(0.35, 0.95)
        m = secs(2.2)
        low = band(pink(r, len(m)), 26, max(110, 700 * 0.8 ** k))
        put(roll, low * np.minimum(1, m / r.uniform(0.02, 0.2)) * np.exp(-m / long), s, r.uniform(0.55, 1.15) * 0.86 ** k)
    x += roll * 2.1
    return far(x * np.minimum(1, (d - t) / 1.6), r, 2.8, 2600, 0.34, 0.3)


def star(r):
    d = 2.4
    t = secs(d)
    f = 520 - 330 * (t / d) ** 1.5
    x = band(pink(r, len(t)), 70, 900) * (t / d) ** 2 * 1.4 + np.sin(2 * np.pi * np.cumsum(f) / SR) * (t / d) ** 2 * 0.25
    return far(x * np.minimum(1, (d - t) / 0.08), r, 1.2, 2500, 0.3)


def bless(r):
    d = 2.6
    x = np.zeros(int(d * SR))
    t = secs(d)
    x += voices(r, (62, 69), d, 300, 1100)[: len(x)] * np.minimum(1, t / 0.5) * np.minimum(1, (d - t) / 1.4) * 0.05
    for i, m in enumerate(r.permutation([74, 77, 79, 81, 86, 84])):  # (bone chimes)
        put(x, ring(r, [hz(m), hz(m) * 2.76, hz(m) * 5.4], [0.5, 0.2, 0.08], 1.4, [1, 0.25, 0.1]), i * r.uniform(0.09, 0.14), 0.45)
    return far(x, r, 2.6, 4500, 0.5)


def curse(r):
    d = 2.2
    t = secs(d)
    env = np.minimum(1, t / 0.3) * np.minimum(1, (d - t) / 1.0)
    whisper = band(white(r, len(t)), 1400, 5200) * slow(r, d, 0.11, 0, 1)[: len(t)] ** 2
    return far(voices(r, (38, 39, 45), d, 90, 480) * env * 0.12 + whisper * env * 0.4, r, 2.4, 2500, 0.5)


def leap(r):
    x = swish(r, 1.0, 400, 5000, 0.6, 2)
    t = secs(1.0)
    x += np.sin(2 * np.pi * np.cumsum(300 + 900 * t ** 2) / SR) * np.sin(np.pi * t) ** 2 * 0.3
    return far(add((x, 0, 1), (ring(r, [hz(74), hz(81)], [0.5, 0.4], 1.2), 0.75, 0.4)), r, 2.0, 4000, 0.45)


def roar(r):
    d = 2.4
    t = secs(d)
    u = t / d
    f = r.uniform(62, 78) * (1 + 0.5 * np.sin(np.pi * u) ** 0.8) * (1 + 0.05 * slow(r, d, 0.03, -1, 1)[: len(t)])
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = sum(np.sin(k * ph + 0.6 * np.sin(ph * 0.5)) / k ** 0.8 for k in range(1, 22))
    x = band(x, 250, 700) + band(x, 60, 200) * 0.6 + band(x, 1100, 1900) * 0.5 + band(white(r, len(t)), 400, 2500) * 0.5
    return far(x * np.minimum(1, u / 0.12) * np.minimum(1, (1 - u) / 0.4), r, 2.4, 2200, 0.45)


def drumhit(r, f=60):
    t = secs(1.0)
    return np.sin(2 * np.pi * (f * t + 1.1 * (1 - np.exp(-t / 0.03)))) * np.exp(-t / 0.28) + 0.4 * np.sin(2 * np.pi * f * 1.59 * t) * np.exp(-t / 0.12) + tick(r, 200, 1800, 0.012, 1.0) * 0.6


def horn(r, notes):
    """A great horn: the lips slide up into each note and the bell opens as it is blown."""
    d = sum(x[1] for x in notes)
    n = int(d * SR)
    pitch, at = np.zeros(n), 0
    for m, sec in notes:
        i = int(at * SR)
        u = np.arange(min(int(sec * SR), n - i)) / SR
        pitch[i:i + len(u)] = m - 1.1 * np.exp(-u / 0.06)
        at += sec
    t = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(hz(pitch + 0.06 * np.sin(2 * np.pi * 4.8 * t))) / SR
    env = np.minimum(1, t / 0.09) * np.clip((t[-1] - t) / 0.35, 0, 1)
    x = sum(np.sin(k * ph) * env ** (1 + 0.35 * k) / k ** 0.75 for k in range(1, 12))
    return band(x, 60, 1900, 1) * 0.35 + band(white(r, n), 300, 1500) * env * 0.05


def great(r):
    return far(add((horn(r, [(38, 3.2)]), 0, 1), (horn(r, [(45, 2.6)]), 0.6, 0.6), (drumhit(r, 48), 0, 1.4), (drumhit(r, 48), 1.6, 1.4), (earth(r)[: 4 * SR], 0, 0.5)), r, 4, 1800, 0.5)


def swayed(r):
    return far(ring(r, [hz(81), hz(86), hz(88)], [0.35, 0.3, 0.2], 1.0, [0.6, 0.5, 0.3]) + voices(r, (69,), 1.0, 400, 1200) * np.sin(np.pi * secs(1.0)) * 0.05, r, 1.8, 4000, 0.45)


def click(r):
    return ring(r, [r.uniform(620, 760), 1500], [0.018, 0.01], 0.12) + tick(r, 1500, 5000, 0.004, 0.12) * 0.4


def pick(r):
    return far(ring(r, [r.uniform(430, 500), 980], [0.045, 0.02], 0.2), r, 0.3, 3000, 0.15)


def order(r):
    k = r.uniform(0.96, 1.04)
    return far(add((ring(r, [300 * k, 640 * k], [0.05, 0.025], 0.2), 0, 0.8), (ring(r, [400 * k, 850 * k], [0.06, 0.03], 0.25), 0.09, 1)), r, 0.4, 3000, 0.18)


def place(r):
    return far(add((body(r), 0, 0.8), (hammer(r), 0.16, 0.8)), r, 0.6, 3000, 0.2)


def good(r):
    return far(add(*((ring(r, [hz(m), hz(m) * 2.76], [0.4, 0.12], 1.0, [1, 0.2]), i * 0.13, 0.8) for i, m in enumerate((69, 74, 77)))), r, 1.8, 4000, 0.35)


def note_(r):
    return far(add((drumhit(r, 92), 0, 0.8), (ring(r, [hz(69), hz(69) * 2.76], [0.4, 0.12], 1.0, [1, 0.2]), 0.02, 0.6)), r, 1.4, 3000, 0.3)


def warn(r):
    return far(add((horn(r, [(45, 0.4), (52, 0.9)]) if r.random() < 0.5 else horn(r, [(45, 0.35), (45, 0.35), (50, 0.8)]), 0, 1), (drumhit(r, 64), 0, 0.6)), r, 2.2, 2200, 0.4)


def omen(r):
    return far(add((horn(r, [(38, 1.9)]), 0, 0.9), (horn(r, [(39, 1.6)]), 0.3, 0.45), (drumhit(r, 50), 0, 1.2), (drumhit(r, 50), 0.35, 0.9)), r, 3, 1800, 0.45)


def won(r):
    beat = [(drumhit(r, 62), at, v) for at, v in ((0, 1), (0.4, 0.7), (0.6, 0.8), (1.0, 1), (1.4, 0.7), (1.6, 0.8), (2.0, 1.2), (3.4, 1.2))]
    return far(add(*beat, (horn(r, [(50, 0.6), (57, 0.4), (62, 2.4)]), 0.4, 1), (horn(r, [(45, 2.4)]), 1.4, 0.6)), r, 3.5, 2500, 0.45)


def lost(r):
    return far(add((horn(r, [(50, 1.1), (48, 0.9), (45, 2.4)]), 0, 0.9), (drumhit(r, 46), 0, 1), (drumhit(r, 46), 2.0, 1), (drumhit(r, 46), 4.2, 0.7)), r, 4, 1800, 0.5)


def howl(r, k, d):
    """A wolf far off: up into the long note, a slow waver, and down."""
    t = secs(d)
    u = t / d
    f = k * np.interp(u, [0, 0.12, 0.22, 0.7, 1], [300, 430, 470, 455, 330]) * (1 + 0.012 * np.sin(2 * np.pi * 5.2 * t) * np.minimum(1, u / 0.4))
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) + 0.35 * np.sin(2 * ph + 0.4) + 0.12 * np.sin(3 * ph) + band(white(r, len(t)), 350, 1100) * 0.05
    return x * np.minimum(1, u / 0.15) * np.minimum(1, (1 - u) / 0.35) ** 1.5


def whisper(r):
    # She breathes in the mist: a long whisper over her lips; soft paws run out of it, and far off a wolf calls.
    d = 4.2
    parts = []
    at = 0.0
    while at < 1.15:  # (breathed syllables, no words)
        n = r.uniform(0.13, 0.26)
        c = r.uniform(1500, 4200)
        parts.append((swish(r, n, c * 0.55, c * 1.5, r.uniform(0.25, 0.5), 1.4), at, 0.55 + 0.5 * np.sin(np.pi * at / 1.15)))
        at += n * r.uniform(0.6, 0.85)
    parts.append((swish(r, 1.5, 350, 1700, 0.55, 1.5), 0, 0.5))
    for w in range(5):  # (each paw of each wolf, a gallop: four quick and a gap)
        at, beat = 0.62 + w * 0.05 + r.uniform(0, 0.12), r.uniform(0.4, 0.46)
        while at < 3.2:
            v = np.minimum(1, (at - 0.4) / 0.4) * np.minimum(1, (3.3 - at) / 1.6)
            for q, o in enumerate((0, 0.055, 0.16, 0.215)):
                parts.append((tick(r, 70, 330, 0.028, 0.16), at + o + r.uniform(0, 0.012), (0.7, 0.5, 0.75, 0.5)[q] * v))
                parts.append((tick(r, 900, 3000, 0.02, 0.12), at + o + 0.01, 0.1 * v))
            at += beat
    x = add(*parts, (np.zeros(int(d * SR)), 0, 0))
    k = r.uniform(0.92, 1.06)
    wolves = far(add((howl(r, k, 2.1), 0, 1), (howl(r, k * 1.19, 1.7), 0.7, 0.55)), r, 3.2, 1500, 0.8)
    return far(add((x, 0, 1), (wolves, 1.15, 0.085)), r, 1.6, 3500, 0.3, 0.6)


def hush(r):
    # The mist closes: a great soft breath that sinks and takes the edge off everything, one low hum under it.
    d = 3.4
    t = secs(d)
    u = t / d
    env = np.minimum(1, u / 0.22) ** 1.5 * np.minimum(1, (1 - u) / 0.6) ** 1.4
    n = pink(r, len(t))
    air = band(n, 300, 2600) * np.maximum(0, 1 - u / 0.45) + band(n, 120, 700) * 0.9
    return far(add((air * env, 0, 0.8), (voices(r, (45, 52), d, 110, 500)[: len(t)] * env, 0, 0.07)), r, 2.8, 2600, 0.5)


def growl(r):
    # The veil tears: a sharp rush of air, and the wolf in it.
    d = 1.1
    t = secs(d)
    u = t / d
    f = r.uniform(82, 100) * (1 + 0.35 * np.sin(np.pi * u) ** 0.7)
    ph = 2 * np.pi * np.cumsum(f) / SR
    rough = 0.55 + 0.45 * np.sin(2 * np.pi * r.uniform(27, 33) * t + 1.5 * slow(r, d, 0.08, -1, 1)[: len(t)])
    x = sum(np.sin(k * ph + 0.8 * np.sin(ph * 0.5)) / k ** 0.7 for k in range(1, 26))
    x = (band(x, 300, 800) + band(x, 80, 250) * 0.6 + band(x, 1300, 2400) * 0.45 + band(white(r, len(t)), 500, 3000) * 0.45) * rough
    x *= np.minimum(1, u / 0.08) * np.minimum(1, (1 - u) / 0.55) ** 1.3
    return far(add((swish(r, 0.42, 500, 5200, 0.22, 1.6), 0, 1.3), (x, 0.06, 0.62)), r, 1.4, 3200, 0.35)


def stir(r):
    # She stirs them up: first one, then ever more wings humming as they rise round her; at 1.05 s they are thrown, and the whole river of them rushes over and away.
    d = 2.9
    t = secs(d)
    up = np.clip(t / 1.05, 0, 1)
    over = np.exp(-(((t - 1.3) / 0.24) ** 2))
    away = np.clip((t - 1.3) / 1.2, 0, 1)
    pitch = np.where(t < 1.05, 95 + 75 * up ** 1.6, 170 + 70 * over) * (1 - 0.22 * away)
    out = np.where(t < 1.3, 0.24 + 0.5 * up ** 1.6, 1) * (1 - away) ** 1.6 + 0.7 * over
    x = buzzing(r, d, 14, pitch, 0.13, 110, 3400) * out
    crawl = [(tick(r, 1800, 5200, 0.012, 0.05), at, 0.05 * at + 0.03) for at in np.sort(r.uniform(0.05, 1.0, 46))]  # (many small feet on wax)
    glow = voices(r, (50, 57), d, 160, 900)[: len(t)] * np.minimum(1, up * 1.4) * (1 - away) ** 2
    return far(add((x, 0, 1), (glow, 0, 0.1), (swish(r, 0.85, 350, 3600, 0.45, 1.6), 0.95, 0.9), *crawl), r, 1.8, 3400, 0.3)


def sting(r):
    # The great hornet: huge slow wings, a breath as it rears, the dive; at 1.24 s its sting goes into the ground and it bursts into thousands.
    d = 2.9
    t = secs(d)
    dive = np.clip((t - 1.0) / 0.24, 0, 1)
    after = np.clip((t - 1.24) / 1.3, 0, 1)
    flap = 0.55 + 0.45 * np.sin(2 * np.pi * 10.8 * t)
    giant = buzzing(r, d, 5, 58 * (1 + 0.12 * np.sin(np.pi * np.clip(t / 1.0, 0, 1)) + 0.9 * dive), 0.05, 50, 1300) * flap * np.minimum(1, t / 0.3) * (t < 1.24)
    many = buzzing(r, d, 14, 250 - 60 * after, 0.22, 200, 4500) * (t >= 1.24) * (1 - after) ** 1.5
    blow = [(thud(r, 41, 0.16), 1.22, 1.25), (tick(r, 60, 260, 0.09, 0.4), 1.235, 1.1), (swish(r, 0.7, 250, 3000, 0.12, 1.5), 1.2, 0.8)]
    return far(add((giant, 0, 0.75), (many, 0, 0.6), (swish(r, 0.3, 700, 4200, 0.8, 1.6), 0.97, 0.6), *blow), r, 2.2, 3000, 0.35)


def skin(r, f, k=1.0):
    """A great war drum: a slack hide, the floor shaking under it, the stick."""
    t = secs(1.5)
    n = len(t)
    low = np.sin(2 * np.pi * (f * t + 1.6 * (1 - np.exp(-t / 0.035)))) * np.exp(-t / (0.42 * k)) + 0.45 * np.sin(2 * np.pi * f * 1.59 * t) * np.exp(-t / 0.2) + 0.22 * np.sin(2 * np.pi * f * 2.3 * t) * np.exp(-t / 0.12)
    return low * r.uniform(0.94, 1.04) + band(white(r, n), 180, 1500) * np.exp(-t / 0.014) * 0.6 + band(pink(r, n), 40, 260) * np.exp(-t / 0.13) * 0.5


def warbeat(r):
    # Her fist: two blows that shake the ground (0.38 s, 0.68 s), a breath, and her cry goes out as a rush of fire (1.02 s). (Room is left for her word.)
    d = 2.3
    t = secs(d)
    out = np.clip((t - 1.0) / 0.9, 0, 1)
    fire_ = band(pink(r, len(t)), 90, 1100) * np.sin(np.pi * out) ** 0.7 * (0.7 + 0.3 * slow(r, d, 0.05, 0, 1)[: len(t)])
    cry = voices(r, (55, 62), d, 350, 1500)[: len(t)] * np.sin(np.pi * np.clip((t - 1.0) / 0.75, 0, 1)) ** 0.6
    return far(add((skin(r, 47), 0.37, 1.25), (skin(r, 43), 0.67, 1.6), (grains(r, 0.9, 26, 300, 2200), 0.72, 0.4), (swish(r, 0.3, 700, 3200, 0.7), 0.76, 0.25), (fire_, 0, 0.95), (cry, 0, 0.07), (swish(r, 0.9, 260, 3000, 0.4), 1.0, 0.8)), r, 2.0, 2800, 0.32)


def warroar(r):
    # The mask: a ring of fire bursts open, up it comes, its jaw opens and it roars (0.45 to 1.6 s), then it breaks to pieces that rain down (1.62 s).
    d = 3.1
    t = secs(d)
    n = len(t)
    u = np.clip((t - 0.42) / 1.25, 0, 1)
    env = np.minimum(1, u / 0.1) * np.minimum(1, (1 - u) / 0.22) * (u > 0)
    f = r.uniform(43, 49) * (1 + 0.55 * np.sin(np.pi * u) ** 0.6) * (1 + 0.06 * slow(r, d, 0.03, -1, 1)[:n])
    ph = 2 * np.pi * np.cumsum(f) / SR
    beast = sum(np.sin(k * ph + 0.9 * np.sin(ph * 0.5) + 0.5 * np.sin(ph * 1.5)) / k ** 0.62 for k in range(1, 34))
    rough = 0.6 + 0.4 * np.sin(2 * np.pi * 23 * t + 2 * slow(r, d, 0.06, -1, 1)[:n])
    beast = (band(beast, 45, 200) + band(beast, 320, 760) * 1.1 + band(beast, 900, 1700) * 0.55 + band(white(r, n), 300, 2600) * 0.7) * rough * env
    furnace = band(pink(r, n), 50, 900) * (np.exp(-(((t - 0.18) / 0.2) ** 2)) * 1.1 + 0.5 * env) * (0.75 + 0.25 * slow(r, d, 0.05, 0, 1)[:n])
    bits = [(tick(r, 1500, 7000, r.uniform(0.004, 0.02), 0.09), at, r.uniform(0.08, 0.3) * (1 - (at - 1.62) / 1.5)) for at in 1.62 + r.exponential(0.38, 60) if at < 2.95]
    return far(add((skin(r, 38, 1.3), 0, 1.5), (furnace, 0, 1.2), (beast, 0, 0.62), (skin(r, 41), 1.61, 1.2), (tick(r, 500, 5000, 0.06, 0.5), 1.62, 0.8), (grains(r, 1.3, 60, 500, 4000), 1.65, 0.5), *bits), r, 2.6, 2600, 0.38)


def wardrum(r):
    # The beat in their blood: two blows and a rest, five times in six seconds (src/render/warRun.ts), embers over it.
    x = np.zeros(int(6.4 * SR))
    for i in range(5):
        put(x, skin(r, 46), i * 1.2 + 0.001, 1.0)
        put(x, skin(r, 41, 0.8), i * 1.2 + 0.241, 0.66)
        if i % 2:
            put(x, tick(r, 500, 2600, 0.012), i * 1.2 + 0.72, 0.18)
    for at in r.uniform(0, 5.8, 34):
        put(x, tick(r, 1500, 6000, r.uniform(0.002, 0.007), 0.05), at, r.uniform(0.03, 0.12))
    return far(x, r, 1.2, 1700, 0.25, 0.3)


def warlast(r):
    # And its end: each beat later and weaker than the last, the coals ticking as they cool.
    x = np.zeros(int(6.2 * SR))
    for i, at in enumerate((0, 1.3, 2.75, 4.4)):
        put(x, skin(r, 45 - 2 * i), at + 0.001, 0.95 * 0.72 ** i)
        put(x, skin(r, 40 - 2 * i, 0.8), at + 0.241 + 0.03 * i, 0.62 * 0.7 ** i)
    for at in r.uniform(0.5, 6.0, 40):
        put(x, tick(r, 2200, 8000, r.uniform(0.001, 0.004), 0.04), at, r.uniform(0.03, 0.13))
    t = secs(1.6)
    put(x, band(white(r, len(t)), 1800, 6000) * np.sin(np.pi * t / 1.6) ** 2, 4.5, 0.05)
    return far(x, r, 1.6, 1700, 0.3, 0.6)


def strike(r):
    # Spirit Bolt strikes: a flat crack, the ground's thud, and the light rushing off over the grass. (Nothing that rings.)
    k = r.uniform(0.95, 1.06)
    t = secs(1.5)
    thud = np.sin(2 * np.pi * (52 * k * t + 1.8 * (1 - np.exp(-t / 0.03)))) * np.exp(-t / 0.2)
    light = band(white(r, len(t)), 2200, 7500) * np.exp(-t / 0.28) * (0.45 + 0.55 * slow(r, 1.5, 0.035, 0, 1)[: len(t)])
    return far(add((thud, 0, 1.4), (tick(r, 700, 7000, 0.03), 0, 1.1), (band(pink(r, len(t)), 70, 800) * np.exp(-t / 0.13), 0, 1.2), (light, 0.012, 0.4), (swish(r, 0.6, 500, 4200, 0.15, 1.6), 0.02, 0.6), (grains(r, 1.2, 24, 400, 2600), 0.05, 0.3)), r, 2.0, 4200, 0.4)


def beadring(r):
    # Spirit Ward's call: her staff set down in the grass, threads running out through it, and the beads falling into their places round the ring. (Room is left for her word.)
    d = 1.5
    parts = [(thud(r, 58, 0.07), 0.12, 0.5)]
    for _ in range(9):
        parts.append((swish(r, r.uniform(0.25, 0.4), 900, 5200, 0.4, 1.5), r.uniform(0.15, 0.55), r.uniform(0.12, 0.3)))
    for at in np.sort(0.22 + 0.85 * r.random(110) ** 0.75):  # (wood and bone on each other, dry)
        parts.append((tick(r, r.uniform(700, 1700), r.uniform(2600, 5200), r.uniform(0.002, 0.006), 0.05), at, r.uniform(0.1, 0.45)))
    return far(add(*parts, (np.zeros(int(d * SR)), 0, 0)), r, 1.4, 3600, 0.3)


def guardian(r):
    # The guardian: the ground gives a little as it comes up, it draws a great breath and lets it go over them (0 to 1.6 s); it comes apart and its threads are drawn tight round each one (1.5 to 2.45 s); the ward settles with a soft thump (2.5 s).
    d = 3.4
    t = secs(d)
    n = len(t)
    hump = lambda a, b, p=1.5: np.sin(np.pi * np.clip((t - a) / (b - a), 0, 1)) ** p
    rough = 0.7 + 0.3 * slow(r, d, 0.025, 0, 1)[:n]
    air = band(pink(r, n), 180, 900) * hump(0.0, 0.62) * 0.55 + band(pink(r, n), 90, 620) * hump(0.6, 1.75, 1.1) * 1.25 * rough + band(white(r, n), 900, 2600) * hump(0.6, 1.5) * 0.1
    f = r.uniform(34, 39) * (1 + 0.18 * hump(0.55, 1.6))
    ph = 2 * np.pi * np.cumsum(f) / SR
    chest = sum(np.sin(k * ph + 0.9 * np.sin(ph * 0.5) + r.uniform(0, 6)) / k ** 0.8 for k in range(1, 22))
    chest = (band(chest, 40, 170) + band(chest, 240, 520) * 0.6) * (0.6 + 0.4 * np.sin(2 * np.pi * 19 * t + 2 * slow(r, d, 0.07, -1, 1)[:n])) * hump(0.5, 1.75, 1.2)
    rise = band(pink(r, n), 30, 150) * hump(-0.3, 0.9)
    parts = [(air, 0, 1.0), (chest, 0, 0.34), (rise, 0, 0.9)]
    for _ in range(26):  # (each thread hisses by and is pulled close)
        k = r.uniform(0.16, 0.34)
        parts.append((swish(r, k, 1100, r.uniform(4200, 7500), 0.75, 1.8), r.uniform(1.4, 2.3), r.uniform(0.08, 0.26)))
    for at in r.uniform(1.7, 2.5, 34):  # (cords creak as they tighten)
        parts.append((tick(r, 300, 1500, 0.008, 0.06), at, r.uniform(0.04, 0.16)))
    return far(add(*parts, (thud(r, 50, 0.13), 2.5, 0.85), (band(pink(r, n), 120, 700) * np.exp(-t / 0.18), 2.5, 0.35)), r, 2.2, 2800, 0.34)


def hideknock(r):
    # A blow on a spirit shield: a dull knock on stretched hide, with nothing in it that rings, and splinters of light flying off.
    t = secs(0.7)
    n = len(t)
    knock = np.sin(2 * np.pi * (r.uniform(88, 108) * t + 1.1 * (1 - np.exp(-t / 0.018)))) * np.exp(-t / 0.05) + band(pink(r, n), 110, 900) * np.exp(-t / 0.045) * 1.5
    return far(add((knock, 0, 1.0), (tick(r, 500, 2600, 0.012, 0.3), 0, 0.7), (grains(r, 0.5, 40, 1400, 5200), 0.03, 0.22)), r, 1.0, 3200, 0.22)


def heldfast(r):
    # The guardian holds someone whom a spell would have thrown: a heavy blow stopped dead, and one short huff of its breath.
    d = 1.3
    t = secs(d)
    n = len(t)
    huff = np.minimum(1, np.maximum(0, t - 0.05) / 0.05) * np.exp(-np.maximum(0, t - 0.1) / 0.2)
    ph = 2 * np.pi * np.cumsum(r.uniform(46, 54) * (1 - 0.25 * t / d)) / SR
    chest = sum(np.sin(k * ph + 0.9 * np.sin(ph * 0.5)) / k ** 0.75 for k in range(1, 20))
    beast = (band(chest, 45, 200) * 0.45 + band(chest, 280, 620) * 0.4 + band(pink(r, n), 160, 1300) * 1.1) * huff * (0.7 + 0.3 * np.sin(2 * np.pi * 24 * t))
    return far(add((thud(r, 62, 0.1), 0, 1.1), (beast, 0, 0.75), (swish(r, 0.5, 700, 4200, 0.2, 1.6), 0, 0.35)), r, 1.5, 3000, 0.32)


def unweave(r):
    # The ward ends: the threads slip loose one after another and go up on the air.
    d = 2.2
    parts = [(swish(r, 2.0, 300, 1800, 0.35, 1.5), 0, 0.45)]
    for i in range(16):
        parts.append((swish(r, r.uniform(0.25, 0.5), 1200 + 60 * i, 4800 + 160 * i, 0.3, 1.7), 0.02 + 1.4 * (i / 16) ** 0.9 + r.uniform(0, 0.06), r.uniform(0.1, 0.26) * (1 - i / 22)))
    return far(add(*parts, (grains(r, 1.0, 16, 700, 2600), 0.05, 0.12), (np.zeros(int(d * SR)), 0, 0)), r, 2.2, 4200, 0.45)


def throat(r, x, formants):
    """A noise or a hum through a throat and an open mouth (Hz, how wide, how much)."""
    return sum(band(x, f / w, f * w) * k for f, w, k in formants)


def dustblow(r):
    # Wasting Fever's cast: a dried seed head crushed in her palm (0.3 to 0.8 s), a short breath in, and the dust blown off it (0.9 s). (Room is left for her word.)
    d = 2.3
    t = secs(d)
    n = len(t)
    parts = []
    for at in 0.28 + 0.55 * np.sort(r.random(85)):  # (husks: dry, tiny, close together)
        parts.append((tick(r, r.uniform(900, 2200), r.uniform(3500, 7500), r.uniform(0.0015, 0.005), 0.04), at, r.uniform(0.08, 0.42) ** 1.2))
    sip = np.sin(np.pi * np.clip((t - 0.55) / 0.3, 0, 1)) ** 2
    puff = np.clip((t - 0.88) / 0.05, 0, 1) * np.exp(-np.maximum(0, t - 0.95) / 0.34)
    lips = 0.75 + 0.25 * slow(r, d, 0.03, 0, 1)[:n]
    air = band(white(r, n), 1300, 4200) * sip * 0.18 + (band(pink(r, n), 260, 1500) * 1.1 + band(white(r, n), 1500, 6000) * 0.28) * puff * lips
    sand = band(white(r, n), 3500, 9000) * np.clip((t - 1.0) / 0.2, 0, 1) * np.exp(-np.maximum(0, t - 1.2) / 0.45) * slow(r, d, 0.02, 0, 1)[:n] ** 2
    return far(add(*parts, (air, 0, 1.0), (sand, 0, 0.35)), r, 1.0, 5200, 0.2)


def plague(r):
    # The plague spirit breathes out over them (0 to 1.7 s): a dry rattle from a ruined chest; the grass crackles as it withers away outward, mushrooms push up with soft wet pops, and flies gather.
    d = 5.2
    t = secs(d)
    n = len(t)
    out = np.clip(t / 0.18, 0, 1) * np.clip((1.95 - t) / 0.9, 0, 1) ** 1.3
    # The rattle: a throat that opens and shuts unevenly, slower as the breath runs out.
    beat = np.cumsum(np.interp(t, [0, 1.9], [29, 13]) * (1 + 0.35 * slow(r, d, 0.05, -1, 1)[:n])) / SR
    shut = np.exp(-((beat % 1.0) / 0.3))
    raw = pink(r, n)
    rasp = throat(r, raw * (0.25 + 1.3 * shut), ((310, 1.5, 1.0), (820, 1.35, 0.8), (1750, 1.3, 0.4), (3100, 1.4, 0.16)))
    moan_f = np.interp(t, [0, 0.5, 1.9], [74, 66, 47]) * (1 + 0.03 * slow(r, d, 0.06, -1, 1)[:n])
    ph = 2 * np.pi * np.cumsum(moan_f) / SR
    low = throat(r, sum(np.sin(k * ph + 1.3 * np.sin(ph * 0.5) + r.uniform(0, 6)) / k ** 0.7 for k in range(1, 26)), ((130, 1.6, 0.9), (420, 1.5, 0.7))) * (0.5 + 0.5 * shut)
    sweep = band(pink(r, n), 90, 480) * np.sin(np.pi * np.clip((t - 0.2) / 2.4, 0, 1)) ** 1.5
    parts = [(rasp * out, 0, 1.25), (low * out, 0, 0.16), (sweep, 0, 0.6), (thud(r, 46, 0.16), 0.02, 0.35)]
    for at in 0.5 + 3.0 * r.random(150) ** 1.3:  # (dry stalks give way)
        parts.append((tick(r, r.uniform(700, 1500), r.uniform(2800, 6000), r.uniform(0.0015, 0.006), 0.05), at, r.uniform(0.05, 0.26)))
    for at in np.sort(r.uniform(1.1, 4.2, 17)):  # (flesh pushed up out of wet earth: a dull pop with no note in it)
        m = secs(0.12)
        parts.append((band(pink(r, len(m)), 170, 720) * np.exp(-m / r.uniform(0.012, 0.022)) * np.minimum(1, m / 0.004), at, r.uniform(0.3, 0.75)))
    flies = buzzing(r, d, 5, 172, 0.12, 180, 3000) * np.clip((t - 1.8) / 1.4, 0, 1) * np.clip((d - t) / 0.9, 0, 1) * (0.25 + 0.75 * slow(r, d, 0.3, 0, 1)[:n])
    return far(add(*parts, (flies, 0, 0.09)), r, 2.0, 3400, 0.3)


def cough(r):
    # Three coughs from a wet chest (0, 0.33 and 0.68 s), each shut off in the throat, and a rattling breath in after them.
    d = 1.75
    t = secs(d)
    n = len(t)
    big = r.uniform(0.88, 1.2)
    x = np.zeros(n)
    for at, k in ((0.0, 1.0), (0.33, r.uniform(0.65, 0.9)), (0.68, r.uniform(0.8, 1.05))):
        u = np.maximum(0, t - at)
        on = (t >= at) * (np.exp(-u / 0.022) * 1.5 + np.exp(-u / 0.085) * np.minimum(1, u / 0.012))
        wet = 0.45 + 0.55 * (np.sin(2 * np.pi * np.cumsum(r.uniform(34, 48) * (1 + 0.4 * slow(r, d, 0.03, -1, 1)[:n])) / SR) > r.uniform(-0.2, 0.3))
        ph = 2 * np.pi * np.cumsum(165 * big * np.exp(-u / 0.35) * (1 + 0.06 * slow(r, d, 0.012, -1, 1)[:n])) / SR
        voice = sum(np.sin(j * ph + r.uniform(0, 6)) / j ** 0.6 for j in range(1, 18)) * 0.07 * np.exp(-u / 0.05)
        x += throat(r, (pink(r, n) * wet + voice) * on, ((210 * big, 1.6, 0.9), (690 * big, 1.35, 1.1), (1250 * big, 1.3, 0.75), (2700 * big, 1.35, 0.35))) * k
    after = np.sin(np.pi * np.clip((t - 1.0) / 0.55, 0, 1)) ** 1.4 * (0.35 + 0.65 * (slow(r, d, 0.028, 0, 1)[:n] > 0.45))
    x += throat(r, white(r, n), ((950 * big, 1.4, 0.12), (2100 * big, 1.4, 0.07))) * after
    return far(x, r, 0.6, 4200, 0.14)


def plunge(r, k=1.0):
    # Someone goes through deep water: a soft heavy blow, the hollow closing over them, a little spray. (Nothing that rings.)
    d = 0.75
    t = secs(d)
    n = len(t)
    gulp = band(pink(r, n), 70, 420 * k) * np.exp(-((t - 0.09) / 0.07) ** 2) * 1.2 + band(pink(r, n), 180, 900 * k) * np.minimum(1, t / 0.004) * np.exp(-t / 0.055)
    spray = band(white(r, n), 1600, 6800) * np.minimum(1, t / 0.02) * np.exp(-t / 0.16) * (0.4 + 0.6 * slow(r, d, 0.012, 0, 1)[:n] ** 2)
    return add((thud(r, 62 * k, 0.07), 0, 0.8), (gulp, 0, 1.3), (spray, 0.01, 0.34), (bubbles(r, 0.4, 18, 260, 900), 0.1, 0.3))


def stillpool(r):
    # Spirit Step's cast: the world falls quiet (its air is drawn away inward), one heavy drop into deep water (0.8 s), then they go through, one just after another (1.4 to 1.8 s). (Room is left for her word.)
    d = 3.0
    t = secs(d)
    n = len(t)
    hush = band(pink(r, n), 90, 520) * np.clip(t / 0.7, 0, 1) ** 2 * np.clip((1.5 - t) / 0.7, 0, 1) * 0.5
    thin = band(white(r, n), 2500, 8000) * np.clip(t / 0.5, 0, 1) ** 2 * np.clip((0.78 - t) / 0.06, 0, 1) * 0.12 * slow(r, d, 0.08, 0.3, 1)[:n]
    parts = [(hush, 0, 0.8), (thin, 0, 0.7), (plunge(r, 0.62), 0.8, 1.0)]
    for at in 1.4 + np.sort(r.random(7)) * 0.42:
        parts.append((plunge(r, r.uniform(0.8, 1.25)), at + 0.0, r.uniform(0.35, 0.75)))
    under = band(pink(r, n), 60, 300) * np.clip((t - 1.5) / 0.3, 0, 1) * np.clip((2.7 - t) / 0.9, 0, 1)
    return far(add(*parts, (under, 0, 0.9)), r, 1.6, 4200, 0.32)


def upwater(r):
    # Spirit Step arrives: a river rushes close beneath the ground and swells (0 to 0.6 s), they burst up out of the water, land on it one after another, and it rains off them; at the end one last drop.
    d = 4.0
    t = secs(d)
    n = len(t)
    swell = np.clip(t / 0.55, 0, 1) ** 1.6 * np.exp(-np.maximum(0, t - 0.6) / 0.35)
    churn = 0.45 + 0.55 * slow(r, d, 0.045, 0, 1)[:n]
    rush = (band(pink(r, n), 55, 420) * 1.2 + band(pink(r, n), 420, 1900) * 0.5 * churn) * swell
    burst = (band(white(r, n), 900, 6500) * 0.7 * churn + band(pink(r, n), 120, 900)) * np.clip((t - 0.6) / 0.03, 0, 1) * np.exp(-np.maximum(0, t - 0.62) / 0.26)
    parts = [(rush, 0, 1.2), (burst, 0, 1.0), (thud(r, 50, 0.11), 0.6, 0.7)]
    for at in 0.6 + np.sort(r.random(6)) * 0.2:
        parts.append((plunge(r, r.uniform(0.9, 1.3)), at, r.uniform(0.2, 0.42)))
    for at in 1.14 + np.sort(r.random(6)) * 0.22:  # (feet come down in shallow water)
        parts.append((tick(r, 220, 2600, 0.03), at, r.uniform(0.3, 0.6)))
        parts.append((swish(r, 0.22, 900, 5200, 0.12, 1.6), at, r.uniform(0.15, 0.3)))
    for at in 0.95 + 1.9 * r.random(210) ** 1.5:  # (it runs off them)
        parts.append((tick(r, r.uniform(900, 2600), r.uniform(3200, 7600), r.uniform(0.002, 0.006), 0.04), at, r.uniform(0.04, 0.3) ** 1.2))
    return far(add(*parts, (bubbles(r, 1.6, 40, 280, 1200), 0.8, 0.22), (plunge(r, 0.8), 2.9, 0.24)), r, 1.4, 5200, 0.28)


def lastdust(r):
    # The sickness leaves someone: one long breath out, easier and easier, and a little dust with it.
    d = 1.9
    t = secs(d)
    n = len(t)
    out = np.clip(t / 0.25, 0, 1) * np.clip((1.7 - t) / 1.2, 0, 1) ** 1.6
    x = throat(r, pink(r, n) * (1 - 0.5 * np.exp(-t / 0.3) * (slow(r, d, 0.03, 0, 1)[:n] > 0.5)), ((480, 1.5, 0.9), (1150, 1.4, 0.7), (2500, 1.4, 0.3))) * out
    return far(x + band(white(r, n), 4500, 9500) * out ** 2 * 0.06, r, 1.0, 5000, 0.25)


def windrise(r):
    # Whirlwind comes: a stream of wind runs off over the ground, drops low, and the roar climbs up out of it.
    d = 3.2
    t = secs(d)
    n = len(t)
    run = np.clip(t / 0.35, 0, 1) * np.clip((1.3 - t) / 0.7, 0, 1)
    up = np.clip((t - 0.5) / 1.5, 0, 1) ** 1.6 * np.clip((d - t) / 0.9, 0, 1)
    beat = 0.7 + 0.3 * np.sin(2 * np.pi * np.cumsum(0.8 + 1.1 * np.clip(t / 2, 0, 1)) / SR)
    x = (band(pink(r, n), 500, 2600) * 0.8 + band(white(r, n), 2600, 7500) * 0.12) * run
    x += (band(pink(r, n), 30, 140) * 1.9 + band(pink(r, n), 140, 900) * beat * 1.0) * up
    put(x, thud(r, 44, 0.16) * 1.1, 1.75, 1.0)
    return far(x, r, 1.8, 3600, 0.3)


def windtear(r):
    # A home in the storm: a beam groans and gives, thatch rips off in handfuls.
    d = 1.8
    t = secs(d)
    n = len(t)
    groan = np.zeros(n)
    at, step_ = 0.05, r.uniform(0.028, 0.04)
    while at < 1.0:
        i = int(at * SR)
        m = min(int(0.02 * SR), n - i)
        groan[i:i + m] += r.normal(size=m) * np.exp(-np.arange(m) / (0.004 * SR)) * r.uniform(0.4, 1)
        at += step_ * r.uniform(0.6, 1.5) * (1.25 - 0.6 * at)
    x = band(groan, 240, 1500) * 2.4
    for _ in range(4):
        rip = swish(r, r.uniform(0.18, 0.36), 1200, 6500, 0.3, 1.4)
        put(x, rip, r.uniform(0.25, 1.2), r.uniform(0.5, 0.9))
    put(x, tick(r, 400, 3800, 0.02, 0.5), r.uniform(0.75, 1.0), 1.1)
    return far(x, r, 1.2, 3800, 0.25)


def windfall(r):
    # The storm lets go: its breath drawn off to nothing, a held moment, then all it carried comes down, small things last.
    d = 5.2
    t = secs(d)
    n = len(t)
    x = (band(pink(r, n), 40, 500) * 1.2 + band(pink(r, n), 500, 2400) * 0.45) * np.clip(1 - t / 0.75, 0, 1) ** 1.7
    for _ in range(46):
        at = 1.15 + r.gamma(1.6, 0.55)
        if at > d - 0.5:
            continue
        put(x, tick(r, r.uniform(180, 500), r.uniform(1400, 3800), r.uniform(0.008, 0.03), 0.5), at, r.uniform(0.12, 0.55))
    for _ in range(9):
        put(x, thud(r, r.uniform(70, 120), 0.045), 1.2 + r.gamma(1.4, 0.4), r.uniform(0.25, 0.6))
    x += band(white(r, n), 2600, 8000) * np.clip((t - 1.4) / 0.8, 0, 1) * np.clip((d - t) / 2.4, 0, 1) ** 2 * (0.5 + 0.5 * slow(r, d, 0.12, 0, 1)[:n]) * 0.05
    return far(x, r, 1.2, 4600, 0.22)


def deepcall(r):
    # Sea's Hunger's cast: water curls round her staff, pours into the ground (0.4 to 0.9 s), and something huge answers from far beneath. (Room is left for her word.)
    d = 3.2
    t = secs(d)
    n = len(t)
    curl = (band(pink(r, n), 250, 1500) * 0.7 + band(white(r, n), 1500, 5000) * 0.1) * np.clip(t / 0.4, 0, 1) * np.clip((0.95 - t) / 0.25, 0, 1) * (0.5 + 0.5 * slow(r, d, 0.09, 0, 1)[:n])
    # (A groan: rough breath through a vast throat that opens and closes; its roughness keeps it from being a note.)
    env = np.clip((t - 0.6) / 0.7, 0, 1) ** 1.5 * np.clip((d - t) / 1.3, 0, 1) ** 1.4
    rough = 0.35 + 0.65 * np.abs(slow(r, d, 0.034, -1, 1))[:n]
    groan = throat(r, pink(r, n) * rough, ((58, 1.5, 1.6), (125, 1.4, 1.2), (290, 1.4, 0.55))) * env
    return far(add((curl, 0, 1.0), (plunge(r, 0.7), 0.5, 0.7), (groan, 0, 1.7), (grains(r, 2.2, 26, 150, 900, 0.2), 0.9, 0.35)), r, 2.0, 2600, 0.34)


def seabite(r):
    # Sea's Hunger: the turf tears (0 to 1.3 s) as the waves climb, they fall together on it (1.8 s), the column bursts up and rains down.
    d = 6.4
    t = secs(d)
    n = len(t)
    tear = np.clip(t / 0.08, 0, 1) * np.clip((1.7 - t) / 0.9, 0, 1)
    ripped = band(pink(r, n), 90, 1300) * (0.2 + 0.8 * slow(r, d, 0.03, 0, 1)[:n] ** 3) * tear
    climb = np.clip((t - 0.35) / 1.35, 0, 1) ** 1.8 * np.clip((1.95 - t) / 0.18, 0, 1)
    rise = (band(pink(r, n), 60, 600) + band(pink(r, n), 600, 2600) * 0.5) * climb
    hit = np.clip((t - 1.78) / 0.03, 0, 1) * np.exp(-np.maximum(0, t - 1.85) / 0.85)
    churn = 0.55 + 0.45 * slow(r, d, 0.06, 0, 1)[:n]
    crash = (band(pink(r, n), 32, 380) * 1.6 + band(pink(r, n), 380, 2200) * 0.85 * churn + band(white(r, n), 2200, 7500) * 0.2 * churn) * hit
    rain = band(white(r, n), 1100, 6800) * np.clip((t - 2.5) / 0.9, 0, 1) * np.clip((d - t) / 2.6, 0, 1) ** 1.3 * (0.4 + 0.6 * slow(r, d, 0.05, 0, 1)[:n]) * 0.24
    parts = [(ripped, 0, 1.3), (grains(r, 2.4, 70, 110, 1000, 0.4), 0.1, 0.9), (rise, 0, 0.9), (crash, 0, 1.3), (rain, 0, 1.0), (thud(r, 40, 0.24), 1.78, 1.5)]
    for at in 2.3 + r.random(9) * 1.8:  # (slabs of turf going under)
        parts.append((plunge(r, r.uniform(0.6, 1.0)), at, r.uniform(0.3, 0.6)))
    return far(add(*parts), r, 2.2, 3800, 0.3)


def seaswirl(r):
    # The whirlpool: water sucked round and down, slower and slower, until small waves lap at the new shore.
    d = 13.0
    t = secs(d)
    n = len(t)
    pull = np.clip(t / 0.9, 0, 1) * np.clip((9.6 - t) / 5.5, 0, 1) ** 1.2
    phase = 2 * np.pi * np.cumsum(0.75 - 0.045 * t) / SR
    turn = 0.55 + 0.45 * np.sin(phase)
    deep = band(pink(r, n), 45, 340) * 1.2 * (0.6 + 0.4 * turn)
    suck = band(pink(r, n), 340, 1500) * (0.25 + 0.75 * turn ** 2) * (0.6 + 0.4 * slow(r, d, 0.07, 0, 1)[:n]) * 0.8
    foam = band(white(r, n), 2000, 7000) * (0.4 + 0.6 * (1 - turn)) * 0.09
    parts = [((deep + suck + foam) * pull, 0, 1.0), (bubbles(r, 7.5, 34, 130, 700), 0.4, 0.22)]
    at = 5.2
    while at < d - 1.5:
        lap = swish(r, r.uniform(0.9, 1.4), 220, 2600, 0.3, 1.8)
        parts.append((lap, at, r.uniform(0.3, 0.5)))
        at += r.uniform(1.0, 1.5)
    return far(add(*parts)[:n] * np.clip((d - t) / 1.5, 0, 1), r, 1.5, 3400, 0.26)


def lull(r, d, a, b, turn, many=5):
    """A few close voices humming with shut mouths, more breath than note, leaning from one note to the other and back."""
    t = secs(d)
    x = np.zeros(len(t))
    for _ in range(many):
        lean = 0.5 - 0.5 * np.cos(2 * np.pi * np.clip(t - r.uniform(0, 0.09), 0, None) / turn)
        f = hz(a + (b - a) * lean ** 1.3 + r.normal(0, 0.12)) * (1 + 0.007 * np.sin(2 * np.pi * r.uniform(4, 5.4) * t + r.uniform(0, 6)))
        ph = 2 * np.pi * np.cumsum(f * (1 + 0.004 * slow(r, d, 0.05, -1, 1)[: len(t)])) / SR + r.uniform(0, 6)
        x += sum(np.sin(k * ph) / k ** 1.3 for k in range(1, 7)) * r.uniform(0.7, 1)
    breath = pink(r, len(t))
    return (band(x, 120, 620) * 0.11 + throat(r, breath, ((330, 1.35, 0.8), (900, 1.3, 0.35), (2400, 1.3, 0.12))) * 0.75) * (0.75 + 0.25 * np.sin(2 * np.pi * t / turn))


def wingbeat(r, v=1.0):
    """One beat of great soft wings: air pressed down, and the dust that slides off them."""
    return add((swish(r, 0.5, 45, 420, 0.4, 1.7), 0, 1.7 * v), (swish(r, 0.4, 260, 1500, 0.45, 2.2), 0.05, 0.55 * v), (swish(r, 0.7, 3000, 9000, 0.25, 1.6), 0.2, 0.16 * v))


def flutter(r, d, per_s):
    """Many small wings close by."""
    x = np.zeros(int((d + 0.3) * SR))
    for _ in range(int(d * per_s)):
        at, n, f = d * r.random(), r.integers(3, 9), r.uniform(700, 1900)
        for k in range(n):
            put(x, swish(r, r.uniform(0.022, 0.036), f, f * 2.6, 0.45, 1.5), min(d, at + k * r.uniform(0.036, 0.046)), r.uniform(0.15, 0.6) * np.sin(np.pi * (k + 1) / (n + 1)))
    return x


def mothsong(r):
    # Trance Song's cast: a breath in, then a hum that sways between two notes while small wings leave her hand. (Room is left for her word.)
    d = 2.9
    t = secs(d)
    n = len(t)
    hum = lull(r, d, 53, 56, 1.15)[:n] * np.clip((t - 0.3) / 0.45, 0, 1) * np.clip((d - t) / 1.1, 0, 1)
    rush = np.clip((np.arange(int(1.9 * SR)) / SR) / 0.5, 0, 1) * np.clip((1.9 - np.arange(int(1.9 * SR)) / SR) / 0.9, 0, 1)
    fl = flutter(r, 1.9, 26)[: len(rush)] * rush
    return far(add((swish(r, 0.6, 500, 3200, 0.7, 1.5), 0, 0.4), (hum, 0, 1.0), (fl, 0.5, 0.55)), r, 2.6, 3000, 0.42)


def mothwings(r):
    # The great moth beats its wings three times (0.35, 0.8, 1.25 s), the hum goes on beneath, a whisper takes them, and it breaks up into small wings (1.6 s on).
    d = 4.6
    t = secs(d)
    n = len(t)
    parts = [(wingbeat(r, v), at - 0.18, 1.0) for at, v in ((0.35, 0.85), (0.8, 0.95), (1.25, 1.15))]
    parts.append((lull(r, d, 48, 51, 1.8)[:n] * np.clip(t / 0.4, 0, 1) * np.clip((d - t) / 2.2, 0, 1), 0, 0.75))
    at = 1.35
    while at < 2.7:  # (breathed syllables, no words)
        m, c = r.uniform(0.12, 0.24), r.uniform(1500, 3900)
        parts.append((swish(r, m, c * 0.55, c * 1.5, r.uniform(0.25, 0.5), 1.4), at, 0.42 * np.sin(np.pi * (at - 1.3) / 1.5)))
        at += m * r.uniform(0.6, 0.9)
    fl = flutter(r, 2.4, 30)
    parts.append((fl * np.linspace(1, 0, len(fl)) ** 0.8, 1.55, 0.6))
    return far(add(*parts), r, 2.4, 3200, 0.36)


def mothwake(r):
    # It lets go: small wings lift off, one breath out, a trickle of dust.
    d = 1.8
    fl = flutter(r, 0.9, 12)
    return far(add((fl * np.linspace(1, 0, len(fl)), 0, 0.8), (swish(r, 0.9, 350, 2100, 0.25, 1.5), 0.1, 0.6), (swish(r, 1.1, 3000, 8000, 0.3, 1.8), 0.4, 0.14), (np.zeros(int(d * SR)), 0, 0)), r, 1.6, 3400, 0.36)


def darkbreath(r):
    # Shadow Host's cast: one long breath drawn in, dark and close, and a deep rumble that grows under it and stops with it. (Room is left for her word.)
    d = 3.0
    t = secs(d)
    n = len(t)
    u = np.clip(t / 2.75, 0, 1)
    env = u ** 1.7 * np.clip((2.9 - t) / 0.22, 0, 1)
    air = throat(r, white(r, n) * slow(r, d, 0.09, 0.7, 1)[:n], ((480, 1.5, 0.9), (1250, 1.35, 0.7), (2700, 1.3, 0.35))) * env
    low = band(pink(r, n), 24, 95) * slow(r, d, 0.16, 0.4, 1)[:n] * u ** 1.2 * np.clip((3.0 - t) / 0.25, 0, 1)
    ink = add(*[(swish(r, r.uniform(0.35, 0.7), 260, 1500, 0.7, 1.6), r.uniform(0.6, 2.1), r.uniform(0.12, 0.3)) for _ in range(9)])
    return far(add((air / np.abs(air).max(), 0, 0.8), (low / np.abs(low).max(), 0, 1.25), (ink, 0, 0.5)), r, 2.4, 2200, 0.32)


def hostclimb(r):
    # They climb out: the ground gives a deep heave, nails and shields scrape over stone, one after another, and the dark runs off them.
    d = 3.4
    t = secs(d)
    n = len(t)
    low = band(pink(r, n), 26, 110) * slow(r, d, 0.13, 0.3, 1)[:n] * np.clip(t / 0.12, 0, 1) * np.exp(-t / 1.1)
    parts = [(low / np.abs(low).max(), 0, 1.3)]
    for i in range(11):  # (scrapes: noise that catches and slips)
        m = r.uniform(0.28, 0.6)
        k = len(secs(m))
        catch = np.abs(slow(r, m, 0.013, -1, 1)[:k]) ** 1.6
        c = r.uniform(420, 1300)
        parts.append((band(white(r, k), c * 0.6, c * 2.1) * catch * np.sin(np.pi * np.linspace(0, 1, k)) ** 0.7, 0.12 + 1.5 * r.random(), r.uniform(0.25, 0.6)))
        parts.append((band(pink(r, k), 90, 320) * np.sin(np.pi * np.linspace(0, 1, k)) ** 2, 0.12 + 1.5 * r.random(), r.uniform(0.2, 0.45)))
    parts.append((grains(r, 1.9, 40, 140, 900, 0.5), 0.25, 0.5))
    parts += [(swish(r, r.uniform(0.4, 0.7), 180, 1300, 0.3, 1.6), at, 0.4) for at in (1.2, 1.5, 1.75)]
    return far(add(*parts), r, 2.2, 2600, 0.3)


def emptycloak(r):
    # One of them struck: cloth that splits with nobody in it, and dry ash that sinks away.
    k = len(secs(0.24))
    rip = band(white(r, k), 500, 2600) * np.abs(slow(r, 0.24, 0.006, -1, 1)[:k]) * np.linspace(1, 0, k) ** 1.3
    return far(add((swish(r, 0.34, 110, 900, 0.18, 1.5), 0, 1.3), (rip, 0.01, 0.55), (swish(r, 0.9, 700, 3600, 0.15, 1.8), 0.1, 0.3), (grains(r, 0.9, 60, 900, 3200, 0.8), 0.12, 0.22)), r, 0.9, 3000, 0.22)


def split(r, big=1.0):
    # Rock that breaks: a dry crack that runs, tearing from break to break, with the weight of it under it.
    m = r.uniform(0.35, 0.6)
    k = len(secs(m))
    run = np.zeros(k)
    at = 0.0
    while at < m * 0.8:
        i = int(at * SR)
        w = len(secs(r.uniform(0.006, 0.03)))
        run[i: i + w] += (white(r, w) * np.linspace(1, 0, w) ** 2)[: k - i] * r.uniform(0.3, 1) * (1 - at / m)
        at += r.exponential(0.028)
    t = secs(0.7)
    body = band(pink(r, len(t)), 34, 210) * np.minimum(1, t / 0.006) * np.exp(-t / 0.15)
    return add((band(run, 380, 2600), 0, 0.9), (body / np.abs(body).max(), 0, 1.1 * big))


def deepgroan(r):
    # Earthshake's cast: far below something turns over: a long slow groan of rock on rock, pebbles that tremble, and her staff's blow (1.4 s).
    d = 2.9
    t = secs(d)
    n = len(t)
    slip = np.abs(slow(r, d, 0.05, -1, 1)[:n]) ** 0.7 * (0.35 + 0.65 * np.abs(slow(r, d, 0.011, -1, 1)[:n]))
    groan = (band(pink(r, n), 42, 150) + 0.55 * band(pink(r, n), 180, 420)) * slip * np.clip(t / 0.9, 0, 1) ** 1.3 * np.clip((d - t) / 1.2, 0, 1)
    rattle = grains(r, 1.35, 60, 1100, 4200, 0.4)
    rattle = rattle * np.linspace(0.1, 1, len(rattle))
    k = secs(1.0)
    blow = band(pink(r, len(k)), 30, 190) * np.minimum(1, k / 0.005) * np.exp(-k / 0.17)
    return far(add((groan / np.abs(groan).max(), 0, 1.2), (rattle, 0.1, 0.16), (blow / np.abs(blow).max(), 1.4, 1.5), (split(r, 0.6), 1.42, 0.35), (grains(r, 0.9, 50, 300, 1800), 1.5, 0.35)), r, 2.4, 2200, 0.3)


def landbreak(r):
    # The land breaks into plates: crack after crack running outward over a rolling roar, plates that knock and grind.
    d = 3.6
    t = secs(d)
    n = len(t)
    roar_ = band(pink(r, n), 24, 120) * slow(r, d, 0.1, 0.4, 1)[:n] * np.minimum(1, t / 0.05) * np.clip((d - t) / 1.4, 0, 1)
    parts = [(roar_ / np.abs(roar_).max(), 0, 1.3), (split(r, 1.4), 0, 1.0)]
    for at in np.cumsum(r.uniform(0.09, 0.34, 11)):
        parts.append((split(r, 0.8), at, r.uniform(0.3, 0.75) * (1 - 0.18 * at)))
    k = len(secs(2.6))
    drag = band(white(r, k), 160, 900) * np.abs(slow(r, 2.6, 0.02, -1, 1)[:k]) ** 1.5 * np.sin(np.pi * np.linspace(0, 1, k))
    parts += [(drag, 0.5, 0.4), (grains(r, 2.6, 60, 180, 1300, 0.6), 0.3, 0.55)]
    return far(add(*parts), r, 2.6, 2600, 0.3)


def riftopen(r):
    # The rifts: one tearing split, the bottom falls out of it, then earth and stones pour down for a long time.
    d = 6.4
    t = secs(d)
    n = len(t)
    deep = band(pink(r, n), 22, 90) * slow(r, d, 0.14, 0.45, 1)[:n] * np.minimum(1, t / 0.03) * (0.35 + 0.65 * np.exp(-t / 1.3)) * np.clip((d - t) / 2.2, 0, 1)
    k = len(secs(5.4))
    u = np.linspace(0, 1, k)
    pour = band(pink(r, k), 200, 1500) * (0.4 + 0.6 * np.abs(slow(r, 5.4, 0.07, -1, 1)[:k])) * np.minimum(1, u / 0.09) * (1 - u) ** 1.5
    parts = [(deep / np.abs(deep).max(), 0, 1.6), (split(r, 1.8), 0, 1.2), (split(r, 1.3), 0.11, 0.9), (split(r, 1.3), 0.3, 0.7), (pour / np.abs(pour).max(), 0.25, 0.5), (grains(r, 5.0, 45, 220, 1700, 0.9), 0.4, 0.7)]
    parts += [(split(r, 1.0), at, 0.3) for at in r.uniform(0.7, 3.2, 5)]
    for at in r.uniform(0.9, 4.2, 7):  # (slabs that land far down: soft and low)
        q = secs(0.6)
        parts.append((band(pink(r, len(q)), 30, 140) * np.minimum(1, q / 0.02) * np.exp(-q / 0.14), at, r.uniform(1.5, 3)))
    return far(add(*parts), r, 3.0, 2300, 0.34)


def firecrack(r):
    # Fire Mountain's cast: her palm meets the earth (1.15 s) and the crack races away, tearing, over a rumble that wakes far below.
    d = 3.0
    t = secs(d)
    n = len(t)
    low = (band(pink(r, n), 24, 95) * 1.4 + band(pink(r, n), 95, 260) * 0.35) * slow(r, d, 0.07, 0.45, 1)[:n] * np.clip((t - 0.5) / 2.0, 0, 1) ** 1.6 * np.clip((d - t) / 0.35, 0, 1)
    parts = [(low / np.abs(low).max(), 0, 1.2), (thud(r, 44, 0.12), 1.15, 0.9), (split(r, 0.9), 1.16, 0.5)]
    for k, at in enumerate(np.cumsum(r.uniform(0.07, 0.17, 9))):
        parts.append((split(r, 0.5), 1.2 + at, 0.22 + 0.05 * k))
    parts += [(crackle(r, 1.5, lambda u: 30 + 50 * u, 900, 4600), 1.2, 0.25), (grains(r, 1.6, 60, 220, 1800, 0.3), 1.2, 0.4)]
    return far(add(*parts), r, 1.8, 2500, 0.28)


def landbirth(r):
    # The land splits and a mountain shoulders out of it (3 s); everything stops at 2.45 s and only a breath is left before the blast.
    d = 3.3
    t = secs(d)
    n = len(t)
    stop = np.where(t < 2.42, 1, np.exp(-np.maximum(0, t - 2.42) / 0.06))
    x = (band(pink(r, n), 22, 105) * 1.6 + band(pink(r, n), 105, 420) * 0.5) * slow(r, d, 0.08, 0.5, 1)[:n] * np.minimum(1, t / 0.06) * (0.5 + 0.5 * np.clip(t / 2.2, 0, 1))
    x = x / np.abs(x).max() * 1.25
    put(x, split(r, 1.6), 0, 1.0)
    for at in np.cumsum(r.uniform(0.08, 0.3, 11)):
        if at < 2.3:
            put(x, split(r, r.uniform(0.7, 1.3)), at, r.uniform(0.35, 0.8))
    put(x, grains(r, 2.4, 70, 150, 1400, 0.3), 0.1, 0.6)
    k = len(secs(2.3))
    drag = band(white(r, k), 130, 800) * np.abs(slow(r, 2.3, 0.025, -1, 1)[:k]) ** 1.4 * np.linspace(0.3, 1, k)
    put(x, drag, 0.1, 0.45)
    x = x[:n] * stop
    put(x, band(pink(r, len(secs(0.55))), 200, 1500) * np.linspace(0, 1, len(secs(0.55))) ** 2.5, 2.55, 0.35)
    return far(x, r, 0.9, 2400, 0.12)


def skyblast(r):
    # The top blows off: one enormous blow without any note, air torn open, then it rolls away over the land while stones come down.
    d = 7.5
    t = secs(d)
    n = len(t)
    blow = band(pink(r, n), 20, 85) * np.minimum(1, t / 0.006) * (np.exp(-t / 0.55) + 0.32 * np.exp(-t / 2.2))
    tear = (band(white(r, n), 180, 2600) * 0.8 + band(white(r, n), 2600, 7000) * 0.25) * np.minimum(1, t / 0.003) * np.exp(-t / 0.2)
    roll = band(pink(r, n), 30, 240) * slow(r, d, 0.13, 0.2, 1)[:n] ** 1.5 * np.clip((t - 0.15) / 0.5, 0, 1) * np.exp(-t / 2.3)
    parts = [(np.tanh(blow / np.abs(blow).max() * 2.2), 0, 1.7), (tear / np.abs(tear).max(), 0, 0.95), (roll / np.abs(roll).max(), 0, 1.0), (split(r, 2.0), 0.0, 1.1), (split(r, 1.6), 0.07, 0.8)]
    parts += [(grains(r, 5.0, 50, 140, 1500, 0.7), 1.0, 0.6), (crackle(r, 4.5, lambda u: 40 * (1 - u) + 4, 800, 4200), 0.5, 0.3)]
    for at in r.uniform(1.4, 4.6, 7):
        parts.append((thud(r, r.uniform(36, 52), 0.12), at, r.uniform(0.25, 0.55)))
    return far(add(*parts) , r, 3.2, 2300, 0.32)


def skypull(r):
    # Last Gathering's call (5 s): the land breathes in. Air is drawn up past her, faster and faster, stones leave the ground; then the staff comes down.
    d = 5.6
    t = secs(d)
    n = len(t)
    up = np.clip(t / 4.9, 0, 1) ** 2.1 * np.where(t < 4.86, 1, np.exp(-np.maximum(0, t - 4.86) / 0.03))
    deep = band(pink(r, n), 22, 90) * 1.5 * slow(r, d, 0.12, 0.5, 1)[:n]
    wind = np.zeros(n)
    for k, (lo, hi) in enumerate(((160, 420), (380, 1000), (900, 2600), (2200, 6500))):  # (it climbs: each higher breath comes in later)
        wind += band(pink(r, n), lo, hi) * np.clip((t - 0.9 * k) / 2.2, 0, 1) * slow(r, d, 0.18, 0.35, 1)[:n] * (0.9, 0.8, 0.6, 0.35)[k]
    x = (deep / np.abs(deep).max() * 0.9 + wind / np.abs(wind).max()) * up
    put(x, grains(r, 3.6, 34, 160, 1500, 0.1)[::-1] * np.linspace(0.2, 1, int(3.6 * SR)), 1.1, 0.5)
    put(x, crackle(r, 3.4, lambda u: 8 + 30 * u, 900, 4200), 1.4, 0.16)
    put(x, thud(r, 38, 0.3), 5.0, 1.5)
    put(x, split(r, 1.4), 5.0, 0.8)
    return far(x, r, 2.4, 2300, 0.28)


def tornaway(r):
    # Everyone is torn off the face of the land: one blow, a great rush up into the sky, and 1.7 s later they come down like hail.
    d = 4.2
    t = secs(d)
    n = len(t)
    blow = band(pink(r, n), 20, 90) * np.minimum(1, t / 0.006) * np.exp(-t / 0.5)
    rush = (band(pink(r, n), 250, 1200) + band(white(r, n), 1200, 5200) * 0.3) * np.exp(-((t - 0.55) / 0.42) ** 2) * slow(r, d, 0.05, 0.4, 1)[:n]
    fall = (band(pink(r, n), 200, 900) + band(white(r, n), 900, 3800) * 0.25) * np.exp(-((t - 1.55) / 0.2) ** 2)
    parts = [(np.tanh(blow / np.abs(blow).max() * 2), 0, 1.5), (rush / np.abs(rush).max(), 0, 0.9), (fall / np.abs(fall).max(), 0, 0.6), (split(r, 1.6), 0, 0.8)]
    for at in 1.7 + np.abs(r.normal(0, 0.16, 22)):
        parts.append((thud(r, r.uniform(36, 62), 0.09), at, r.uniform(0.2, 0.6)))
    return far(add(*parts), r, 3.0, 2500, 0.32)


def stonerise(r):
    # Great stones shoulder out of the ground one after another (2 s): each a crack, a grind and the weight as it stands.
    x = np.zeros(int(3.6 * SR))
    for k, at in enumerate(np.linspace(0.05, 1.6, 12) + r.uniform(0, 0.08, 12)):
        v = r.uniform(0.5, 1)
        put(x, split(r, r.uniform(0.8, 1.3)), at, 0.55 * v)
        m = secs(0.5)
        put(x, band(pink(r, len(m)), 60, 520) * np.abs(slow(r, 0.5, 0.02, -1, 1)[:len(m)]) * np.sin(np.pi * m / 0.5) ** 0.7, at, 0.55 * v)
        put(x, thud(r, r.uniform(34, 46), 0.16), at + 0.5, 0.8 * v)
    put(x, grains(r, 3.0, 60, 130, 1300, 0.5), 0.2, 0.6)
    return far(x, r, 2.2, 2300, 0.28)


def ringfire(r):
    # The wall of fire between the stones: broad and low, it breathes, and spits now and then.
    d = 7.0
    t = secs(d)
    n = len(t)
    x = (band(pink(r, n), 30, 150) * 1.1 + band(pink(r, n), 150, 800) * 0.9 + band(pink(r, n), 800, 3000) * 0.22) * (0.6 + 0.4 * slow(r, d, 0.5, 0, 1)[:n]) * (0.75 + 0.25 * np.abs(slow(r, d, 0.05, -1, 1)[:n]))
    x = x / np.abs(x).max()
    put(x, crackle(r, d - 0.4, lambda u: 22, 1000, 5200), 0.1, 0.25)
    return far(x[:n] * np.clip(t / 0.8, 0, 1) * np.clip((d - t) / 0.9, 0, 1), r, 1.6, 2600, 0.24, 0.6)


def lightburst(r):
    # It is decided: the light runs in over the ground (0.7 s), holds its breath, and goes up through the sky; the air falls back slowly after it.
    d = 6.5
    t = secs(d)
    n = len(t)
    rush = band(pink(r, n), 180, 3200) * np.clip(t / 0.64, 0, 1) ** 2.4 * np.where(t < 0.64, 1, np.exp(-np.maximum(0, t - 0.64) / 0.02))
    u = np.maximum(0, t - 0.7)
    on = (t >= 0.7) * 1.0
    blow = band(pink(r, n), 20, 88) * on * (np.exp(-u / 0.6) + 0.3 * np.exp(-u / 2))
    tear = (band(white(r, n), 200, 2800) * 0.8 + band(white(r, n), 2800, 8000) * 0.3) * on * np.exp(-u / 0.32)
    air = band(pink(r, n), 500, 4200) * on * np.clip(u / 0.7, 0, 1) * np.exp(-u / 1.7) * slow(r, d, 0.2, 0.4, 1)[:n]
    parts = [(rush / np.abs(rush).max(), 0, 0.6), (np.tanh(blow / np.abs(blow).max() * 2.2), 0, 1.7), (tear / np.abs(tear).max(), 0, 0.9), (air / np.abs(air).max(), 0, 0.5), (split(r, 1.6), 0.7, 0.8), (grains(r, 3.4, 40, 130, 1200, 0.6), 2.0, 0.6)]
    return far(add(*parts), r, 3.4, 2600, 0.34)


def fireroar(r):
    # It pours: a steady roar from the crater that heaves, gusts of fire, lava that slaps and bubbles, thunder in the ash.
    d = 7.0
    t = secs(d)
    n = len(t)
    gust = 0.45 + 0.55 * np.abs(slow(r, d, 0.32, -1, 1)[:n])
    x = (band(pink(r, n), 24, 130) * 1.6 + band(pink(r, n), 130, 700) * 0.75 + band(pink(r, n), 700, 2600) * 0.2) * gust * (0.78 + 0.22 * np.abs(slow(r, d, 0.04, -1, 1)[:n]))
    x = x / np.abs(x).max()
    for at in r.uniform(0.2, d - 0.9, 17):  # (thick bubbles that burst: soft slaps, no note)
        q = secs(0.26)
        put(x, band(pink(r, len(q)), 90, r.uniform(420, 900)) * np.minimum(1, q / 0.012) * np.exp(-q / r.uniform(0.03, 0.07)), at, r.uniform(0.6, 1.5))
    for at in r.uniform(0.6, 5.0, 2):
        put(x, split(r, 0.6), at, 0.4)
        put(x, thud(r, 40, 0.3), at + 0.03, 0.35)
    put(x, crackle(r, d - 0.4, lambda u: 16, 900, 4800), 0.1, 0.22)
    return far(x[:n] * np.clip(t / 0.7, 0, 1) * np.clip((d - t) / 0.9, 0, 1), r, 1.8, 2400, 0.26, 0.6)


def rockcool(r):
    # It is over: the roar sinks away, and the black rock ticks and cracks as it cools, steam sighing out of it.
    d = 8.0
    t = secs(d)
    n = len(t)
    x = band(pink(r, n), 24, 150) * np.exp(-t / 1.6) * 1.2
    x = x / np.abs(x).max() * 0.8 + band(pink(r, n), 900, 4200) * np.abs(slow(r, d, 0.4, -1, 1)[:n]) ** 1.6 * 0.1 * np.clip(t / 1.5, 0, 1)
    at = 0.4
    while at < d - 1.2:
        put(x, tick(r, r.uniform(500, 1100), r.uniform(2400, 5200), r.uniform(0.004, 0.018), 0.12), at, r.uniform(0.15, 0.8))
        if r.random() < 0.14:
            put(x, split(r, 0.35), at, 0.3)
        at += r.exponential(0.13)
    return far(x[:n] * np.clip((d - t) / 2.0, 0, 1), r, 1.8, 3200, 0.28, 0.6)


def hearthbreath(r):
    # Ember Rain's cast: a great fire draws breath and is blown on: air pulled in, then it takes, with sparks that race up.
    d = 3.4
    t = secs(d)
    n = len(t)
    pull = np.clip(t / 0.95, 0, 1) ** 2.2 * (t < 0.95) + np.exp(-np.maximum(0, t - 0.95) / 0.05) * (t >= 0.95)
    take = np.clip((t - 0.9) / 0.16, 0, 1) * np.exp(-np.maximum(0, t - 1.15) / 0.85)
    flutter = 0.6 + 0.4 * np.abs(slow(r, d, 0.045, -1, 1)[:n])
    x = band(pink(r, n), 260, 2400) * pull * 0.7 + (band(pink(r, n), 34, 210) * 1.7 + band(pink(r, n), 210, 1300) * 0.7) * take * flutter
    put(x, crackle(r, 1.9, lambda u: 60 * (1 - u) + 5, 1300, 6500), 0.55, 0.4)
    return far(x * np.clip((d - t) / 0.5, 0, 1), r, 1.6, 3000, 0.3, 0.5)


def coalburst(r):
    # A burning coal as big as a boulder strikes: a heavy dull blow, the crack of it breaking, fire that bursts out, pieces that knock and roll.
    k = secs(1.3)
    n = len(k)
    gust = (band(pink(r, n), 70, 420) + band(pink(r, n), 420, 2200) * 0.45) * np.minimum(1, k / 0.012) * np.exp(-k / 0.2) * (0.7 + 0.3 * np.abs(slow(r, 1.3, 0.03, -1, 1)[:n]))
    parts = [(thud(r, r.uniform(42, 54), 0.13), 0, 1.0), (split(r, r.uniform(0.7, 1.1)), 0.005, 0.75), (gust / np.abs(gust).max(), 0.02, 0.9), (grains(r, 1.5, 30, 260, 2000, 0.8), 0.12, 0.5), (crackle(r, 1.1, lambda u: 45 * (1 - u) + 4, 1200, 6000), 0.1, 0.3)]
    return far(add(*parts), r, 1.4, 2600, 0.28, 0.6)


def ashfall(r):
    # After it: the fire lets out its breath, and ash comes down on hot ground, soft, with a last tick here and there.
    d = 6.5
    t = secs(d)
    n = len(t)
    out = band(pink(r, n), 60, 620) * np.exp(-t / 0.9) * np.minimum(1, t / 0.15) * 1.3
    ash = band(white(r, n), 1200, 4800) * slow(r, d, 0.3, 0.25, 1)[:n] * 0.11 * np.minimum(1, t / 1.2)
    x = out + ash
    put(x, crackle(r, d - 1.2, lambda u: 5, 700, 3600), 0.5, 0.16)
    return x * np.clip((d - t) / 2.6, 0, 1)


def drakevoice(r, d, low, rise, breath=1.0):
    """The Night Drake's throat: a torn growl far down, mostly breath and grit, that swells and sinks (no note in it)."""
    t = secs(d)
    n = len(t)
    u = t / d
    f = low * (1 + rise * np.sin(np.pi * u ** 0.7) ** 0.7) * (1 + 0.11 * slow(r, d, 0.028, -1, 1)[:n] + 0.05 * slow(r, d, 0.13, -1, 1)[:n])
    ph = 2 * np.pi * np.cumsum(f) / SR
    x = sum(np.sin(k * ph + 1.1 * np.sin(ph * 0.5) + 0.8 * np.sin(ph * 1.5) + k) / k ** 0.6 for k in range(1, 40))
    gurgle = 0.5 + 0.5 * np.clip(slow(r, d, 0.021, -0.7, 1.4)[:n], 0, 1)
    air = band(pink(r, n), 90, 480) * 0.8 + band(white(r, n), 500, 2300) * 0.55
    return (band(x, 40, 190) * 1.1 + band(x, 260, 640) * 0.8 + band(x, 800, 1500) * 0.35 + air * breath) * gurgle * np.minimum(1, u / 0.09) * np.minimum(1, (1 - u) / 0.38)


def leather(r, v=1.0):
    """One beat of wings as wide as a house: a heavy push of air, the skin that snaps taut."""
    return add((swish(r, 0.62, 28, 260, 0.36, 1.6), 0, 2.2 * v), (swish(r, 0.45, 180, 1100, 0.4, 2.2), 0.04, 0.6 * v), (tick(r, 180, 1500, 0.03, 0.3), 0.2, 0.32 * v), (grains(r, 0.4, 22, 500, 2600, 0.5), 0.26, 0.1 * v))


def rending(r, d, dense):
    """Thick cloth torn slowly: threads that part, faster and faster."""
    x = np.zeros(int((d + 0.2) * SR))
    at = 0.0
    while at < d:
        put(x, tick(r, r.uniform(250, 700), 4200, r.uniform(0.003, 0.012), 0.08), at, r.uniform(0.3, 1))
        at += r.exponential(1 / (dense * (0.25 + at / d)))
    return x


def nighttear(r):
    # Night Drake's cast: the day is drawn away like a breath, the dark tears, something vast beats behind it; at 1.5 s it is through and roars. (Room is left for her word.)
    d = 3.6
    t = secs(d)
    n = len(t)
    drawn = band(pink(r, n), 120, 1500) * np.clip(t / 1.1, 0, 1) ** 2 * np.exp(-np.maximum(0, t - 1.1) / 0.12) * 0.6
    under = band(pink(r, n), 26, 95) * np.clip(t / 0.9, 0, 1) * np.exp(-np.maximum(0, t - 1.5) / 0.7) * 1.1
    return far(add((drawn + under, 0, 1), (rending(r, 1.25, 90), 0.25, 0.55), (leather(r, 0.7), 0.75, 0.6), (thud(r, 40, 0.16), 1.45, 0.9), (rending(r, 0.3, 160), 1.38, 0.8), (drakevoice(r, 1.75, 41, 0.5), 1.5, 1.25), (leather(r), 2.5, 0.8)), r, 2.6, 2300, 0.4)


def drakeroar(r):
    d = r.uniform(2.0, 2.5)
    return far(add((drakevoice(r, d, r.uniform(38, 45), 0.45), 0, 1), (leather(r, 0.6), 0.3, 0.5)), r, 2.6, 2000, 0.45)


def drakewings(r):
    # It goes over: three slow beats, the air it drags along.
    d = 3.7
    t = secs(d)
    x = band(pink(r, len(t)), 60, 700) * np.sin(np.pi * t / d) ** 2 * 0.22
    for k in range(3):
        put(x, leather(r, r.uniform(0.8, 1)), 0.08 + k * 1.16 + r.uniform(-0.03, 0.03))
    return far(x, r, 1.2, 2000, 0.28, 0.5)


def drakefire(r):
    # Its breath: a gulp of air, then a furnace door thrown open, two seconds of it, and fire left running in the grass.
    d = 4.2
    t = secs(d)
    n = len(t)
    on = np.clip((t - 0.2) / 0.14, 0, 1) * np.where(t < 2.0, 1, np.exp(-np.maximum(0, t - 2.0) / 0.35))
    flap = 0.68 + 0.32 * np.abs(slow(r, d, 0.034, -1, 1)[:n]) * (0.8 + 0.2 * slow(r, d, 0.2, -1, 1)[:n])
    x = band(pink(r, n), 300, 1900) * np.clip(t / 0.2, 0, 1) * np.exp(-np.maximum(0, t - 0.2) / 0.03) * 0.5
    x = x + (band(pink(r, n), 32, 170) * 1.9 + band(pink(r, n), 170, 900) * 1.1 + band(pink(r, n), 900, 3800) * 0.42) * on * flap
    put(x, drakevoice(r, 1.8, 40, 0.15, 0.4), 0.2, 0.55)
    put(x, crackle(r, d - 1.2, lambda u: 70 * (1 - u) + 6, 1000, 5600), 0.8, 0.38)
    return far(x * np.clip((d - t) / 1.0, 0, 1), r, 1.6, 2600, 0.28, 0.5)


def drakebite(r):
    # Its jaws shut (0.02 s), earth flies, and it beats its way up again.
    parts = [(tick(r, 350, 3200, 0.02, 0.4), 0.02, 0.9), (tick(r, 200, 1400, 0.03, 0.3), 0.055, 0.8), (thud(r, 46, 0.12), 0.03, 0.9), (grains(r, 1.0, 45, 250, 2300, 0.8), 0.08, 0.45), (swish(r, 0.5, 60, 900, 0.2, 1.8), 0, 1.2), (drakevoice(r, 0.8, 47, 0.2, 0.7), 0.35, 0.45)]
    parts += [(leather(r), at, 0.9 - 0.2 * k) for k, at in enumerate((0.42, 1.3))]
    return far(add(*parts), r, 1.4, 2300, 0.28, 0.6)


def drakefall(r):
    # Shot down: a broken cry as it drops, the crash (1.15 s), a long furrow ploughed through earth, then it burns.
    d = 6.4
    t = secs(d)
    n = len(t)
    plough = (band(pink(r, n), 34, 300) * 1.3 + band(pink(r, n), 300, 1600) * 0.4) * np.clip((t - 1.15) / 0.05, 0, 1) * np.exp(-np.maximum(0, t - 1.2) / 0.65) * (0.65 + 0.35 * np.abs(slow(r, d, 0.05, -1, 1)[:n]))
    burn = (band(pink(r, n), 60, 600) * 0.5) * np.clip((t - 2.2) / 1.5, 0, 1) * np.clip((d - t) / 1.8, 0, 1) * (0.7 + 0.3 * np.abs(slow(r, d, 0.06, -1, 1)[:n]))
    return far(add((plough + burn, 0, 1), (drakevoice(r, 1.35, 52, 0.3), 0, 0.9), (thud(r, 36, 0.22), 1.15, 1.7), (split(r, 1.3), 1.17, 0.7), (grains(r, 2.0, 70, 200, 2000, 0.8), 1.3, 0.5), (drakevoice(r, 1.6, 34, 0.05, 1.3), 2.5, 0.35), (crackle(r, 3.4, lambda u: 40 * np.sin(np.pi * u) + 4, 900, 5000), 2.4, 0.4)), r, 2.2, 2200, 0.32, 0.5)


def nightshut(r):
    # Its time is up: a last call, carried off as it goes through, and the dark drawn shut after it.
    d = 3.4
    t = secs(d)
    n = len(t)
    suck = band(pink(r, n), 90, 1100) * np.clip((t - 0.9) / 1.2, 0, 1) ** 2 * np.exp(-np.maximum(0, t - 2.1) / 0.06)
    call = drakevoice(r, 1.7, 40, 0.35)
    call = call * np.exp(-np.maximum(0, secs(1.7)[:len(call)] - 0.9) / 0.35)
    return far(add((suck, 0, 0.9), (rending(r, 0.7, 80), 0.1, 0.45), (call, 0.15, 0.9), (leather(r, 0.7), 0.8, 0.7), (thud(r, 38, 0.1), 2.1, 0.5)), r, 2.4, 1900, 0.42)


EFFECTS = (("chop", chop, 4), ("hammer", hammer, 4), ("dig", dig, 3), ("timber", timber, 2), ("step", step, 5), ("wade", wade, 3), ("cut", cut, 4), ("thump", thump, 4), ("shield", shield, 3), ("hew", hew, 3),
           ("body", body, 3), ("splash", splash, 3), ("hurl", hurl, 3), ("blast", blast, 4), ("raised", raised, 1), ("collapse", collapse, 2), ("alight", alight, 1), ("call", call, 2), ("earth", earth, 2),
           ("water", water, 2), ("twister", twister, 2), ("embers", embers, 1), ("swarm", swarm, 2), ("bolt", bolt, 2), ("spear", spear, 2), ("star", star, 1), ("bless", bless, 2), ("curse", curse, 2), ("leap", leap, 1),
           ("roar", roar, 2), ("great", great, 1), ("swayed", swayed, 1), ("click", click, 2), ("pick", pick, 2), ("order", order, 2), ("place", place, 1), ("good", good, 1), ("note", note_, 1), ("warn", warn, 2),
           ("omen", omen, 1), ("won", won, 1), ("lost", lost, 1), ("skycall", skycall, 2), ("bedded", bedded, 2), ("grind", grind, 2), ("slam", slam, 2), ("wings", wings, 2), ("choir", choir, 2), ("join", join, 2),
           ("whisper", whisper, 2), ("hush", hush, 2), ("growl", growl, 2), ("stir", stir, 2), ("sting", sting, 2), ("warbeat", warbeat, 2), ("warroar", warroar, 2), ("wardrum", wardrum, 2), ("warlast", warlast, 1), ("strike", strike, 3),
           ("beadring", beadring, 2), ("guardian", guardian, 2), ("hideknock", hideknock, 4), ("heldfast", heldfast, 2), ("unweave", unweave, 2),
           ("dustblow", dustblow, 2), ("plague", plague, 2), ("cough", cough, 5), ("lastdust", lastdust, 2), ("stillpool", stillpool, 2), ("upwater", upwater, 2),
           ("windrise", windrise, 2), ("windtear", windtear, 3), ("windfall", windfall, 2),
           ("deepcall", deepcall, 2), ("seabite", seabite, 2), ("seaswirl", seaswirl, 2),
           ("mothsong", mothsong, 2), ("mothwings", mothwings, 2), ("mothwake", mothwake, 2),
           ("darkbreath", darkbreath, 2), ("hostclimb", hostclimb, 2), ("emptycloak", emptycloak, 3),
           ("deepgroan", deepgroan, 2), ("landbreak", landbreak, 2), ("riftopen", riftopen, 2),
           ("hearthbreath", hearthbreath, 2), ("coalburst", coalburst, 4), ("ashfall", ashfall, 1),
           ("skypull", skypull, 2), ("tornaway", tornaway, 1), ("stonerise", stonerise, 1), ("ringfire", ringfire, 2), ("lightburst", lightburst, 1), ("firecrack", firecrack, 2), ("landbirth", landbirth, 1), ("skyblast", skyblast, 1), ("fireroar", fireroar, 2), ("rockcool", rockcool, 1), ("nighttear", nighttear, 2), ("drakeroar", drakeroar, 2), ("drakewings", drakewings, 2), ("drakefire", drakefire, 2), ("drakebite", drakebite, 2), ("drakefall", drakefall, 1), ("nightshut", nightshut, 1))


def level(x, struck=False):
    """The same loudness for every file (its louder quarter seconds; a blow: its loudest), and no peak cut off hard."""
    n = SR // 4
    y = np.pad(x, (0, -len(x) % n)).reshape(-1, n)
    ref = np.percentile(np.sqrt((y ** 2).mean(axis=1)), 100 if struck else 85)
    if struck:  # (its silent end is left off)
        loud = np.nonzero(np.abs(x) > np.abs(x).max() * 0.004)[0]
        x = x[: loud[-1] + 1]
    x = x * 10 ** (REF_DB / 20) / ref
    over = np.abs(x) > 0.5
    x[over] = np.sign(x[over]) * (0.5 + 0.45 * np.tanh((np.abs(x[over]) - 0.5) / 0.45))
    edge = int((0.001 if struck else 0.01) * SR)
    end = min(int(0.06 * SR), len(x) // 4)
    x[:edge] *= np.linspace(0, 1, edge)
    x[-end:] *= np.linspace(1, 0, end)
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

DOINGS = {f"{name}{i + 1}" for name, _, count in EFFECTS for i in range(count)}
for k, (name, f, count) in enumerate(EFFECTS):
    JOBS.update({f"{name}{i + 1}": (f, 5000 + 50 * k + i, ()) for i in range(count)})
# Step 213: the ones made anew so that each says what it is (clear_sounds.py); they take the place of those above.
CLEAR = sounds(sys.modules[__name__])
for name, (f, count) in CLEAR.items():
    JOBS.update({f"{name}{i + 1}": (f, zlib.crc32(name.encode()) % 100000 + i, (i,)) for i in range(count)})
DOINGS |= {f"{name}{i + 1}" for name, (_, count) in CLEAR.items() for i in range(count)}
del JOBS["order1"], JOBS["order2"]
STRUCK = ("kalimba", "balafon", "doum", "tap", "shaker")


def make(name):
    f, seed, args = JOBS[name]
    x = level(f(np.random.default_rng(seed), *args), name in DOINGS or name.startswith(STRUCK))
    file = OUT / f"{name}.mp3"
    sf.write(file, x.astype(np.float32), SR, format="MP3", bitrate_mode="VARIABLE", compression_level=0.55)
    return f"{name:12} {len(x) / SR:5.1f} s  peak {20 * np.log10(np.abs(x).max()):5.1f} dB  {file.stat().st_size // 1024} KB", file.stat().st_size


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(6) as pool:
        done = list(pool.map(make, sys.argv[1:] or JOBS))
    print("\n".join(d[0] for d in done), f"\n{len(done)} files, {sum(d[1] for d in done) / 1e6:.1f} MB")
