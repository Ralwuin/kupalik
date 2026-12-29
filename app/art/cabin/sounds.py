"""Odanın sesleri: hepsi burada hesaplanır, dışarıdan kayıt yok.
Çalıştır: python art/cabin/sounds.py (numpy ve libopus'lu ffmpeg ister)."""
import subprocess
import sys
from pathlib import Path

import numpy as np

SR = 48000
OUT = Path(__file__).parents[2] / "src/main/room/assets"
rng = np.random.default_rng(11)


def band(x, lo=0, hi=SR / 2, soft=.25):
    """Yumuşak kenarlı süzgeç (oktav olarak `soft`)."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    lf = np.log2(np.maximum(f, 1))
    g = np.ones_like(f)
    if lo:
        g /= 1 + np.exp(-(lf - np.log2(lo)) / soft * 2)
    if hi < SR / 2:
        g /= 1 + np.exp((lf - np.log2(hi)) / soft * 2)
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))


def noise(n, tilt=0):
    """`tilt` 1: pembe, 2: kahverengi."""
    s = np.fft.rfft(rng.normal(size=n))
    f = np.maximum(np.fft.rfftfreq(n, 1 / SR), 20)
    x = np.fft.irfft(s / f ** (tilt / 2), n)
    return x / np.abs(x).max()


def slow(n, hz, lo=0, hi=1):
    """Yavaş, düzensiz iniş çıkış; başı sonuna bağlanır."""
    k = max(4, int(n / SR * hz))
    p = rng.uniform(0, 1, k)
    x = np.linspace(0, k, n, endpoint=False)
    i = x.astype(int)
    f = (1 - np.cos((x - i) * np.pi)) / 2
    return lo + (hi - lo) * (p[i % k] * (1 - f) + p[(i + 1) % k] * f)


def put(buf, at, x, pan=0.0, gain=1.0):
    """Sesi döngünün içine koyar; taşan kısmı başa sarar."""
    idx = (int(at) + np.arange(len(x))) % len(buf)
    np.add.at(buf[:, 0], idx, x * gain * np.cos((pan + 1) * np.pi / 4))
    np.add.at(buf[:, 1], idx, x * gain * np.sin((pan + 1) * np.pi / 4))


def room(x, secs, wet, dark=2600):
    """Ahşap oda yankısı; döngüyü bozmaz (çevrimsel)."""
    n = len(x)
    m = int(secs * SR)
    t = np.arange(m) / SR
    out = x.copy()
    for c in range(2):
        ir = band(rng.normal(size=m) * np.exp(-6.9 * t / secs) * np.minimum(1, t / .012), 140, dark)
        ir /= np.sqrt((ir ** 2).sum())
        out[:, c] += wet * np.fft.irfft(np.fft.rfft(x[:, c]) * np.fft.rfft(ir, n), n)
    return out


def fire():
    n = 23 * SR
    out = np.zeros((n, 2))
    # Alevin uğultusu ve hışırtısı
    for lo, hi, g, hz in ((45, 190, .30, 2.6), (300, 1400, .045, 3.5), (1800, 6500, .012, 5)):
        for c in range(2):
            x = band(noise(n, 1), lo, hi)
            out[:, c] += x / np.abs(x).max() * g * slow(n, hz, .35, 1)
    # Çıtırtılar: kısa, kuru; arada tok bir patlama
    at = 0
    while at < n:
        burst = rng.random() < .2
        for _ in range(rng.integers(3, 11) if burst else 1):
            ln = int(SR * rng.uniform(.0015, .009))
            t = np.arange(ln * 5) / SR
            f = rng.uniform(700, 4200)
            x = (rng.normal(size=len(t)) * .6 + np.sin(2 * np.pi * f * t + rng.uniform(0, 6))) * np.exp(-t / (ln / SR))
            x *= np.minimum(1, t / .0002)
            put(out, at, x, rng.uniform(-.5, .5), .2 * rng.beta(1.2, 4.5) + .015)
            at += SR * rng.exponential(.03)
        at += SR * rng.exponential(.16)
    for _ in range(9):
        t = np.arange(int(.12 * SR)) / SR
        x = np.sin(2 * np.pi * rng.uniform(120, 260) * t) * np.exp(-t / .018) + band(rng.normal(size=len(t)), 400, 1800) * np.exp(-t / .007) * 1.2
        put(out, rng.integers(n), x, rng.uniform(-.3, .3), .22)
    for c in range(2):
        out[:, c] = band(out[:, c], 40, 5200, .5)
    return room(out, .5, .22)


def wind():
    n = 31 * SR
    out = np.zeros((n, 2))
    for c in range(2):
        for lo, hi, g in ((60, 240, 1), (240, 520, .42), (520, 900, .1)):
            x = band(noise(n, 1.4), lo, hi, .2)
            out[:, c] += x / np.abs(x).max() * g * slow(n, .33, .12, 1) ** 1.6
    return room(out, 1.2, .3, 900) * .6


def step(kind):
    t = np.arange(int(.34 * SR)) / SR
    x = np.zeros_like(t)
    for f, d, g in ((rng.uniform(70, 88), .035, 1), (rng.uniform(150, 185), .022, .5), (rng.uniform(300, 380), .012, .2)):
        x += g * np.sin(2 * np.pi * f * t * (1 - .25 * t)) * np.exp(-t / d)
    x += band(rng.normal(size=len(t)), 300, 1600) * np.exp(-t / .012) * (.35 if kind == "wood" else .1)
    # Parmak ucunun değmesi
    k = int(.085 * SR)
    x[k:] += .35 * (np.sin(2 * np.pi * rng.uniform(110, 140) * t[:-k]) * np.exp(-t[:-k] / .02) + band(rng.normal(size=len(t) - k), 400, 1500) * np.exp(-t[:-k] / .01) * .3)
    x *= np.minimum(1, t / .002)
    x = band(x, 50, 1500 if kind == "wood" else 420, .4)
    if kind == "wood" and rng.random() < .3:  # tahta gıcırtısı
        f = 420 + 160 * np.sin(np.linspace(0, 2.4, len(t)))
        x += .02 * np.sign(np.sin(np.cumsum(2 * np.pi * f / SR))) * np.hanning(len(t)) * rng.uniform(.4, 1)
    return room(np.stack([x, x], 1), .3, .12)


def page():
    """Kitabın rafta kayması, kapağın açılması, sayfaların dönmesi."""
    n = int(1.7 * SR)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    slide = band(rng.normal(size=n), 500, 2200) * np.exp(-((t - .16) / .09) ** 2) * .10
    put(out, 0, slide[: n - 1], -.1)
    for at, ln, g, pan in ((.62, .16, .16, .2), (.80, .15, .15, .05), (.98, .17, .17, -.15)):
        m = int(ln * 2.4 * SR)
        u = np.arange(m) / SR
        x = band(rng.normal(size=m), 1100, 6500) * np.exp(-((u - ln) / (ln * .42)) ** 2) * (1 + .7 * np.sin(2 * np.pi * rng.uniform(26, 40) * u))
        put(out, at * SR - ln * SR, x, pan, g)
    u = np.arange(int(.14 * SR)) / SR
    put(out, 1.2 * SR, np.sin(2 * np.pi * 125 * u) * np.exp(-u / .02) + band(rng.normal(size=len(u)), 300, 1500) * np.exp(-u / .009) * .4, -.3, .32)
    out[:, 0], out[:, 1] = band(out[:, 0], 80, 6000), band(out[:, 1], 80, 6000)
    return room(out, .35, .12) * np.minimum(1, (n - np.arange(n)) / 2400)[:, None]


def purr():
    n = int(6 * SR)
    t = np.arange(n) / SR
    x = np.zeros(n)
    for k in range(2):  # nefes al, ver
        for at, ln, f, g in ((.1, 1.25, 26, .8), (1.5, 1.3, 23, 1)):
            a = at + k * 3
            env = np.clip((t - a) / .16, 0, 1) * np.clip((a + ln - t) / .25, 0, 1)
            beat = np.clip(np.sin(2 * np.pi * f * t), 0, 1) ** 3
            x += env * beat * g * (band(noise(n, 1), 60, 420) * 4 + .3 * np.sin(2 * np.pi * f * 4 * t))
    x = band(x, 55, 600, .4)
    return room(np.stack([x, x], 1), .25, .08) * np.minimum(1, (n - np.arange(n)) / 4800)[:, None]


def tick():
    t = np.arange(int(.12 * SR)) / SR
    x = sum(g * np.sin(2 * np.pi * f * t) * np.exp(-t / d) for f, d, g in ((1450, .006, .7), (820, .011, .6), (310, .02, .7)))
    return room(np.stack([x, x], 1), .3, .25)


def flare():
    """Maşayla karıştırılan ateş: kütük kayar, kıvılcım sıçrar."""
    n = int(2.6 * SR)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    u = np.arange(int(.25 * SR)) / SR
    for at, f in ((.02, 150), (.2, 112)):
        put(out, at * SR, (np.sin(2 * np.pi * f * u) + .5 * band(rng.normal(size=len(u)), 200, 1300)) * np.exp(-u / .03), 0, .45)
    x = band(noise(n, 1), 160, 2400) * np.clip(t / .25, 0, 1) * np.exp(-np.maximum(0, t - .3) / .6)
    put(out, 0, x[: n - 1], 0, .8)
    for _ in range(90):
        a = .1 + rng.exponential(.55)
        if a < 2.4:
            v = np.arange(int(.012 * SR)) / SR
            put(out, a * SR, rng.normal(size=len(v)) * np.exp(-v / .0016), rng.uniform(-.7, .7), .16 * rng.random())
    return room(out, .5, .2) * np.minimum(1, (n - np.arange(n)) / 9600)[:, None]


# ---------------------------------------------------------------- pikaptaki plak: yavaş, keçe tuşlu piyano
def key(midi, secs, vel):
    f0 = 440 * 2 ** ((midi - 69) / 12)
    t = np.arange(int(secs * SR)) / SR
    x = np.zeros_like(t)
    for k in range(1, 13):
        f = f0 * k * np.sqrt(1 + .00032 * k * k)
        if f > 5200:
            break
        g = vel ** (.4 + .22 * k) / k ** 1.55
        tau = 2.9 * (110 / max(f0, 60)) ** .42 / (1 + .32 * (k - 1))
        for det in (-.35, .35):
            x += g * np.sin(2 * np.pi * (f + det * .5) * t + rng.uniform(0, 6)) * (.72 * np.exp(-t / tau) + .28 * np.exp(-t / (tau * 2.7)))
    # Keçe çekicin yumuşak vuruşu
    x += band(rng.normal(size=len(t)), 140, 620) * np.exp(-t / .016) * .16 * vel
    x *= np.minimum(1, t / .007) * np.clip((secs - t) / .28, 0, 1)
    return x


def music():
    beat = 60 / 63
    bars = 32
    n = int(bars * 4 * beat * SR)
    out, pad = np.zeros((n, 2)), np.zeros((n, 2))
    # (bas, eller) -- Fa majör, iki uzun tur
    A = [(41, (57, 60, 64, 67)), (38, (57, 60, 65, 69)), (46, (58, 62, 65, 69)), (36, (58, 60, 65, 67))]
    C = [(45, (55, 60, 64, 67)), (38, (57, 60, 64, 65)), (43, (58, 62, 65, 69)), (36, (58, 62, 64, 67))]
    E = [(46, (57, 62, 65, 69)), (45, (55, 60, 64, 67)), (43, (58, 62, 65, 69)), (36, (58, 60, 64, 67))]
    F = [(46, (57, 62, 65, 69)), (48, (58, 62, 64, 67)), (41, (57, 60, 64, 67)), (41, (55, 57, 60, 65))]
    chords = A + C + A + E + A + C + E + F
    # Üst ses: vuruş, nota, uzunluk; boş ölçüler nefes alır
    tune = {
        0: ((0, 72, 2), (2, 76, 1), (3, 74, 1)), 1: ((0, 72, 3),), 2: ((0, 74, 1.5), (1.5, 72, .5), (2, 69, 2)), 3: ((0, 70, 1), (1, 67, 3)),
        4: ((0, 67, 1.5), (1.5, 72, .5), (2, 76, 2)), 5: ((0, 74, 1), (1, 72, 1), (2, 69, 2)), 6: ((0, 70, 3), (3, 72, 1)), 7: ((0, 74, 4),),
        10: ((0, 77, 1.5), (1.5, 76, .5), (2, 74, 2)), 11: ((0, 72, 3),), 12: ((0, 69, 1), (1, 74, 1), (2, 77, 2)), 13: ((0, 76, 1.5), (1.5, 72, .5), (2, 67, 2)), 14: ((0, 70, 1), (1, 74, 1), (2, 72, 2)), 15: ((0, 67, 4),),
        16: ((0, 72, 2), (2, 76, 1), (3, 79, 1)), 17: ((0, 77, 3), (3, 76, 1)), 18: ((0, 74, 1.5), (1.5, 72, .5), (2, 69, 2)), 19: ((0, 70, 1), (1, 67, 3)),
        21: ((1, 69, 1), (2, 72, 2)), 22: ((0, 74, 2), (2, 77, 2)), 23: ((0, 76, 3),), 24: ((0, 77, 1.5), (1.5, 74, .5), (2, 69, 2)), 25: ((0, 72, 3),), 26: ((0, 70, 1), (1, 69, 1), (2, 65, 2)), 27: ((0, 64, 4),),
        28: ((0, 69, 1.5), (1.5, 72, .5), (2, 74, 2)), 29: ((0, 72, 1), (1, 70, 1), (2, 67, 2)), 30: ((0, 65, 4),),
    }
    human = lambda: rng.normal(0, .009)  # noqa: E731
    for b, (bass, hands) in enumerate(chords):
        t0 = b * 4 * beat
        swell = .85 + .15 * np.sin(b / bars * 2 * np.pi * 2)
        put(out, (t0 + .02 + human()) * SR, key(bass, 4.4 * beat, .46 * swell), -.25, .62)
        if b % 2:
            put(out, (t0 + 2 * beat + human()) * SR, key(bass + 7, 2.4 * beat, .3 * swell), -.2, .42)
        order = (0, 1, 2, 3, 2, 1) if b % 4 != 3 else (0, 2, 3, 1)
        gap = 4 * beat / 8
        for i, k in enumerate(order):
            put(out, (t0 + (i + 1) * gap + human()) * SR, key(hands[k], 3.1 * beat, rng.uniform(.26, .38) * swell), -.05 + .1 * k, .40)
        for at, m, ln in tune.get(b, ()):
            put(out, (t0 + at * beat + .012 + human()) * SR, key(m, (ln + .8) * beat, rng.uniform(.44, .56) * swell), .22, .62)
        # Çok hafif yaylı dolgu
        ln = int(5.2 * beat * SR)
        t = np.arange(ln) / SR
        env = np.sin(np.pi * np.clip(t / t[-1], 0, 1)) ** .8
        for i, m in enumerate((bass + 12, *hands[:3])):
            f = 440 * 2 ** ((m - 69) / 12)
            x = sum(np.sin(2 * np.pi * f * k * t * (1 + d) + 2 * np.sin(2 * np.pi * .19 * t + i)) / k ** 2 for k in (1, 2, 3) for d in (-.0016, .0013))
            put(pad, (t0 - .5 * beat) * SR % n, x * env, (i - 1.5) * .4, .030)
    out = room(out + room(pad, 2.4, .8), 1.9, .42, 2200)
    # Eski plak: tiz kısılır, hafif dalgalanır, iğne çıtırdar
    pos = np.arange(n) + 26 * np.sin(2 * np.pi * np.arange(n) / n * round(n / SR * .55))
    for c in range(2):
        out[:, c] = np.interp(pos % n, np.arange(n), out[:, c], period=n)
        out[:, c] = band(out[:, c], 55, 3400, .45)
    out *= .5 / np.abs(out).max()
    for _ in range(int(n / SR * 5)):
        v = np.arange(int(.003 * SR)) / SR
        put(out, rng.integers(n), rng.normal(size=len(v)) * np.exp(-v / .0004), rng.uniform(-1, 1), .010 * rng.random() ** 2 + .001)
    out += np.stack([band(noise(n, 1), 200, 5000), band(noise(n, 1), 200, 5000)], 1) * .006
    return out


LOOPS = ("fire", "wind", "music")


def save(name, x, peak, rate):
    if name in LOOPS:  # başı sona eklenir: uygulama 0,2 sn içeriden döndürür, sıkıştırmanın kenarı duyulmaz
        x = np.concatenate([x, x[:SR // 2]])
    x = x * (peak / np.abs(x).max())
    raw = x.astype("<f4").tobytes()
    f = OUT / f"{name}.webm"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-", "-map_metadata", "-1", "-c:a", "libopus", "-b:a", rate, str(f)], input=raw, check=True)
    rms = 20 * np.log10(np.sqrt((x ** 2).mean()))
    f_ = np.fft.rfftfreq(len(x), 1 / SR)
    p = np.abs(np.fft.rfft(x.mean(1))) ** 2
    edge = np.abs(x[0] - x[-1]).max()
    print(f"{name:8} {len(x) / SR:6.1f} sn  {f.stat().st_size // 1024:5} KB  ortalama {rms:6.1f} dB  ağırlık {(f_ * p).sum() / p.sum():6.0f} Hz  ek yeri {edge:.4f}")


SOUNDS = dict(
    fire=(fire, .7, "72k"), wind=(wind, .6, "48k"), music=(music, .8, "96k"), page=(page, .7, "72k"), purr=(purr, .7, "64k"), tick=(tick, .6, "64k"), flare=(flare, .8, "72k"),
    # Dört ahşap, üç halı adımı art arda, her biri yarım saniyelik yuvada
    steps=(lambda: np.concatenate([np.pad(step(k), ((0, SR // 2 - int(.34 * SR)), (0, 0))) for k in ["wood"] * 4 + ["rug"] * 3]), .8, "72k"),
)
if __name__ == "__main__":
    for name in sys.argv[1:] or SOUNDS:
        f, peak, rate = SOUNDS[name]
        save(name, f(), peak, rate)
