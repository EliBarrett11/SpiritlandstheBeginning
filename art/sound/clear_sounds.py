"""Step 213: a sound of its own for each cause, so that it is known by ear (Elliott: "the sound didn't really match the
reason for the sound"). Used by make_sounds.py, whose tools it borrows; seeds go by name here, so the order is free.

The first instant says what is struck: wood is a dry knock, steel a bite, flesh a flat smack, earth a dull thud, fire a
breath of air. Horns are left to danger (warn) and victory.

NOTHING STRUCK HOLDS A PITCH (Elliott: "a strange bong sound like an instrument, that always sounds bad ... like a steel
drum"). It came from building blows out of a few pure tones, which make_sounds.py's `ring`, `crumble` and `drumhit` still
do for the spells' older sounds. `ring` here is noise shaped to the same places, gone in a few swings.
"""
import numpy as np


def sounds(m):
    SR, secs, band, white, pink, slow, put, hz = m.SR, m.secs, m.band, m.white, m.pink, m.slow, m.put, m.hz
    tick, swish, add, far, bubbles = m.tick, m.swish, m.add, m.far, m.bubbles
    PRE = int(0.05 * SR)

    def push(f, k, d=0.3, drop=1.0):
        """The weight of a blow: two or three swings, sinking as they go."""
        t = secs(d)
        return np.sin(2 * np.pi * (f * t + drop * (1 - np.exp(-t / 0.012)))) * np.exp(-t / min(k, 2.4 / f)) * np.minimum(1, t / 0.001)

    def ring(r, freqs, decays, d, vols=None):
        """What is struck answers: noise round each place, without a pitch, the higher the sooner gone."""
        t = secs(d)
        x = np.zeros(len(t))
        for i, (f, k) in enumerate(zip(freqs, decays)):
            v = vols[i] if vols else 1 / (i + 1)
            y = band(white(r, len(t) + PRE), f * 0.66, f * 1.5)[PRE:]
            x += y * 0.7 / np.sqrt(f * 0.84 / (SR / 2)) * np.exp(-t / min(k, 9 / f)) * v
            if f < 170:
                x += push(f, k, d) * v
        return x * np.minimum(1, t / 0.0008)

    def thock(r, lo, hi, k, d=0.35):
        """Solid wood struck: everything from lo to hi at once, the high of it gone first."""
        t = secs(d)
        x, f = np.zeros(len(t)), lo
        while f < hi:
            x += band(white(r, len(t) + PRE), f, f * 1.5)[PRE:] / np.sqrt(f * 0.5 / (SR / 2)) * np.exp(-t / (k * (lo / f) ** 0.55)) * (lo / f) ** 0.35
            f *= 1.5
        return x * 0.5 * np.minimum(1, t / 0.0006)

    def drumhit(r, f=60):
        """A slack hide drum: the weight and the slap, no note."""
        return add((push(f, 0.09, 0.5, 1.6), 0, 1), (thock(r, f * 1.6, 900, 0.05, 0.4), 0, 0.5), (tick(r, 200, 1800, 0.012, 0.2), 0, 0.5))

    def crumble(r, d, per_s, lo, hi, fade=1.0):
        """Bits coming to rest, fewer and fewer: dry, no tone in any."""
        x = np.zeros(int(d * SR))
        for _ in range(int(per_s * d)):
            f = np.exp(r.uniform(np.log(lo), np.log(hi)))
            put(x, tick(r, f, f * 4, r.uniform(0.004, 0.014), 0.09), min(d * r.random() ** (1 + fade), d - 0.09), r.uniform(0.1, 1) ** 1.6)
        return x

    def scrape(r, d, lo, hi):
        """One rough thing dragged over another."""
        t = secs(d)
        return band(white(r, len(t)), lo, hi) * slow(r, d, 0.012, 0.15, 1)[: len(t)] ** 1.5 * np.sin(np.pi * np.minimum(1, t / d + 0.04)) ** 0.7

    def clap(r):
        return add(*((tick(r, 700, 4200, 0.006 if j < 2 else 0.03, 0.2), j * 0.009 + r.uniform(0, 0.003), 0.7 + 0.2 * j) for j in range(3)))

    def snap(r, lo=1500, hi=9000, k=0.006):
        """The crisp edge of a blow."""
        return tick(r, lo, hi, k, 0.08)

    def splinters(r, d, per_s, lo=900, hi=5500):
        x = np.zeros(int(d * SR))
        for _ in range(int(per_s * d)):
            at = d * r.random() ** 1.8
            put(x, tick(r, lo, hi, r.uniform(0.002, 0.008), 0.06), min(at, d - 0.06), r.uniform(0.15, 1) ** 1.5)
        return x

    def peg(r, k):
        """A wooden peg knocked in: dry and very short."""
        return add((thock(r, 330 * k, 2600, 0.02, 0.2), 0, 1.2), (snap(r, 1800, 7000, 0.004), 0, 0.7))

    def throats(r, notes, d, slide=lambda u: 0 * u, bright=950):
        """A few voices on one vowel; `slide` bends them (half steps, u from 0 to 1)."""
        t = secs(d)
        x = np.zeros(len(t))
        for n in notes:
            for _ in range(4):
                f = hz(n + r.normal(0, 0.08) + slide(t / d)) * (1 + 0.006 * np.sin(2 * np.pi * r.uniform(4.3, 5.6) * t + r.uniform(0, 6)))
                ph = 2 * np.pi * np.cumsum(f) / SR + r.uniform(0, 6)
                x += sum(np.sin(k * ph) / k for k in range(1, 10))
        return (band(x, 260, 700) + band(x, bright * 0.8, bright * 1.4) * 1.5 + band(x, 2200, 3000) * 0.3) * np.minimum(1, t / 0.12) * np.minimum(1, (d - t) / (0.35 * d)) * 0.08

    def flame(r, d, up=0.04, k=0.2):
        t = secs(d)
        flap = 0.75 + 0.25 * np.sin(2 * np.pi * 17 * t + 2 * np.sin(2 * np.pi * 3 * t))
        return (band(pink(r, len(t)), 90, 900) + band(white(r, len(t)), 900, 4500) * 0.22) * flap * np.minimum(1, t / up) * np.exp(-np.maximum(0, t - up) / k)

    def hissing(r, d, k):
        t = secs(d)
        return band(white(r, len(t)), 2200, 9000) * np.minimum(1, t / 0.015) * np.exp(-t / k) * slow(r, d, 0.05, 0.5, 1)[: len(t)]

    def rattle(r, d, peak=0.3, per_s=95):
        """Seeds in a gourd."""
        x = np.zeros(int(d * SR))
        for _ in range(int(per_s * d)):
            at = r.uniform(0, d - 0.03)
            u = at / d
            put(x, tick(r, 3200, 9000, r.uniform(0.002, 0.005), 0.03), at, r.uniform(0.3, 1) * (u / peak if u < peak else (1 - u) / (1 - peak)) ** 1.2)
        return x

    # ---- work

    def hammer(r, i):
        # A mallet on an upright: the post takes it, then the frame it stands in.
        k = r.uniform(0.9, 1.12)
        return far(add((push(118 * k, 0.03), 0, 0.8), (thock(r, 190 * k, 2400, 0.034), 0, 1.3), (snap(r, 1500, 6000, 0.004), 0, 0.7), (thock(r, 260 * k, 1200, 0.025), 0.035, 0.25)), r, 0.4, 3500, 0.16)

    def beam(r, i):
        # A timber dragged up and dropped into its place: scrape, then clunk, clunk.
        return far(add((scrape(r, 0.42, 350, 2600), 0, 0.55), (push(92, 0.03), 0.4, 1), (thock(r, 130, 1900, 0.05), 0.4, 1.4), (snap(r, 1200, 5000, 0.006), 0.4, 0.5), (thock(r, 170, 1700, 0.04), 0.4 + 0.13 + 0.03 * i, 0.8)), r, 0.5, 3000, 0.18)

    def chop(r, i):
        # Steel driven deep into a trunk: a bite, and the whole tree's dull thud under it.
        k = r.uniform(0.9, 1.1)
        return far(add((push(82 * k, 0.04), 0, 2.6), (thock(r, 115 * k, 1000, 0.055), 0, 1.8), (tick(r, 1100, 5200, 0.006, 0.08), 0, 0.9), (scrape(r, 0.07, 1800, 5000), 0.004, 0.25), (crumble(r, 0.3, 30, 900, 2000), 0.08, 0.14)), r, 0.6, 2600, 0.18)

    def split(r, i):
        # A heavy blow, and the trunk cracks open along the grain.
        k = r.uniform(0.9, 1.08)
        crack = np.zeros(int(0.35 * SR))
        at = 0.0
        while at < 0.22:
            put(crack, tick(r, 700, 6500, r.uniform(0.004, 0.012), 0.06), at, r.uniform(0.4, 1))
            at += r.uniform(0.006, 0.03)
        return far(add((push(74 * k, 0.04), 0, 1.6), (thock(r, 105 * k, 1500, 0.06), 0, 1.4), (tick(r, 700, 5000, 0.01, 0.2), 0, 0.9), (crack, 0.06, 1.2)), r, 0.6, 3500, 0.18)

    def dig(r, i):
        # Two feet landing, a hair apart. Nothing else.
        def foot(k):
            return add((push(72 * k, 0.035), 0, 1.3), (thock(r, 95 * k, 700, 0.035), 0, 1.2))
        k = r.uniform(0.92, 1.1)
        return far(add((foot(k), 0, 1), (foot(k * 1.08), r.uniform(0.018, 0.03), 0.7)), r, 0.25, 1500, 0.08)

    def bleat(r, f):
        d = 0.42
        t = secs(d)
        ph = 2 * np.pi * np.cumsum(f * (1 + 0.05 * np.sin(2 * np.pi * 21 * t)) * (1.08 - 0.25 * (t / d) ** 2)) / SR
        x = sum(np.sin(k * ph) / k ** 0.6 for k in range(1, 14)) * (0.65 + 0.35 * np.sin(2 * np.pi * 21 * t))
        return (band(x, 600, 1100) + band(x, 1700, 2500) * 0.6) * np.sin(np.pi * np.minimum(1, t / d + 0.06)) ** 0.7

    def hunt(r, i):
        # Into hide: dull and close, no ring; only one stroke in three has the cry.
        parts = [(swish(r, 0.12, 700, 4000, 0.85), 0, 0.4), (tick(r, 180, 1500, 0.028, 0.25), 0.1, 1.3), (ring(r, [105, 170], [0.05, 0.03], 0.25), 0.1, 0.8), (tick(r, 1800, 6000, 0.012, 0.1), 0.1, 0.3)]
        if i == 0:
            parts.append((bleat(r, 330), 0.2, 0.35))
        return far(add(*parts), r, 0.5, 3000, 0.18)

    def douse(r, i):
        flap = add((tick(r, 200, 2600, 0.03, 0.2), 0, 1), (swish(r, 0.22, 300, 2400, 0.3), 0, 0.8))
        return far(add((flap, 0, 1), (hissing(r, 0.7, 0.16), 0.03, 0.45)), r, 0.4, 5000, 0.14)

    def doused(r, i):
        return far(add((hissing(r, 2.4, 0.65), 0, 0.8), (bubbles(r, 1.4, 25, 400, 1500), 0.1, 0.25), (band(pink(r, SR), 100, 700) * np.exp(-secs(1) / 0.2), 0, 0.5)), r, 0.8, 5000, 0.2)

    def stone(r, i):
        # Tool on rock: a hard dry crack, chips skipping off.
        return far(add((tick(r, 1500, 9000, 0.007, 0.1), 0, 1.4), (thock(r, 420, 3800, 0.022, 0.2), 0, 1.2), (push(130, 0.02), 0, 0.5), (crumble(r, 0.4, 45, 1800, 3000), 0.05, 0.4)), r, 0.9, 5500, 0.24)

    # ---- fights

    def cut(r, i):
        k = r.uniform(0.93, 1.08)
        return far(add((swish(r, 0.15, 1300, 7500, 0.85, 2), 0, 0.7), (tick(r, 300, 3500, 0.022, 0.25), 0.125, 1), (ring(r, [110 * k, 180 * k], [0.04, 0.03], 0.25), 0.125, 0.7), (ring(r, [2300 * k, 3650 * k, 5400 * k], [0.09, 0.06, 0.04], 0.35), 0.12, 0.3)), r, 0.5, 5000, 0.18)

    def bash(r, i):
        k = r.uniform(0.92, 1.08)
        return far(add((swish(r, 0.16, 200, 1100, 0.85), 0, 0.4), (ring(r, [98 * k, 156 * k, 262 * k, 410 * k], [0.16, 0.13, 0.09, 0.05], 0.6, [1.2, 1, 0.8, 0.5]), 0.13, 1.4), (tick(r, 500, 3500, 0.012, 0.2), 0.13, 0.9)), r, 0.8, 3000, 0.25)

    def punch(r, i):
        return far(add((swish(r, 0.1, 500, 2800, 0.85), 0, 0.3), (tick(r, 700, 3800, 0.009, 0.15), 0.085, 1.5), (tick(r, 180, 900, 0.022, 0.2), 0.085, 1)), r, 0.3, 4000, 0.12)

    def burnhand(r, i):
        return far(add((punch(r, i), 0, 0.8), (flame(r, 0.7, 0.03, 0.14), 0.06, 1.1), (hissing(r, 0.8, 0.18), 0.12, 0.4)), r, 0.5, 4500, 0.16)

    def staff(r, i):
        k = r.uniform(0.94, 1.07)
        beads = rattle(r, 0.35, 0.2, 60)
        return far(add((swish(r, 0.3, 350, 2600, 0.85, 2.5), 0, 0.9), (ring(r, [470 * k, 790 * k, 1390 * k, 2300 * k], [0.06, 0.05, 0.03, 0.02], 0.35, [1, 0.9, 0.7, 0.4]), 0.26, 1.1), (snap(r, 1500, 8000, 0.007), 0.26, 1.2), (beads, 0.27, 0.5)), r, 0.8, 5000, 0.25)

    def whump(r, i):
        # A fireball bursting: air and flame, not an explosion; sparks fall after it.
        t = secs(0.5)
        push = np.sin(2 * np.pi * (70 * t + 1.6 * (1 - np.exp(-t / 0.03)))) * np.exp(-t / 0.09)
        return far(add((push, 0, 0.9), (flame(r, 1.0, 0.012, 0.17), 0, 1.6), (splinters(r, 0.8, 22, 2500, 8000), 0.12, 0.28)), r, 0.8, 3500, 0.2)

    def body(r, i):
        gear = np.zeros(int(0.7 * SR))
        for at in np.cumsum(r.uniform(0.05, 0.13, 4)):
            put(gear, ring(r, [r.uniform(700, 1500), r.uniform(1800, 3200)], [0.02, 0.012], 0.12), at, r.uniform(0.4, 1))
        return far(add((ring(r, [62, 104], [0.09, 0.06], 0.4), 0, 1.2), (tick(r, 150, 1100, 0.05, 0.3), 0, 1), (tick(r, 200, 1400, 0.04, 0.3), 0.14, 0.7), (tick(r, 1500, 5000, 0.05, 0.3), 0.02, 0.2), (gear, 0.1, 0.45)), r, 0.5, 3000, 0.18)

    def swayed(r, i):
        lo = throats(r, (57,), 1.9, lambda u: 5 * np.clip(u * 1.8, 0, 1) ** 1.5)
        hi = throats(r, (69,), 1.9, lambda u: -7 * np.clip(u * 1.8, 0, 1) ** 1.5)
        return far(add((lo, 0, 1), (hi, 0, 0.8)), r, 1.8, 4000, 0.4)

    # ---- buildings

    def raised(r, i):
        glad = [(drumhit(r, f), at, v) for f, at, v in ((104, 0.62, 0.9), (104, 0.84, 0.8), (156, 1.06, 1.2))]
        return far(add((peg(r, 1.0), 0, 0.9), (peg(r, 1.2), 0.2, 1), *glad, (rattle(r, 0.5, 0.1), 1.06, 0.5)), r, 1.0, 4500, 0.25)

    def hew(r, i):
        k = r.uniform(0.9, 1.1)
        return far(add((ring(r, [84 * k, 137 * k, 226 * k], [0.14, 0.1, 0.06], 0.5), 0, 1.5), (tick(r, 400, 4500, 0.025, 0.2), 0, 1.1), (splinters(r, 0.55, 70, 700, 4800), 0.02, 0.8), (ring(r, [310 * k, 480 * k], [0.05, 0.03], 0.25), 0.09, 0.5), (ring(r, [270 * k, 430 * k], [0.05, 0.03], 0.25), 0.17, 0.35)), r, 0.7, 3500, 0.2)

    def scuffle(r, d):
        x = np.zeros(int(d * SR))
        for at in np.cumsum(r.uniform(0.09, 0.24, 9)):
            if at < d - 0.3:
                put(x, tick(r, 120, 700, 0.04, 0.25) + ring(r, [r.uniform(90, 170)], [0.05], 0.25) * 0.8, at, r.uniform(0.4, 1))
        return x

    def storm(r, i):
        door = add((hew(r, 0), 0, 1), (tick(r, 500, 6000, 0.03, 0.3), 0, 1), (scrape(r, 0.3, 300, 1800), 0.1, 0.6))
        return far(add((door, 0, 1.2), (scuffle(r, 1.7), 0.35, 0.8)), r, 0.8, 2500, 0.25)

    def thrown(r, i):
        return far(add((scuffle(r, 0.5), 0, 0.6), (hew(r, 0), 0.28, 0.8), (swish(r, 0.35, 300, 2000, 0.5), 0.3, 0.5), (body(r, 0), 0.62, 1.2)), r, 0.6, 3000, 0.2)

    def flint(r, i):
        def strike(v):
            return add((ring(r, [3400, 5100, 7300], [0.03, 0.02, 0.012], 0.15), 0, 0.6 * v), (tick(r, 3000, 11000, 0.012, 0.12), 0, v))
        return far(add((strike(0.8), 0, 1), (strike(1), 0.34, 1), (flame(r, 0.9, 0.2, 0.22), 0.4, 0.5)), r, 0.4, 7000, 0.15)

    def burning(r, i):
        d = 6.0
        t = secs(d)
        roar = band(pink(r, len(t)), 60, 420) * slow(r, d, 0.35, 0.6, 1)[: len(t)] + band(pink(r, len(t)), 420, 1500) * slow(r, d, 0.16, 0.25, 1)[: len(t)] * 0.7
        return roar * np.minimum(1, t / 1.3) * np.minimum(1, (d - t) / 1.4)

    # ---- news

    def homesfull(r, i):
        return far(add((rattle(r, 0.3, 0.6, 130), 0, 1), (rattle(r, 0.42, 0.5, 130), 0.36, 1.1), (peg(r, 0.62), 0.28, 0.35), (peg(r, 0.62), 0.7, 0.4)), r, 0.8, 7000, 0.22)

    def bowl(r, i):
        # A spoon scraping an empty bowl, twice.
        return far(add((scrape(r, 0.32, 900, 4200), 0, 1), (scrape(r, 0.4, 800, 3800), 0.42, 1), (thock(r, 380, 2200, 0.02, 0.2), 0.84, 0.9)), r, 0.7, 5000, 0.2)

    def fed(r, i):
        # Grain poured into a full bowl, and a pat.
        t = secs(1.0)
        pour = band(white(r, len(t)), 1300, 6500) * slow(r, 1.0, 0.02, 0.3, 1)[: len(t)] * np.minimum(1, t / 0.12) * np.minimum(1, (1 - t) / 0.35)
        return far(add((pour, 0, 0.5), (splinters(r, 1.0, 110, 1300, 4500), 0.05, 0.4), (thock(r, 200, 1300, 0.035), 1.12, 1.1)), r, 0.8, 4500, 0.2)

    def herfall(r, i):
        great = drumhit(r, 47) + drumhit(r, 71) * 0.6
        return far(add((great, 0, 2.2), (tick(r, 300, 3500, 0.03, 0.3), 0, 0.9), (throats(r, (57, 60, 64), 3.0, lambda u: -7 * u ** 1.3), 0.15, 3.6), (drumhit(r, 47), 1.9, 1.0)), r, 3, 3500, 0.4)

    def herback(r, i):
        return far(add((throats(r, (50, 57, 62), 2.6, lambda u: 5 * np.clip(u * 1.6, 0, 1)), 0, 1.3), (rattle(r, 1.4, 0.9), 0.1, 0.35), (drumhit(r, 78), 1.5, 1.1), (rattle(r, 0.6, 0.1), 1.5, 0.4)), r, 2.4, 4500, 0.4)

    def shehere(r, i):
        t = secs(1.5)
        return far(add((rattle(r, 1.5, 0.8, 230), 0, 1), (band(white(r, len(t)), 3000, 9000) * (t / 1.5) ** 2 * np.minimum(1, (1.5 - t) / 0.1), 0, 0.35), (drumhit(r, 56), 1.2, 1.7)), r, 1.6, 5000, 0.3)

    def dusk(r, i):
        return far(add((m.owl(r)[: int(2.4 * SR)], 0, 0.9), (hissing(r, 2.6, 1.2)[::-1], 0.2, 0.03)), r, 2, 3500, 0.35)

    def omen(r, i):
        # No horn: the ground swells under you and stops dead.
        d = 2.3
        t = secs(d)
        u = t / d
        beat = 0.55 + 0.45 * np.sin(2 * np.pi * np.cumsum(5 + 13 * u ** 2) / SR)
        low = sum(np.sin(2 * np.pi * np.cumsum(f * (1 + 0.5 * u ** 2)) / SR) for f in (58, 61.5, 87, 131))
        x = (band(pink(r, len(t)), 45, 420) * 1.2 + low * 0.35 + band(white(r, len(t)), 900, 5000) * u ** 3 * 0.35) * beat * u ** 1.7
        return np.concatenate([x * np.minimum(1, (d - t) / 0.012), np.zeros(int(0.1 * SR))]) + 0

    def arms(r, i):
        def beat(v):
            return add((push(105, 0.03), 0, v), (thock(r, 150, 2200, 0.045), 0, 1.3 * v), (tick(r, 2600, 8000, 0.012, 0.1), 0, 0.6 * v))
        return far(add((beat(0.8), 0, 1), (beat(1), 0.27, 1.1)), r, 0.7, 4500, 0.2)

    def craft(r, i):
        # A last knock, a rope hauled through a ring, and it is made fast.
        return far(add((thock(r, 170, 1900, 0.04), 0, 1.2), (snap(r, 1200, 5000, 0.006), 0, 0.5), (scrape(r, 0.65, 500, 3000), 0.2, 0.7), (thock(r, 210, 2200, 0.035), 0.9, 1.2)), r, 0.6, 4000, 0.18)

    def skycrack(r, i):
        x = np.zeros(int(0.4 * SR))
        at = 0.0
        while at < 0.26:
            put(x, tick(r, 1200, 9000, r.uniform(0.004, 0.02), 0.1), at, r.uniform(0.4, 1.2))
            at += r.uniform(0.008, 0.05)
        return far(add((x, 0, 1), (push(58, 0.05), 0, 1.8), (thock(r, 90, 900, 0.12, 0.8), 0, 1.2), (crumble(r, 1.6, 45, 700, 2400), 0.15, 0.6)), r, 2.4, 6000, 0.35)

    def hatch(r, i):
        d = 1.8
        t = secs(d)
        u = t / d
        f = 480 + 900 * np.sin(np.pi * u ** 0.6) ** 2 + 40 * np.sin(2 * np.pi * 9 * t)
        ph = 2 * np.pi * np.cumsum(f) / SR
        cry = (np.sin(ph) + 0.6 * np.sin(1.5 * ph) + 0.4 * np.sin(2.01 * ph) + 0.25 * np.sin(3 * ph)) * np.sin(np.pi * u) ** 0.8
        return far(add((skycrack(r, 0), 0, 0.9), (splinters(r, 1.0, 90, 2000, 8500), 0.1, 0.7), (cry, 0.55, 0.5)), r, 2.8, 5000, 0.45)

    def swoop(r, i):
        beats = [(swish(r, 0.42, 90, 900, 0.45), at, v) for at, v in ((0, 0.6), (0.38, 0.8), (0.74, 1.1))]
        return far(add(*beats, (swish(r, 0.7, 500, 5500, 0.8, 3), 0.75, 0.9), (ring(r, [66, 110], [0.12, 0.08], 0.5), 1.33, 1.4), (tick(r, 300, 4000, 0.04, 0.3), 1.33, 1)), r, 1.4, 3500, 0.3)

    def lost(r, i):
        return far(add((drumhit(r, 46), 0, 1.3), (drumhit(r, 46), 1.7, 1.1), (drumhit(r, 46), 3.4, 0.9), (drumhit(r, 46), 5.4, 0.7), (m.flute(r, [(69, 1.0), (67, 0.8), (64, 1.3), (62, 0.6), (57, 2.2)]), 0.5, 0.8)), r, 3, 3500, 0.4)

    # ---- the player's own hand

    def pick(r, i):
        k = 1 + 0.08 * i
        return far(add((thock(r, 700 * k, 4000, 0.01, 0.1), 0, 1), (snap(r, 2500, 8000, 0.003), 0, 0.5)), r, 0.2, 6000, 0.1)

    def go(r, i):
        def foot(v):
            return tick(r, 160, 1100, 0.022, 0.15) * v + tick(r, 1500, 5000, 0.015, 0.15) * 0.3 * v
        return far(add((foot(0.8), 0, 1), (foot(1), 0.13, 1)), r, 0.25, 4000, 0.1)

    def fight(r, i):
        # A blade drawn.
        return far(add((scrape(r, 0.2, 2600, 9000), 0, 1), (swish(r, 0.16, 1500, 8000, 0.7), 0.12, 0.7)), r, 0.5, 7000, 0.15)

    def work(r, i):
        return far(add((peg(r, 0.8 + 0.05 * i), 0, 0.8), (peg(r, 0.98 + 0.05 * i), 0.12, 1)), r, 0.25, 5000, 0.12)

    def place(r, i):
        return far(add((tick(r, 200, 2400, 0.035, 0.2), 0, 1), (ring(r, [150, 250], [0.05, 0.03], 0.25), 0, 0.8), (splinters(r, 0.3, 70, 600, 3000), 0.03, 0.3), (peg(r, 0.75), 0.2, 0.7), (scrape(r, 0.2, 700, 3500), 0.32, 0.4)), r, 0.35, 4500, 0.14)

    # ---- step 215: what had no sound at all

    def leafy(r, d, v=1.0):
        t = secs(d)
        return band(white(r, len(t)), 1800, 7500) * slow(r, d, 0.03, 0, 1)[: len(t)] ** 2 * np.sin(np.pi * np.minimum(1, t / d + 0.03)) * v

    def pluck(r, i):
        # A branch pulled, the stem snaps, the fruit drops into the basket.
        return far(add((leafy(r, 0.4), 0, 0.7), (snap(r, 1200, 6000, 0.005), 0.26, 1), (thock(r, 150, 900, 0.025), 0.5, 1), (leafy(r, 0.18), 0.5, 0.35)), r, 0.3, 4500, 0.12)

    def carve(r, i):
        return far(add((scrape(r, 0.24, 900, 5200), 0, 0.8), (tick(r, 250, 1600, 0.03, 0.2), 0.22, 0.9), (scrape(r, 0.16, 800, 4500), 0.4, 0.6)), r, 0.25, 4000, 0.1)

    def logdown(r, i):
        k = r.uniform(0.92, 1.1)
        return far(add((push(95 * k, 0.03), 0, 1), (thock(r, 140 * k, 1500, 0.045), 0, 1.4), (thock(r, 190 * k, 1700, 0.035), 0.09 + 0.02 * i, 0.7), (thock(r, 230 * k, 1500, 0.03), 0.2 + 0.03 * i, 0.35)), r, 0.4, 3000, 0.16)

    def basket(r, i):
        # Wicker gives as it is set down.
        return far(add((crumble(r, 0.35, 90, 700, 2200, 0), 0, 0.6), (thock(r, 120, 700, 0.035), 0.12, 1.2), (crumble(r, 0.3, 60, 900, 2600), 0.14, 0.5)), r, 0.3, 4000, 0.12)

    def hollow(r, i):
        # An adze scooping out a log: bite, then a long shaving.
        return far(add((thock(r, 170, 1900, 0.04), 0, 1), (scrape(r, 0.34, 500, 3400), 0.02, 0.8), (crumble(r, 0.25, 40, 1200, 2600), 0.3, 0.3)), r, 0.4, 3500, 0.16)

    def hide(r, i):
        # A skin pulled over its frame, and a slap on it.
        return far(add((scrape(r, 0.4, 250, 1500), 0, 0.9), (tick(r, 200, 1800, 0.022, 0.2), 0.42, 1.2), (push(100, 0.02), 0.42, 0.6)), r, 0.4, 3000, 0.16)

    def paddle(r, i):
        return far(add((swish(r, 0.5, 250, 2600, 0.25), 0, 1), (bubbles(r, 0.5, 26, 500, 1500), 0.12, 0.25), (thock(r, 260, 1400, 0.018, 0.2), 0.42, 0.3)), r, 0.4, 3500, 0.15)

    def beach(r, i):
        # A hull over sand, pushed off or run ashore, and the water taking or leaving it.
        return far(add((scrape(r, 0.8, 200, 2200), 0, 1), (thock(r, 110, 900, 0.05), 0.05, 0.7), (swish(r, 0.8, 250, 3000, 0.4), 0.6, 0.7)), r, 0.6, 3000, 0.2)

    def burner(r, i):
        d = 1.9
        t = secs(d)
        return far((band(pink(r, len(t)), 80, 700) + band(white(r, len(t)), 700, 4000) * 0.14) * slow(r, d, 0.07, 0.6, 1)[: len(t)] * np.minimum(1, t / 0.22) * np.minimum(1, (d - t) / 0.9) ** 1.5, r, 0.8, 3000, 0.2)

    def settle(r, i):
        # The air let out of it, long and soft, and the basket on the ground.
        d = 2.0
        t = secs(d)
        return far(add((band(white(r, len(t)), 500, 3800) * np.minimum(1, t / 0.2) * np.exp(-t / 0.8), 0, 0.6), (basket(r, i), 1.5, 1.2), (thock(r, 80, 500, 0.06), 1.6, 1)), r, 0.7, 3000, 0.2)

    def aboard(r, i):
        return far(add((thock(r, 130, 1200, 0.035), 0, 1.2), (thock(r, 160, 1200, 0.03), 0.17, 0.8), (scrape(r, 0.2, 400, 2200), 0.22, 0.3)), r, 0.3, 3000, 0.14)

    def wreckcanoe(r, i):
        return far(add((split(r, 0), 0, 1), (split(r, 1), 0.28, 0.8), (crumble(r, 0.9, 50, 500, 2200), 0.1, 0.7), (swish(r, 1.6, 200, 3000, 0.25), 0.45, 1), (bubbles(r, 1.6, 45, 300, 1200), 0.7, 0.35)), r, 1.0, 3000, 0.25)

    def wreckballoon(r, i):
        rip = scrape(r, 0.6, 900, 7000)
        flaps = [(tick(r, 150, 1700, 0.045, 0.3), at, v) for at, v in ((0.65, 0.9), (0.86, 1), (1.05, 0.9), (1.22, 1), (1.37, 0.8), (1.5, 0.9))]
        return far(add((rip, 0, 1), *flaps, (basket(r, 0), 1.75, 1.6), (push(70, 0.05), 1.85, 1.6), (crumble(r, 0.7, 50, 500, 2000), 1.85, 0.8)), r, 1.0, 3500, 0.25)

    def chant(r, i):
        # One breath of the Truthsingers' song and the frame drum under it (two of these make the song go round).
        d = 4.6
        line = (0, 0, 3, 0) if i == 0 else (0, -2, 0, 0)
        def bend(u):
            j = np.minimum(3, np.floor(u * 4)).astype(int)
            near = np.clip((u * 4 - j) / 0.25, 0, 1)
            a = np.array(line)
            return a[np.maximum(0, j - 1)] * (1 - near) + a[j] * near
        return far(add((throats(r, (45, 52), d, bend, 700), 0, 1.2), *((drumhit(r, 74), at, v) for at, v in ((0, 0.8), (1.15, 0.5), (2.3, 0.8), (3.45, 0.5)))), r, 1.5, 3000, 0.3)

    def spar(r, i):
        # Practice on straw and staves: light and dry.
        return far(add((swish(r, 0.1, 600, 2600, 0.85), 0, 0.3), (thock(r, 280, 1700, 0.018, 0.2), 0.09, 1), (leafy(r, 0.15), 0.09, 0.4)), r, 0.25, 3500, 0.1)

    def breath(r, d, shape, tract, size=1.0, hum=None):
        """Air through a person's throat and mouth: rushing noise, shaped moment by moment by the mouth's hollows.

        `shape(u)`: how hard they breathe, `tract(u)`: the hollows' places (Hz) for a man's mouth, both by u from 0 to 1;
        `size` 1.17 for a woman's; `hum`: a trace of voice in it, its pitch (Hz) by u and how much."""
        n, hop = 1024, 256
        x = white(r, int(d * SR) + 2 * n)
        t = np.arange(len(x)) / SR - n / SR
        u = np.clip(t / d, 0, 1)
        if hum:
            ph = 2 * np.pi * np.cumsum(hum[0](u) * (1 + 0.012 * np.interp(t, np.arange(0, d + 0.1, 0.03), r.standard_normal(len(np.arange(0, d + 0.1, 0.03)))))) / SR
            x = x + hum[1] * sum(np.sin(k * ph) / k ** 1.6 for k in range(1, 14)) * 3
        f, win, y = np.fft.rfftfreq(n, 1 / SR), np.hanning(n + 1)[:n], np.zeros(len(x))
        for a in range(0, len(x) - n, hop):
            v = np.clip((a + n / 2 - n) / SR / d, 0, 1)
            h = np.ones(len(f), complex)
            for k, c in enumerate(tract(v)):
                c, w = c * size, (190, 170, 230, 320, 420)[k]
                h *= c * c / (c * c - f * f + 1j * f * w)
            # (The hollows above those, the lips, and the hiss of the teeth fading off.)
            m = np.abs(h) ** 0.8 * (f / 700) ** 0.9 * (1 + (f / 5200) ** 2) ** 0.7 / (1 + (f / 9500) ** 6) * (f > 120)
            y[a:a + n] += np.fft.irfft(np.fft.rfft(x[a:a + n] * win) * m, n) * win
        y, u = y[n:n + int(d * SR)], u[n:n + int(d * SR)]
        # It is never quite even: small flutters of the air.
        return y / y.std() * shape(u) * (0.82 + 0.18 * slow(r, d, 0.035, -1, 1)[: len(y)])

    def born(r, i):
        # The first breath (Elliott: "a natural human sound ... a sharp inhale then exhale"): two women and two men.
        size, pitch, quick = ((1.17, 205, 1.0), (1.0, 118, 1.08), (1.13, 228, 0.92), (0.97, 104, 1.0))[i]
        draw, out = 0.34 * quick, 0.82 * quick
        inhale = breath(r, draw, lambda u: np.minimum(1, u / 0.3) ** 1.3 * np.minimum(1, (1 - u) / 0.14) ** 0.8 * (0.75 + 0.25 * u),
                        lambda v: (520 + 160 * v, 1500 + 250 * v, 2550, 3500, 4500), size)
        exhale = breath(r, out, lambda u: np.minimum(1, u / 0.07) * np.exp(-2.9 * np.maximum(0, u - 0.1)) * np.minimum(1, (1 - u) / 0.35),
                        lambda v: (720 - 230 * v, 1230 + 60 * v, 2500, 3400, 4400), size, (lambda u: pitch * (1 - 0.2 * u), 0.05))
        return far(add((inhale, 0, 0.8), (exhale, draw + 0.07, 1)), r, 0.35, 5000, 0.07)

    def grown(r, i):
        return far(add((peg(r, 0.9), 0, 0.9), (peg(r, 1.0), 0.18, 1), (beam(r, 0), 0.2, 0.7), (clap(r), 0.98, 0.5)), r, 0.6, 4000, 0.18)

    def feet(r, d, n):
        x = np.zeros(int(d * SR))
        for j in range(n):
            put(x, tick(r, 130, 900, 0.022, 0.15) + tick(r, 1200, 4000, 0.012, 0.15) * 0.2, j * (d - 0.2) / n + r.uniform(0, 0.03), r.uniform(0.5, 1))
        return x

    def hidein(r, i):
        # Running feet, and the door hide pulled to.
        return far(add((feet(r, 0.9, 7), 0, 0.9), (scrape(r, 0.28, 300, 2200), 0.8, 0.9), (tick(r, 150, 1500, 0.04, 0.25), 1.05, 1.2)), r, 0.4, 3000, 0.15)

    def hideout(r, i):
        return far(add((tick(r, 150, 1700, 0.04, 0.25), 0, 1), (scrape(r, 0.3, 350, 2600), 0.03, 0.8), (feet(r, 0.7, 4), 0.35, 0.6)), r, 0.4, 3000, 0.15)

    def prayer(r, i):
        d = 5.0
        return far(throats(r, (50, 57) if i == 0 else (48, 55), d, bright=600) * np.minimum(1, secs(d) / 1.2), r, 1.6, 1800, 0.35)

    def dance(r, i):
        # Two bars: feet and claps, and a drum that skips.
        beat = 0.4
        hits = [(drumhit(r, 92), at * beat, v) for at, v in ((0, 1), (1.5, 0.6), (2, 0.8), (4, 1), (5.5, 0.6), (6, 0.8), (7, 0.5))]
        claps = [(clap(r), at * beat, r.uniform(0.35, 0.5)) for at in (1, 3, 5, 7)]
        return far(add(*hits, *claps, (rattle(r, 8 * beat, 0.5, 45), 0, 0.25)), r, 0.9, 4000, 0.22)

    def camp(r, i):
        # Low talk round someone else's fire, with a bone flute now and then.
        x = np.zeros(int(3.6 * SR))
        at = 0.0
        while at < 2.9:
            d = r.uniform(0.12, 0.3)
            put(x, throats(r, (r.uniform(43, 50),), d, lambda u: -2 * u, r.uniform(600, 1200)), at, r.uniform(0.3, 1))
            at += d * r.uniform(0.7, 1.1) + (0.4 if r.random() < 0.2 else 0)
        return far(add((x, 0, 1), (m.flute(r, [(69, 0.7), (72, 0.4), (67, 1.3)]), 1.6, 0.5)) if i == 0 else x, r, 1.2, 2600, 0.3)

    def greet(r, i):
        # A walking stick set down twice, and a warm hum of welcome.
        return far(add((thock(r, 170, 1500, 0.03), 0, 1), (thock(r, 180, 1500, 0.03), 0.3, 1), (throats(r, (52, 59), 1.3, lambda u: 3 * np.clip(u * 3 - 1, 0, 1)), 0.55, 1)), r, 1.0, 3000, 0.25)

    def hooves(r, i):
        d = 3.4
        x = np.zeros(int((d + 0.2) * SR))
        for _ in range(9):  # (each beast at its own gallop)
            gait, at, k, v = r.uniform(0.34, 0.44), r.uniform(0, 0.4), r.uniform(0.85, 1.2), r.uniform(0.35, 1)
            while at < d:
                for j, w in ((0, 1), (0.075, 0.8), (0.15, 0.9)):
                    put(x, push(78 * k, 0.02, 0.12) * 0.9 + tick(r, 120, 900, 0.018, 0.12), at + j * gait / 0.4 + r.uniform(0, 0.012), v * w * r.uniform(0.7, 1))
                at += gait
        t = np.arange(len(x)) / SR
        return far(x * np.minimum(1, t / 0.5) * np.clip((d - t) / 0.7, 0, 1), r, 0.6, 1800, 0.2)

    def power(r, i):
        # Air drawn in and up: her power is there. The great spells draw it from lower.
        d = 0.9 + 0.5 * i
        t = secs(d)
        u = t / d
        x = band(white(r, len(t)), 2600 - 1200 * i, 9500) * u ** 1.6 * np.minimum(1, (1 - u) / 0.12)
        low = band(pink(r, len(t)), 90, 500) * u ** 2 * np.minimum(1, (1 - u) / 0.12) * (1.5 * i)
        return far(add((x + low, 0, 0.7), (rattle(r, 0.4, 0.15, 90), d - 0.1, 0.7), *(((drumhit(r, 60), d - 0.05, 1.2),) if i else ())), r, 1.1, 6500, 0.3)

    def nope(r, i):
        return far(add((thock(r, 150, 700, 0.028, 0.2), 0, 1), (thock(r, 130, 600, 0.032, 0.2), 0.12, 1)), r, 0.15, 2500, 0.08)

    # ---- the older ones without the bong (Elliott's second round)

    def thump(r, i):
        return far(add((swish(r, 0.12, 300, 1600, 0.8), 0, 0.3), (push(80, 0.03), 0.1, 1), (thock(r, 130, 1500, 0.03), 0.1, 1.3), (tick(r, 400, 2600, 0.015, 0.2), 0.1, 0.8)), r, 0.4, 2500, 0.15)

    def shield(r, i):
        # Hide over planks takes the blow.
        k = r.uniform(0.9, 1.12)
        return far(add((push(110 * k, 0.03), 0, 1), (thock(r, 170 * k, 2200, 0.05), 0, 1.5), (tick(r, 1500, 6000, 0.007, 0.1), 0, 0.8)), r, 0.6, 3500, 0.2)

    def collapse(r, i):
        t = secs(2.2)
        return far(add((crumble(r, 0.5, 60, 200, 900, 0), 0, 0.8), (push(46, 0.06, 0.5, 2), 0.4, 2), (push(62, 0.05, 0.5, 2), 0.55, 1.3), (band(pink(r, len(t)), 60, 1400) * np.exp(-t / 0.5), 0.4, 0.9), (crumble(r, 2.4, 55, 200, 1500), 0.4, 1.2),
                       *((thock(r, 140, 1800, 0.05), 0.4 + a, r.uniform(0.4, 1)) for a in np.cumsum(r.uniform(0.05, 0.22, 8)))), r, 1.4, 2500, 0.3)

    # ---- step 233: buildings under attack

    def giveway(r, i):
        # Poles crack through, and a piece of the roof slides off and lands.
        k = r.uniform(0.9, 1.1)
        crack = np.zeros(int(0.5 * SR))
        at = 0.0
        while at < 0.3:
            put(crack, tick(r, 500, 5000, r.uniform(0.005, 0.016), 0.08), at, r.uniform(0.35, 1))
            at += r.uniform(0.012, 0.05)
        return far(add((push(70 * k, 0.045), 0, 1.4), (thock(r, 110 * k, 1700, 0.07), 0, 1.4), (crack, 0.01, 1.3), (scrape(r, 0.45, 300, 2600), 0.2, 0.5), (push(58, 0.05, 0.4, 1.6), 0.62, 1.2), (thock(r, 95, 900, 0.07), 0.62, 1.0), (crumble(r, 1.1, 45, 250, 1700), 0.6, 0.9)), r, 0.9, 2800, 0.22)

    def creak(r, i):
        # A frame about to go: dry wood slipping and catching, no tone in it.
        d = 1.1 + 0.2 * i
        x = np.zeros(int((d + 0.2) * SR))
        at, gap = 0.0, r.uniform(0.035, 0.05)
        while at < d:
            u = at / d
            put(x, tick(r, 260 + 200 * u, 1900 + 900 * u, r.uniform(0.006, 0.012), 0.07), at, np.sin(np.pi * u) ** 0.8 * r.uniform(0.5, 1))
            gap = np.clip(gap * r.uniform(0.86, 1.14), 0.014, 0.06)
            at += gap
        return far(add((x, 0, 1), (scrape(r, d, 220, 1100), 0, 0.35)), r, 0.6, 2400, 0.2)

    def siege(r, i):
        # Not the horn: a war drum far off, three slow strokes and two quick ones (a home is being torn down).
        beats = ((0, 1), (0.42, 0.85), (0.84, 1), (1.12, 0.8), (1.26, 1.15)) if i == 0 else ((0, 1), (0.28, 0.8), (0.42, 1), (0.84, 0.85), (1.26, 1.15))
        return far(add(*((drumhit(r, 54), at, v) for at, v in beats)), r, 1.5, 1600, 0.3)

    def timber(r, i):
        # As it was, but the ground's answer is twigs and leaves settling (it was a rain of small tones: "weird bubble sounds").
        d = 2.0
        t = secs(d)
        x = np.zeros(int(4.0 * SR))
        at = 0.0
        while at < 0.95:
            put(x, tick(r, r.uniform(500, 900), r.uniform(2200, 4500), r.uniform(0.004, 0.014), 0.12), at, r.uniform(0.2, 0.8))
            at += r.uniform(0.015, 0.07)
        put(x, tick(r, 500, 4500, 0.05), 0.5, 1.0)
        put(x, band(white(r, len(t)), 700, 5000) * np.clip((t - 0.5) / 1.5, 0, 1) ** 2.2, 0, 0.55)
        put(x, push(48, 0.05, 0.6, 2.2), 2.0, 3)
        put(x, thock(r, 70, 700, 0.12, 0.8), 2.0, 1.8)
        put(x, band(white(r, SR), 400, 5000) * np.exp(-secs(1) / 0.22), 2.0, 0.9)
        u = secs(1.6)
        put(x, band(white(r, len(u)), 1500, 7000) * slow(r, 1.6, 0.06, 0, 1)[: len(u)] ** 2 * np.exp(-u / 0.5), 2.15, 0.22)
        return far(x, r, 1.4, 2800, 0.3)

    def click(r, i):
        return add((thock(r, 600, 3500, 0.008, 0.1), 0, 1), (snap(r, 1500, 5000, 0.004), 0, 0.5))

    def good(r, i):
        # A shake of the gourd and two claps.
        return far(add((rattle(r, 0.35, 0.8), 0, 0.7), (clap(r), 0.34, 1), (clap(r), 0.54, 1.1)), r, 0.9, 5500, 0.25)

    def note(r, i):
        # A hand on a hide drum, and a short rattle.
        return far(add((drumhit(r, 88), 0, 1.1), (rattle(r, 0.3, 0.2, 80), 0.1, 0.5)), r, 0.7, 4500, 0.2)

    def warn(r, i):
        return far(add((m.horn(r, [(45, 0.4), (52, 0.9)]) if i else m.horn(r, [(45, 0.35), (45, 0.35), (50, 0.8)]), 0, 1), (drumhit(r, 60), 0, 0.8)), r, 2.0, 2200, 0.35)

    def won(r, i):
        beat = [(drumhit(r, 62), at, v) for at, v in ((0, 1), (0.4, 0.7), (0.6, 0.8), (1.0, 1), (1.4, 0.7), (1.6, 0.8), (2.0, 1.2), (3.4, 1.2))]
        return far(add(*beat, (m.horn(r, [(50, 0.6), (57, 0.4), (62, 2.4)]), 0.4, 1), (m.horn(r, [(45, 2.4)]), 1.4, 0.6)), r, 3, 2500, 0.4)

    # ---- step 258: a Spiritcaller's end and her return

    def staffbreak(r, i):
        # A staff of hard old wood snapped across, and its stone burst: the crack, the tear, the bits coming down.
        return far(add((snap(r, 900, 9500, 0.012), 0, 1.6), (thock(r, 150, 5200, 0.05, 0.4), 0, 1.7), (m.rending(r, 0.35, 150), 0.02, 0.8), (push(44, 0.12, 0.6, 1.4), 0.02, 1.3),
                       (splinters(r, 1.1, 90, 1400, 7000), 0.05, 0.8), (crumble(r, 1.3, 26, 700, 2600), 0.25, 0.7)), r, 2.4, 4500, 0.35)

    def spiritout(r, i):
        # What was in her goes up: a breath drawn out of the ground, rising through itself, voices in it; then only air.
        d = 3.6
        t = secs(d)
        u = t / d
        env = np.minimum(1, t / 0.05) * (1 - u) ** 1.3
        air, n = np.zeros(len(t)), white(r, len(t))
        for k in range(9):
            lo = 140 * 1.62 ** k
            at = 0.02 + 0.075 * k
            air += band(n, lo, lo * 1.7) / np.sqrt(lo / 900) * np.exp(-((u - at) / 0.13) ** 2)
        low = band(pink(r, len(t)), 30, 120) * np.exp(-t / 0.7) * 2.2
        up = throats(r, (50, 57, 62) if i else (48, 55, 62), 3.0, lambda v: 9 * np.clip(v * 1.5, 0, 1) ** 0.7, 1300)
        return far(add((air * env, 0, 1.1), (low, 0, 1.2), (up, 0.05, 0.75)), r, 3.6, 5000, 0.5)

    def triumph(r, i):
        # A great drum and a deep horn: you have felled one.
        beat = [(drumhit(r, 46), at, v) for at, v in ((0, 1.5), (0.32, 1.0), (0.64, 1.5), (1.6, 1.1), (1.92, 1.6))]
        return far(add(*beat, (m.horn(r, [(38, 0.55), (45, 1.9)]), 0.62, 1.1), (m.horn(r, [(50, 1.5)]), 1.3, 0.45)), r, 3, 2300, 0.42)

    def farhorn(r, i):
        # A horn a long way off, over hills: only the low of it gets here, and the valley's answer.
        call = m.horn(r, [(43, 0.5), (50, 1.1), (43, 1.7)])
        return far(band(add((call, 0, 1), (call, 0.55, 0.3)), 90, 620), r, 4.5, 700, 0.85)

    def descend(r, i):
        # The same breath coming home: down out of the air, and it touches the ground.
        d = 1.5
        t = secs(d)
        u = t / d
        n, air = white(r, len(t)), np.zeros(len(t))
        for k in range(8):
            lo = 5200 / 1.6 ** k
            air += band(n, lo, lo * 1.7) / np.sqrt(lo / 900) * np.exp(-((u - 0.03 - 0.085 * k) / 0.12) ** 2)
        return far(add((air * np.minimum(1, t / 0.06), 0, 0.9), (push(48, 0.14, 0.6, 1.2), 0.62, 1.3), (throats(r, (57, 62, 69), 2.4, lambda v: -5 * np.clip(1 - v * 2.2, 0, 1)), 0.45, 0.8)), r, 3, 4800, 0.5)

    return dict(staffbreak=(staffbreak, 2), spiritout=(spiritout, 2), triumph=(triumph, 1), farhorn=(farhorn, 1), descend=(descend, 1), pluck=(pluck, 3), carve=(carve, 2), logdown=(logdown, 3), basket=(basket, 2), hollow=(hollow, 3), hide=(hide, 2), paddle=(paddle, 3), beach=(beach, 1), burner=(burner, 2), settle=(settle, 1),
                aboard=(aboard, 2), wreckcanoe=(wreckcanoe, 1), wreckballoon=(wreckballoon, 1), chant=(chant, 2), spar=(spar, 4), born=(born, 4), grown=(grown, 1), hidein=(hidein, 1), hideout=(hideout, 1),
                prayer=(prayer, 2), dance=(dance, 2), camp=(camp, 2), greet=(greet, 1), hooves=(hooves, 1), charged=(lambda r, i: power(r, 0), 1), greatready=(lambda r, i: power(r, 1), 1), nope=(nope, 1),
                thump=(thump, 4), shield=(shield, 3), collapse=(collapse, 2), timber=(timber, 2), click=(click, 2), good=(good, 1), note=(note, 1), warn=(warn, 2), won=(won, 1),
                hammer=(hammer, 4), beam=(beam, 2), chop=(chop, 4), split=(split, 3), dig=(dig, 3), hunt=(hunt, 3), douse=(douse, 3), doused=(doused, 1), stone=(stone, 3),
                cut=(cut, 4), bash=(bash, 2), punch=(punch, 4), burnhand=(burnhand, 3), staff=(staff, 3), whump=(whump, 3), body=(body, 3), swayed=(swayed, 1),
                raised=(raised, 1), hew=(hew, 3), giveway=(giveway, 2), creak=(creak, 3), siege=(siege, 2), storm=(storm, 2), thrown=(thrown, 2), flint=(flint, 1), burning=(burning, 2),
                homesfull=(homesfull, 1), bowl=(bowl, 1), fed=(fed, 1), herfall=(herfall, 1), herback=(herback, 1), shehere=(shehere, 1), dusk=(dusk, 1), omen=(omen, 1), arms=(arms, 1), craft=(craft, 1),
                skycrack=(skycrack, 2), hatch=(hatch, 1), swoop=(swoop, 1), lost=(lost, 1), pick=(pick, 2), go=(go, 2), fight=(fight, 2), work=(work, 2), place=(place, 1))
