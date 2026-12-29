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


def outside():
    """Pencerenin ardı: ay ışığında karlı orman."""
    w, h = 2048, 1024
    r = np.random.default_rng(8)
    y, x = np.mgrid[0:h, 0:w]
    img = ramp(y / h, (0, "#060d1c"), (.45, "#142a47"), (.62, "#2c4a6c"), (1, "#3c5a7a"))
    for _ in range(420):
        sx, sy, b = r.integers(2, w - 2), int(r.random() ** 1.4 * h * .5), r.random() ** 3
        img[sy:sy + 2, sx:sx + 2] += 170 * b + 20
    moon = np.sqrt((x - 1330) ** 2 + (y - 210) ** 2)
    img += (np.exp(-(moon / 210) ** 1.1) * 70)[..., None] * np.array([.75, .9, 1.1])
    img = np.where((moon < 38)[..., None], np.array([238, 240, 232.]) - 14 * (np.sin(x / 9) * np.cos(y / 11) > .4)[..., None], img)

    def ridge(base, amp, seed, col, snow):
        nonlocal img
        n = sum(np.sin(np.arange(w) * 2 * np.pi * f / w + p) * a for f, a, p in zip([1, 2, 5, 9, 17, 31], [1, .8, .4, .25, .13, .07], np.random.default_rng(seed).random(6) * 6.28))
        top = base - amp * n
        m = np.clip(y - top[None, :], 0, 1)[..., None]
        s = np.clip(1 - (y - top[None, :]) / (90 + 60 * np.sin(x / 23 + y / 31)), 0, 1)[..., None]
        img = img * (1 - m) + m * (np.array(col) * (1 - s * snow) + np.array([150, 176, 204]) * s * snow)

    ridge(560, 60, 1, [34, 54, 80], .55)
    ridge(640, 34, 2, [26, 43, 64], .35)

    NEEDLE = noise(31, 60, 90)

    def pine(cx, foot, ht, tone):
        nonlocal img
        x0, x1 = max(0, int(cx - ht * .3)), min(w, int(cx + ht * .3))
        y0, y1 = max(0, int(foot - ht)), min(h, int(foot))
        yy, xx = np.mgrid[y0:y1, x0:x1]
        t = np.clip((yy - (foot - ht)) / ht, 0, 1)
        layers = 11 + int(cx) % 4
        rough = NEEDLE[yy % N, (xx + int(cx) * 7) % N]
        saw = (t * layers) % 1
        half = ht * .225 * (t ** .8) * (.70 + .30 * saw + .22 * rough)
        dx = np.abs(xx - cx)
        m = np.clip(half - dx, 0, 1)[..., None]
        snow = np.clip((.38 - saw + .30 * rough) * 1.8, 0, 1) * (.45 + .45 * (xx > cx)) * np.clip(1.4 - dx / (half + 1), 0, 1)
        col = np.array(tone)[None, None] * (1 + .25 * np.clip((xx - cx) / (ht * .1), -1, 1) + .25 * rough)[..., None] + snow[..., None] * np.array([118, 148, 180]) * (tone[2] / 40)
        img[y0:y1, x0:x1] = img[y0:y1, x0:x1] * (1 - m) + col * m

    for cx in np.linspace(-20, w + 20, 74):
        pine(cx + r.normal(0, 10), 720 + r.normal(0, 10), r.uniform(100, 190), [17, 30, 44])
    ground = np.clip((y - (715 + 16 * np.sin(x / 170) + 7 * np.sin(x / 47))) / 14, 0, 1)[..., None]
    gcol = ramp((y - 700) / 324, (0, "#5f7f9f"), (.5, "#7f9dbb"), (1, "#a3bbd2")) * (1 + .05 * np.sin(x / 90 + y / 40))[..., None]
    img = img * (1 - ground) + gcol * ground
    for cx, foot, ht in sorted([(110, 905, 560), (330, 850, 390), (520, 800, 300), (1010, 790, 270), (1560, 830, 370), (1770, 930, 640), (1960, 850, 420), (760, 775, 220), (1220, 778, 230)], key=lambda p: p[1]):
        pine(cx, foot, ht, [13, 24, 36])
    save("outside", img + r.normal(0, 1.2, (h, w, 1)), 84)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for f in (wood, stone, fabric, rug, outside):
        f()
    print({p.name: p.stat().st_size // 1024 for p in OUT.glob("*.webp")})
