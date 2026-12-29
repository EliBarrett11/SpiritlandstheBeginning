"""Step 213: a sound of its own for each cause, so that it is known by ear (Elliott: "the sound didn't really match the
reason for the sound"). Used by make_sounds.py, whose tools it borrows; seeds go by name here, so the order is free.

The first instant says what is struck: wood is a short high knock, stone rings, flesh is a flat smack with no tone,
earth is a dull stamp with grains after it, fire is a breath of air. Horns are left to danger (warn) and victory.
"""
import numpy as np


def sounds(m):
    SR, secs, band, white, pink, slow, put, hz = m.SR, m.secs, m.band, m.white, m.pink, m.slow, m.put, m.hz
    ring, tick, swish, add, crumble, far, bubbles, drumhit = m.ring, m.tick, m.swish, m.add, m.crumble, m.far, m.bubbles, m.drumhit

    def snap(r, lo=1500, hi=9000, k=0.006):
        """The crisp edge of a blow."""
        return tick(r, lo, hi, k, 0.08)

    def splinters(r, d, per_s, lo=900, hi=5500):
        x = np.zeros(int(d * SR))
        for _ in range(int(per_s * d)):
            at = d * r.random() ** 1.8
            put(x, tick(r, lo, hi, r.uniform(0.002, 0.008), 0.06) + ring(r, [r.uniform(lo, hi * 0.5)], [0.006], 0.06), min(at, d - 0.06), r.uniform(0.15, 1) ** 1.5)
        return x

    def peg(r, k):
        """A wooden peg knocked in: high, hollow and very short."""
        return add((ring(r, [640 * k, 1060 * k, 1830 * k], [0.032, 0.022, 0.012], 0.2, [1, 0.8, 0.5]), 0, 1), (snap(r, 1800, 7000, 0.004), 0, 1.1))

    def creaks(r, d, f0, f1, dense=1.0):
        """Something tight giving a little: it sticks and slips."""
        x, at = np.zeros(int((d + 0.1) * SR)), 0.0
        while at < d:
            u = at / d
            put(x, ring(r, [f0 + (f1 - f0) * u, 2.3 * (f0 + (f1 - f0) * u)], [0.008, 0.004], 0.05), at, np.sin(np.pi * min(1, u + 0.05)) * r.uniform(0.6, 1))
            at += r.uniform(0.010, 0.017) / dense * (1.4 - 0.6 * np.sin(np.pi * u))
        return x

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
        return far(peg(r, 0.86 * 1.14 ** i), r, 0.35, 5000, 0.16)

    def creak(r, i):
        return far(creaks(r, 0.5 + 0.12 * i, 420, 640), r, 0.5, 4000, 0.2)

    def chop(r, i):
        k = r.uniform(0.92, 1.1)
        return far(add((ring(r, [210 * k, 390 * k, 700 * k], [0.05, 0.045, 0.025], 0.3, [1, 0.8, 0.5]), 0, 0.9), (snap(r, 1400, 8000, 0.01), 0, 1.3), (splinters(r, 0.18, 45), 0.015, 0.35)), r, 0.6, 4500, 0.22)

    def split(r, i):
        # A heavy blow, and the trunk cracks open along the grain.
        k = r.uniform(0.9, 1.08)
        crack = np.zeros(int(0.35 * SR))
        at = 0.0
        while at < 0.22:
            put(crack, tick(r, 700, 6500, r.uniform(0.004, 0.012), 0.06), at, r.uniform(0.4, 1))
            at += r.uniform(0.006, 0.03)
        return far(add((ring(r, [118 * k, 205 * k, 340 * k], [0.09, 0.07, 0.04], 0.4), 0, 1.4), (tick(r, 500, 5000, 0.018, 0.2), 0, 1), (crack, 0.07, 1.1), (creaks(r, 0.2, 300, 200), 0.1, 0.5)), r, 0.6, 4000, 0.2)

    def dig(r, i):
        return far(add((ring(r, [r.uniform(85, 105), 190], [0.045, 0.03], 0.25), 0, 0.9), (tick(r, 250, 2200, 0.035), 0, 1), (tick(r, 250, 2000, 0.03), 0.045, 0.6), (splinters(r, 0.5, 90, 700, 3800), 0.08, 0.3)), r, 0.3, 3500, 0.12)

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
        k = 0.9 * 1.12 ** i
        return far(add((ring(r, [1320 * k, 2210 * k, 3540 * k, 5030 * k], [0.16, 0.12, 0.07, 0.04], 0.7, [1, 0.8, 0.6, 0.4]), 0, 0.7), (snap(r, 2500, 10000, 0.005), 0, 1.2), (tick(r, 150, 900, 0.02, 0.2), 0, 0.7), (splinters(r, 0.25, 40, 2000, 7000), 0.03, 0.2)), r, 1.1, 6000, 0.3)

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
        return far(add((lo, 0, 1), (hi, 0, 0.8), (ring(r, [hz(74), hz(74) * 2.76], [0.5, 0.15], 1.2, [1, 0.2]), 1.05, 0.12)), r, 1.8, 4000, 0.4)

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
        door = add((hew(r, 0), 0, 1), (tick(r, 500, 6000, 0.03, 0.3), 0, 1), (creaks(r, 0.3, 260, 170), 0.12, 0.8))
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

    def clay(r, f, k):
        return add((ring(r, [f, f * 2.32, f * 3.9], [k, k * 0.6, k * 0.3], 0.7, [1, 0.45, 0.2]), 0, 1), (snap(r, 1500, 6000, 0.004), 0, 0.5))

    def bowl(r, i):
        return far(add((clay(r, 610, 0.07), 0, 1), (clay(r, 575, 0.09), 0.3, 0.9)), r, 1.0, 4500, 0.3)

    def fed(r, i):
        grain = splinters(r, 0.7, 120, 1500, 5000)[::-1]
        return far(add((grain, 0, 0.4), (clay(r, 330, 0.3), 0.62, 1), (clay(r, 495, 0.3), 0.8, 0.8)), r, 1.2, 4500, 0.3)

    def herfall(r, i):
        great = drumhit(r, 47) + drumhit(r, 71) * 0.6
        return far(add((great, 0, 2.2), (tick(r, 300, 3500, 0.03, 0.3), 0, 0.9), (throats(r, (57, 60, 64), 3.0, lambda u: -7 * u ** 1.3), 0.15, 3.6), (drumhit(r, 47), 1.9, 1.0)), r, 3, 3500, 0.4)

    def herback(r, i):
        return far(add((throats(r, (50, 57, 62), 2.6, lambda u: 5 * np.clip(u * 1.6, 0, 1)), 0, 1.3), (rattle(r, 1.4, 0.9), 0.1, 0.35), (drumhit(r, 78), 1.5, 1.1), *((ring(r, [hz(n), hz(n) * 2.76], [0.5, 0.15], 1.2, [1, 0.25]), 1.5 + 0.09 * j, 0.25) for j, n in enumerate((74, 79, 86)))), r, 2.4, 4500, 0.4)

    def shehere(r, i):
        t = secs(1.5)
        return far(add((rattle(r, 1.5, 0.8, 230), 0, 1), (band(white(r, len(t)), 3000, 9000) * (t / 1.5) ** 2 * np.minimum(1, (1.5 - t) / 0.1), 0, 0.35), (drumhit(r, 56), 1.2, 1.7)), r, 1.6, 5000, 0.3)

    def dusk(r, i):
        return far(add((m.owl(r)[: int(2.4 * SR)], 0, 0.9), (m.flute(r, [(69, 0.6), (67, 0.5), (62, 1.6)]), 1.3, 0.35)), r, 2, 3500, 0.35)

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
        def beat(k):
            return add((ring(r, [175 * k, 290 * k, 470 * k], [0.09, 0.07, 0.04], 0.4), 0, 1.1), (ring(r, [1900 * k, 2850 * k, 4300 * k], [0.14, 0.1, 0.06], 0.5), 0, 0.35), (snap(r, 1500, 8000, 0.006), 0, 1))
        return far(add((beat(1.0), 0, 0.9), (beat(1.06), 0.27, 1.15)), r, 0.9, 5000, 0.25)

    def craft(r, i):
        return far(add((ring(r, [240, 410, 690], [0.12, 0.09, 0.05], 0.5), 0, 1.2), (snap(r, 1200, 5000, 0.006), 0, 0.7), (creaks(r, 0.75, 330, 620), 0.22, 1), (ring(r, [320, 545, 905], [0.1, 0.07, 0.04], 0.4), 1.02, 1)), r, 0.8, 4500, 0.22)

    def skycrack(r, i):
        x = np.zeros(int(0.4 * SR))
        at = 0.0
        while at < 0.26:
            put(x, tick(r, 1200, 9000, r.uniform(0.004, 0.02), 0.1), at, r.uniform(0.4, 1.2))
            at += r.uniform(0.008, 0.05)
        return far(add((x, 0, 1), (ring(r, [70, 118], [0.2, 0.12], 0.8), 0, 1.4), (ring(r, [1240, 1985, 3110, 4620], [1.1, 0.8, 0.5, 0.3], 3, [1, 0.8, 0.5, 0.3]), 0.02, 0.28)), r, 2.4, 6000, 0.35)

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
        return far(add((ring(r, [980 * k, 1720 * k], [0.02, 0.012], 0.12), 0, 1), (snap(r, 2500, 8000, 0.003), 0, 0.5)), r, 0.2, 6000, 0.1)

    def go(r, i):
        def foot(v):
            return tick(r, 160, 1100, 0.022, 0.15) * v + tick(r, 1500, 5000, 0.015, 0.15) * 0.3 * v
        return far(add((foot(0.8), 0, 1), (foot(1), 0.13, 1)), r, 0.25, 4000, 0.1)

    def fight(r, i):
        k = 1 + 0.05 * i
        return far(add((swish(r, 0.14, 2000, 9000, 0.7), 0, 0.5), (ring(r, [2150 * k, 3320 * k, 4980 * k], [0.16, 0.12, 0.07], 0.6), 0.1, 0.6), (snap(r, 3000, 10000, 0.004), 0.1, 0.6)), r, 0.6, 7000, 0.2)

    def work(r, i):
        return far(add((peg(r, 0.8 + 0.05 * i), 0, 0.8), (peg(r, 0.98 + 0.05 * i), 0.12, 1)), r, 0.25, 5000, 0.12)

    def place(r, i):
        return far(add((tick(r, 200, 2400, 0.035, 0.2), 0, 1), (ring(r, [150, 250], [0.05, 0.03], 0.25), 0, 0.8), (splinters(r, 0.3, 70, 600, 3000), 0.03, 0.3), (peg(r, 0.75), 0.2, 0.7), (creaks(r, 0.3, 520, 1000, 1.5), 0.36, 0.7)), r, 0.35, 4500, 0.14)

    return dict(hammer=(hammer, 4), creak=(creak, 2), chop=(chop, 4), split=(split, 3), dig=(dig, 3), hunt=(hunt, 3), douse=(douse, 3), doused=(doused, 1), stone=(stone, 3),
                cut=(cut, 4), bash=(bash, 2), punch=(punch, 4), burnhand=(burnhand, 3), staff=(staff, 3), whump=(whump, 3), body=(body, 3), swayed=(swayed, 1),
                raised=(raised, 1), hew=(hew, 3), storm=(storm, 2), thrown=(thrown, 2), flint=(flint, 1), burning=(burning, 2),
                homesfull=(homesfull, 1), bowl=(bowl, 1), fed=(fed, 1), herfall=(herfall, 1), herback=(herback, 1), shehere=(shehere, 1), dusk=(dusk, 1), omen=(omen, 1), arms=(arms, 1), craft=(craft, 1),
                skycrack=(skycrack, 2), hatch=(hatch, 1), swoop=(swoop, 1), lost=(lost, 1), pick=(pick, 2), go=(go, 2), fight=(fight, 2), work=(work, 2), place=(place, 1))
