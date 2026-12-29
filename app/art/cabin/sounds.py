"""Evin sesleri: hepsi gerçek kayıt, burada yalnızca kesilir, seviyesi eşitlenir ve döngüye çevrilir. Çalıştır: python art/cabin/sounds.py
Kayıtlar %USERPROFILE%/.kupalik/sesler altında durur (hepsi CC0): bigsoundbank.com 1019 (yaz yağmuru, teras), 0820 (çadırda yağmur), şömine,
ayak sesi, merdiven, saat, sayfa, kedi mırıltısı ve muhabbet kuşu kayıtları; archive.org OpenGoldbergVariations, 01 Aria (Kimiko Ishizaka, piyano)."""
import subprocess
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

FROM, OUT, R = Path.home() / ".kupalik/sesler", Path(__file__).parents[2] / "src/main/room/assets", 48000


def load(name, start=0.0, secs=None):
    cut = ["-ss", str(start), *(["-t", str(secs)] if secs else [])]
    raw = subprocess.run(["ffmpeg", "-v", "error", *cut, "-i", str(FROM / f"{name}.ogg"), "-ac", "2", "-ar", str(R), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).astype(float)


def level(x, db):
    """Ortalama seviyeyi eşitler, sivri tepeleri yumuşatır."""
    x = x * 10 ** (db / 20) / np.sqrt((x ** 2).mean())
    return np.where(np.abs(x) > .5, np.sign(x) * (.5 + .45 * np.tanh((np.abs(x) - .5) / .45)), x)


def band(x, low=0.0, high=1e9):
    f = np.fft.rfftfreq(len(x), 1 / R)[:, None]
    gain = 1 / (1 + (f / high) ** 4) * (1 - 1 / (1 + (f / max(low, 1e-3)) ** 4))
    return np.fft.irfft(np.fft.rfft(x, axis=0) * gain, len(x), axis=0)


def loop(x, secs, melt=2.0):
    """Sonu başına eriyen döngü; başın yarım saniyesi sona da eklenir, sıkıştırma payı olsun."""
    n, m = round(secs * R), round(melt * R)
    k = np.linspace(0, 1, m)[:, None]
    y = x[:n].copy()
    y[:m] = x[:m] * np.sqrt(k) + x[n:n + m] * np.sqrt(1 - k)
    return np.concatenate([y, y[:R // 2]])


def fade(x, start, end):
    a, b = max(1, round(start * R)), round(end * R)
    x = x.copy()
    x[:a] *= np.linspace(0, 1, a)[:, None]
    x[-b:] *= np.linspace(1, 0, b)[:, None] ** 2
    return x


def save(name, x, rate, mono=False):
    x = x.mean(1, keepdims=True) if mono else x
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(R), "-ac", str(x.shape[1]), "-i", "-", "-c:a", "libopus", "-b:a", f"{rate}k", str(OUT / f"{name}.webm")], input=x.astype("<f4").tobytes(), check=True)
    print(f"{name:6} {len(x) / R:7.2f} sn  tepe {np.abs(x).max():.2f}  {(OUT / f'{name}.webm').stat().st_size // 1024} KB", flush=True)


def fire():
    save("fire", level(loop(level(load("somine5", 0, 40), -26) + level(load("somine1", 6, 40), -31), 37), -25), 64)


def flare():
    save("flare", fade(level(load("somine3", 137.6, 4), -20), .05, 1.6), 56)


def rain():
    save("rain", level(loop(band(load("yagmur1", 4, 45), 90), 42), -25), 72)


def roof():
    save("roof", level(loop(band(load("yagmur2", 20, 45), 60), 42), -25), 72)


def music():
    x = load("aria")
    save("music", np.concatenate([fade(x * .5 / np.abs(x).max() * 1.7, .02, 2), np.zeros((R * 4, 2))]), 96)


def clock():
    """Sekiz vuruşluk döngü; kayıttaki saat saniyede bir vurur."""
    x = band(load("saat", .12), 120)
    save("tick", loop(x * .7 / np.abs(x).max(), 7.98, .05), 48, True)


def page():
    save("page", fade(level(load("sayfa"), -24), .005, .1), 56)


def steps():
    """Yarım saniyelik gözler: 0-7 tahta, 8-11 merdiven, 12-17 halı."""
    def cuts(name, *at):
        for t in at:
            x = load(name, t - .03, .47)
            yield fade(band(x / np.abs(x).max() * .5, 45), .008, .16)
    wood = list(cuts("adim1", 1.12, 1.74, 2.35, 2.97, 3.58, 4.16, 5.46, 6.14))
    rug = [band(x, 45, 420) * 1.1 for x in wood[:6]]
    out = [np.concatenate([x, np.zeros((R // 2 - len(x), 2))]) for x in [*wood, *cuts("merdiven", 1.05, 1.66, 3.54, 4.84), *rug]]
    save("steps", np.concatenate([*out, np.zeros((R // 5, 2))]), 56, True)


def purr():
    save("purr", loop(level(band(load("kedi1", .15, 9.8), 24), -22), 8.4, 1.2), 56, True)


def bird():
    """Muhabbet kuşu: üç saniyelik altı cıvıltı; kaydın cıvıltısı en bol yerleri."""
    x = band(load("kus", 38, 24), 1300)
    n = 3 * R
    power = np.convolve((x.mean(1) ** 2), np.ones(R // 4), "same")
    starts, out = [], []
    for at in np.argsort(-np.array([power[i:i + n].mean() for i in range(0, len(x) - n, R // 4)])) * (R // 4):
        if all(abs(at - o) >= n for o in starts) and len(starts) < 6:
            starts.append(at)
    for at in sorted(starts):
        cut = x[at:at + n]
        out.append(fade(cut * .5 / np.abs(cut).max(), .08, .5))
    print("cıvıltı", len(out), [round(38 + a / R, 1) for a in sorted(starts)])
    save("bird", np.concatenate([*out, np.zeros((R // 5, 2))]), 56, True)


if __name__ == "__main__":
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(lambda f: f(), (fire, flare, rain, roof, music, clock, page, steps, purr, bird)))
