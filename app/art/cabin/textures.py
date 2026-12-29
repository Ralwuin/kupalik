"""Dağ evinin dokuları: hepsi burada üretilir, dışarıdan görsel alınmaz. Çalıştır: python art/cabin/textures.py
Her doku kendini tekrarlar (döşenebilir). *_n: yüzey kabartması."""
import numpy as np
from pathlib import Path
from PIL import Image

OUT = Path(__file__).parents[2] / "src/main/room/assets"
N = 1024
V, U = np.mgrid[0:N, 0:N] / N


def noise(seed, fu, fv, slope=1.6):
    """Döşenebilir gürültü: fu, fv = iki yöndeki en baskın tekrar sayısı."""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((N, N)))
    ky, kx = np.fft.fftfreq(N) * N, np.fft.fftfreq(N) * N
    k = np.sqrt((kx[None, :] / fu) ** 2 + (ky[:, None] / fv) ** 2)
    a = np.fft.ifft2(f * np.where(k < 1e-6, 0, np.exp(-0.5 * np.minimum(k, 40) ** 2) + 0.12 / (1 + k ** (2 * slope)))).real
    return (a - a.mean()) / a.std()


def ramp(x, *stops):
    x = np.clip(x, 0, 1)
    pos = np.array([s[0] for s in stops])
    col = np.array([[int(s[1][i:i + 2], 16) for i in (1, 3, 5)] for s in stops], float)
    return np.stack([np.interp(x, pos, col[:, c]) for c in range(3)], -1)


def save(name, rgb, q=88):
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(OUT / f"{name}.webp", quality=q, method=6)


def normal(name, h, strength, q=90):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    save(name, n * 127.5 + 127.5, q)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def wood():
    """Bir karo: damar boyunca 1,4 m, enine 0,7 m."""
    w = 0.020 * noise(1, 1, 1.6) + 0.0035 * noise(2, 3, 14)
    v = V + w
    knots = np.zeros((N, N))
    r = np.random.default_rng(5)
    for cu, cv, s in [(.18, .22, .030), (.63, .71, .038), (.86, .38, .022), (.40, .52, .018)]:
        du = (U - cu + .5) % 1 - .5
        dv = (V - cv + .5) % 1 - .5
        d = np.sqrt((du * .55) ** 2 + dv ** 2)
        v = v + np.sign(dv) * s * np.exp(-(d / (s * 2.2)) ** 2) * .9
        knots = np.maximum(knots, np.exp(-(d / (s * .62)) ** 2))
    ring = (v * 19 + .35 * noise(7, .8, 6)) % 1
    ring = ring ** 1.6 * smooth(1, .72, ring) * 1.5 * (.75 + .25 * noise(8, 1, 12))
    fibre = noise(3, 5, 260)
    broad = noise(4, 1.5, 5)
    x = .42 + .20 * ring + .055 * fibre + .07 * broad
    x = x * (1 - knots) + .98 * knots
    pores = smooth(1.55, 2.4, noise(6, 9, 330)) * .35
    # Açık ve yansız tutulur: her parçanın rengi modelde verilir.
    save("wood", ramp(x + pores, (0, "#f3dcc0"), (.4, "#dcb88f"), (.7, "#b98a5e"), (1, "#6d4527")))
    normal("wood_n", -.55 * ring - .16 * fibre - pores * 1.6 - knots * .8, 2.4)


def stone():
    a = noise(11, 3, 3) * .5 + noise(12, 11, 11) * .33 + noise(13, 46, 46) * .2
    speck = smooth(1.5, 2.6, noise(14, 95, 95))
    x = .5 + .17 * a - .28 * speck
    base = ramp(x, (0, "#5d5751"), (.5, "#a09689"), (1, "#d8cfc2"))
    warm = smooth(.2, 1.6, noise(15, 2, 3))[..., None]
    save("stone", base * (1 - .28 * warm) + np.array([176, 138, 104]) * .28 * warm)
    normal("stone_n", a + .35 * noise(16, 130, 130) * .35 - speck * .5, 3.2)


def fabric():
    """Kalın dokuma: 0,25 m'lik karo."""
    k = 40
    a, b = np.sin(2 * np.pi * k * U), np.sin(2 * np.pi * k * V)
    over = np.sign(np.sin(np.pi * (np.floor(k * U * 2) + np.floor(k * V * 2)) + np.pi / 2))
    h = np.where(over > 0, np.abs(a) ** .6, np.abs(b) ** .6) + .16 * noise(21, 150, 150) + .1 * noise(22, 6, 6)
    x = .62 + .26 * (h - h.mean()) + .05 * noise(23, 5, 5)
    save("fabric", ramp(x, (0, "#8d8d8d"), (1, "#ffffff")), 84)
    normal("fabric_n", h, 1.9, 86)


def rug():
    """İskandinav desenli halı: 3,2 x 2,2 m, tek parça."""
    w, hgt = 1600, 1100
    cream, red, dark, ochre = (np.array(c, float) for c in ([222, 205, 176], [122, 40, 30], [43, 33, 31], [190, 126, 54]))
    c = 10  # bir ilmek
    gw, gh = w // c, hgt // c
    g = np.zeros((gh, gw), int)
    y, x = np.mgrid[0:gh, 0:gw]
    edge = np.minimum(np.minimum(x, gw - 1 - x), np.minimum(y, gh - 1 - y))
    g[:] = 1
    g[(edge >= 3) & (edge < 5)] = 0
    band = (edge >= 7) & (edge < 15)
    along = np.where((x == edge) | (gw - 1 - x == edge), y, x)
    g[band] = 2
    zig = np.abs((along % 12) - 6)
    g[band & (np.abs(edge - 7 - zig * 1.1) < 1.3)] = 0
    g[(edge >= 15) & (edge < 17)] = 3
    inner = edge >= 19
    # Ortada iç içe baklavalar ve sekiz kollu yıldızlar.
    px, py = (x - gw / 2 + .5) % 46 - 23, (y - gh / 2 + .5) % 46 - 23
    d = np.abs(px) + np.abs(py)
    g[inner & (np.abs(d - 21) < 1.2)] = 0
    g[inner & (np.abs(d - 17) < 1)] = 3
    ax, ay = np.abs(px), np.abs(py)
    star = ((ax + ay < 13) & (np.abs(ax - ay) > 1.2) & (np.minimum(ax, ay) < 5.2)) | ((np.abs(ax - ay) < 1.2) & (ax < 7))
    g[inner & star] = 0
    g[inner & (ax + ay < 3.2)] = 1
    far = 46 - d
    g[inner & (far < 6)] = 3
    g[inner & (far < 3)] = 2
    img = np.stack([cream, red, dark, ochre])[g].repeat(c, 0).repeat(c, 1)
    r = np.random.default_rng(3)
    yy, xx = np.mgrid[0:hgt, 0:w]
    knit = .80 + .20 * np.abs(np.sin(np.pi * xx / c)) ** .5 * np.abs(np.sin(np.pi * (yy + 3 * np.abs(xx % c - c / 2) / c) / c)) ** .5
    wool = 1 + .07 * r.standard_normal((hgt, w))
    fade = 1 + .05 * np.sin(yy / 61) * np.sin(xx / 97)
    save("rug", img * (knit * wool * fade)[..., None], 86)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for f in (wood, stone, fabric, rug):
        f()
    print({p.name: p.stat().st_size // 1024 for p in OUT.glob("*.webp")})
