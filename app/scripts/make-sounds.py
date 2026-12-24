"""Kupa seviyesi seslerini üretir (metal ailesi): 44,1 kHz, 16 bit, mono WAV.
Çalıştır: python app/scripts/make-sounds.py  (numpy gerekir)
Platinin ilk üç notası bildirimdeki üç vuruşla aynı aralıkta (0,18 sn) gelir."""
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "src-tauri" / "sounds"
rng = np.random.default_rng(7)
D5, FS5, A5, D6, FS6, A6 = 587.33, 739.99, 880.0, 1174.66, 1479.98, 1760.0
# (temel frekansa oran, sönüm sn, güç): vurulan metalin uyumsuz üst sesleri
PARTIALS = [(1, .16, 1), (1.506, .11, .32), (2.0, .12, .38), (2.74, .07, .22), (3.76, .045, .13), (5.2, .03, .06)]


def note(f, length, k=1.0):
    t = np.arange(int(length * SR)) / SR
    y = np.zeros_like(t)
    for ratio, decay, gain in PARTIALS:
        if f * ratio < 17000:
            for detune in (-.0007, .0007):
                y += .5 * gain * np.sin(2 * np.pi * f * ratio * (1 + detune) * t + rng.uniform(0, .6)) * (1 - np.exp(-t / .0015)) * np.exp(-t / (decay * k))
    n = rng.standard_normal(len(t))  # vuruşun kısa tıkırtısı
    spectrum = np.fft.rfft(n) / (1 + (np.fft.rfftfreq(len(n), 1 / SR) / 5200) ** 4)
    n = np.fft.irfft(spectrum, len(n))
    return y + .10 * n / np.abs(n).max() * np.exp(-t / .006)


def mix(length, parts):
    y = np.zeros(int(length * SR))
    for start, gain, x in parts:
        i = int(start * SR)
        n = min(len(x), len(y) - i)
        y[i:i + n] += gain * x[:n]
    return y


def room(y, amount):
    out = y.copy()
    for ms, gain in ((23, .30), (37, .24), (53, .18), (79, .12), (113, .07)):
        k = int(ms * SR / 1000)
        out[k:] += amount * gain * y[:-k]
    return out


def loudness(y):
    w = int(.2 * SR)
    return max(np.sqrt(np.mean(y[i:i + w] ** 2)) for i in range(0, max(1, len(y) - w), 1000))


sounds = {
    "bronze": (-25, room(mix(.38, [(0, 1, note(D5, .38, .7))]), .125)),
    "silver": (-23.5, room(mix(.55, [(0, .55, note(D5, .5, .7)), (.075, 1, note(A5, .47, .9))]), .175)),
    "gold": (-22, room(mix(.85, [(0, .55, note(D5, .6, .8)), (.085, .7, note(A5, .6, .9)), (.17, 1, note(D6, .68, 1.15))]), .25)),
    "platinum": (-21, room(mix(1.65, [
        (0, .5, note(D5, .8, 1)), (.18, .55, note(FS5, .8, 1)), (.36, .65, note(A5, .9, 1.1)),
        (.56, .95, note(D6, 1.1, 1.6)), (.57, .38, note(FS6, 1.0, 1.4)), (.575, .28, note(A5, 1.05, 1.8)), (.6, .10, note(A6 * 1.3348, .9, 1.2)),
    ]), .3)),
}
for name, (target, y) in sounds.items():
    n = int(.06 * SR)
    y[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    y = y * 10 ** (target / 20) * 2.2 / loudness(y)
    y *= min(1, .8 / np.abs(y).max())
    with wave.open(str(OUT / f"{name}.wav"), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(SR)
        f.writeframes((y * 32767).astype("<i2").tobytes())
    print(f"{name}.wav {len(y) / SR:.2f} sn, gürlük {20 * np.log10(loudness(y)):.1f} dB")
