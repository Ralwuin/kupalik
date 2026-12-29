"""Kütüphane katı: döşeme, merdiven, korkuluk, kitaplıklar, yuvarlak pencere; alt kattan saat, gitar ve kedi."""
import math

import __main__ as B  # build.py: ölçüler ve ortak eşyalar
import bmesh
from mathutils import Matrix, Vector, noise

from kit import add, at, board, cushion, lathe, lin, pillow, rnd, tube, vary

BOOKS = ["#7a2a20", "#2f4a52", "#3f5138", "#a5763a", "#4a2f45", "#c9b48c", "#8a4a2a", "#27323f", "#6d6a45", "#9c3f2a", "#d9c9a5", "#5b2f22", "#31453f"]


def floor():
    g, W, D, Z, E = "kat", B.W, B.D, B.LOFT, B.EDGE
    S = B.STAIR
    y = -D
    while y < E - .01:
        yy = min(y + .17, E)
        spans = [(-W, W)] if y >= S["y1"] - .02 else [(-W, B.HOLE), (S["x1"], W)]
        for x0, x1 in spans:
            x = x0 - rnd.uniform(0, 1.2)
            while x < x1:
                n = x + rnd.uniform(1.6, 2.8)
                a, b = max(x, x0), min(n, x1)
                if b - a > .04:
                    board(g, (b - a - .003, yy - y - .003, .045), at((a + b) / 2, (y + yy) / 2, Z - .0225), B.FLOOR, bevel=.003, seg=1, by=.2)
                x = n
        y = yy
    for i in range(12):
        x = -W + .35 + i * (2 * W - .7) / 11
        y0 = S["y1"] + .1 if B.HOLE - .1 < x < S["x1"] + .1 else -D
        board(g, (.13, E - y0, .19), at(x, (y0 + E) / 2, Z - .14), B.BEAM, bevel=.012)
    board(g, (2 * W, .22, .3), at(0, E - .02, Z - .17), B.BEAM, bevel=.02)
    board(g, (S["x1"] - B.HOLE + .3, .14, .24), at((S["x1"] + B.HOLE) / 2, S["y1"] + .06, Z - .14), B.BEAM, bevel=.012)
    for x in (B.HOLE - .06, S["x1"] + .06):
        board(g, (.12, S["y1"] - S["y0"] + .1, .24), at(x, (S["y0"] + S["y1"]) / 2, Z - .14), B.BEAM, bevel=.012)
    for x in (-2.35, 2.35):
        board(g, (.2, .2, Z - .3), at(x, E - .02, (Z - .3) / 2), B.BEAM, bevel=.02)
        board(g, (.28, .28, .1), at(x, E - .02, .05), B.DARK, bevel=.015)
        for s in (-1, 1):
            board(g, (.62, .1, .11), at(x + s * .27, E - .02, Z - .56, ry=-s * 45), B.BEAM, bevel=.012)
        B.solid(x - .12, x + .12, E - .14, E + .1)


def rail(p, q, h=.95, ends=(True, True)):
    p, q = Vector(p), Vector(q)
    n = max(1, round((q - p).length / 1.45))
    for i in range(n + 1):
        if (i == 0 and not ends[0]) or (i == n and not ends[1]):
            continue
        c = p.lerp(q, i / n)
        add("kat", "wood", vary(B.BEAM), tube([c, c + Vector((0, 0, h + .1))], [.052, .046], 12), uv=False)
        add("kat", "wood", vary(B.OAK), lathe([(0, 0), (.05, 0), (.062, .03), (.04, .07), (0, .085)], 14), Matrix.Translation(c + Vector((0, 0, h + .1))))
    for z, r in ((h, .036), (.12, .026)):
        add("kat", "wood", vary(B.OAK), tube([p.lerp(q, i / 6) + Vector((0, 0, z)) for i in range(7)], r, 10), uv=False)
    k = int((q - p).length / .135)
    for i in range(1, k):
        c = p.lerp(q, i / k)
        w = rnd.uniform(-.008, .008)
        add("kat", "wood", vary(B.OAK, .2), tube([c + Vector((0, 0, .12)), c + Vector((w, w, h / 2)), c + Vector((0, 0, h))], .0125, 6, False), uv=False)


def stairs():
    g, S, Z = "kat", B.STAIR, B.LOFT
    y0, y1, x0, x1 = S["y0"], S["y1"], S["x0"], S["x1"]
    n = 14
    run, rise = (x1 - x0) / n, Z / n
    a = Vector((x0 - .05, 0, -.04))
    b = Vector((x1, 0, Z - .13))
    for y in (y0 + .05, y1 - .02):
        m = (a + b) / 2
        board(g, ((b - a).length, .07, .27), at(m.x, y, m.z, ry=-math.degrees(math.atan2(b.z - a.z, b.x - a.x))), B.BEAM, bevel=.012)
    for i in range(n - 1):
        board(g, (run + .05, y1 - y0 - .06, .06), at(x0 + (i + .5) * run, (y0 + y1) / 2, (i + 1) * rise - .03), B.OAK, bevel=.014, seg=3, by=.16)
    # Halı yolluk
    for i in range(n - 1):
        board("kat", (run + .056, .56, .012), at(x0 + (i + .5) * run, (y0 + y1) / 2, (i + 1) * rise + .003), "#7a2c20", mat="fabric", bevel=.004)
    rail((x0 + .08, y1 - .02, .1), (x1, y1 - .02, Z - .02), .88)
    E = B.EDGE - .02
    rail((-B.W + .16, E, Z), (B.W - .16, E, Z))
    rail((B.HOLE - .06, y1 + .04, Z), (x1, y1 + .04, Z), ends=(True, False))
    rail((B.HOLE - .06, y0 + .06, Z), (B.HOLE - .06, y1 + .04, Z), ends=(True, False))
    B.up(-B.W, B.W, E - .04, E + .04)
    B.up(B.HOLE - .1, x1 + .02, y1, y1 + .08)
    B.up(B.HOLE - .1, B.HOLE - .02, -B.D, y1 + .08)
    B.solid(x0, x1, y1 - .03, y1 + .03, 0, Z + .9)
    # Merdiven gövdesi: altından geçilmez, üstünde yürünür
    for i in range(1, n):
        B.solid(x0 + i * run, x0 + (i + 1) * run, y0 - .1, y1 + .02, 0, max(0, i * rise - .1))


def round_window():
    rz, r = B.ROUND
    g, y = "pencere", -B.D + .02
    ring = lambda rad, yy: [(rad * math.cos(a), yy, rz + rad * math.sin(a)) for a in [k * math.pi / 32 for k in range(65)]]  # noqa: E731
    for rad, yy, t in ((r + .07, y + .09, .075), (r + .05, y - .02, .075), (r - .02, y + .02, .045)):
        add(g, "wood", vary(B.BEAM, .05), tube(ring(rad, yy), t, 12, False), uv=False)
    board(g, (2 * r, .06, .05), at(0, y - .02, rz), B.BEAM, bevel=.01)
    board(g, (.05, .06, 2 * r), at(0, y - .02, rz), B.BEAM, bevel=.01)
    B.panes.append(dict(at=(0, y - .03, rz), w=2 * r, h=2 * r, turn=1))
    # Önünde minderli sedir
    Z = B.LOFT
    board(g, (2.1, .56, .05), at(0, -B.D + .36, Z + .4), B.OAK, bevel=.01)
    board(g, (2.04, .03, .36), at(0, -B.D + .62, Z + .2), B.OAK, bevel=.006)
    for i in range(3):
        board(g, (.6, .012, .24), at((i - 1) * .67, -B.D + .64, Z + .2), "#a87042", bevel=.006)
    cushion(g, (2.06, .54, .12), at(0, -B.D + .36, Z + .48), "#6d3a2c", round_=9, puff=.12, n=11)
    pillow(g, .46, .46, .17, at(-.84, -B.D + .3, Z + .74, rx=72, rz=-60), "#c08a42")
    pillow(g, .42, .42, .16, at(.86, -B.D + .3, Z + .72, rx=70, rz=62), "#dccbab")
    B.up(-1.08, 1.08, -B.D, -B.D + .66)
    B.spot("alcove", 0, -B.D + .4, Z + .6, 1.7, .55, .3, eye=(0, -B.D + .62, Z + 1.28), to=(-2.5, -B.D - 12, Z - .9))


def tome(g, m, t, d, h, tint):
    """Rafta sırtı görünen kitap: dibi 0'da, sırtı -y'de."""
    board(g, (t, d, h), m @ at(0, 0, h / 2), tint, mat="cloth", bevel=min(.004, t * .2), seg=1, by=.1)
    if t > .024 and rnd.random() < .55:
        for z in rnd.choice(((.82, .16), (.7,), (.86, .8, .2))):
            board(g, (t + .0012, .003, .006), m @ at(0, -d / 2 + .0008, h * z), "#c9a050", mat="brass", bevel=0)


def case(M, w, h, dep=.32, lit=True):
    """Kitap dolu dolap; yerel eksen: x boyunca, -y odaya bakar, sırt y=0."""
    g = "kutup"
    board(g, (w, .02, h), M @ at(0, -.01, h / 2), "#5d3820", bevel=.002)
    for s in (-1, 1):
        board(g, (.045, dep, h), M @ at(s * (w / 2 - .0225), -dep / 2, h / 2), B.OAK, bevel=.008)
    board(g, (w + .06, dep + .05, .05), M @ at(0, -dep / 2 - .01, h + .02), "#8a562f", bevel=.014, seg=3)
    board(g, (w, dep, .09), M @ at(0, -dep / 2 + .01, .045), B.DARK, bevel=.004)
    n = max(2, round((h - .1) / .37))
    step = (h - .1) / n
    for i in range(n):
        z = .1 + i * step
        board(g, (w - .08, dep - .02, .03), M @ at(0, -dep / 2, z - .003), B.OAK, bevel=.006)
        x, end = -w / 2 + .055, w / 2 - .055
        gap = rnd.random()
        while x < end - .02:
            if gap > .55 and abs(x - (gap - .5) * w) < .03 and end - x > .2:
                gap = 0
                k = rnd.randrange(3)
                c = x + .09
                if k == 0:
                    for j in range(3):
                        board(g, (.2, .15, .03), M @ at(c + .02, -dep / 2 - .02, z + .028 + j * .031, rz=rnd.uniform(-9, 9)), rnd.choice(BOOKS), mat="cloth", bevel=.003, seg=1)
                    x += .24
                    continue
                if k == 1:
                    add(g, "glaze", vary(rnd.choice(("#7d8a78", "#a06a48", "#c9bba4")), .1), lathe([(0, 0), (.035, 0), (.058, .05), (.05, .11), (.024, .15), (.03, .165), (.022, .165), (0, .13)], 18), M @ at(c, -dep / 2 - .02, z + .012))
                else:
                    add(g, "wax", "#f0dfbf", lathe([(0, 0), (.03, 0), (.03, .1), (.025, .106), (.018, .098), (0, .096)], 14), M @ at(c, -dep / 2 - .05, z + .012))
                    B.flames.append([round(v, 3) for v in M @ Vector((c, -dep / 2 - .05, z + .115))])
                x += .18
                continue
            t, hh = rnd.uniform(.018, .046), (step - .06) * rnd.uniform(.62, .96)
            if x + t > end:
                break
            tome(g, M @ at(x + t / 2, -.12 - rnd.uniform(0, .025), z + .012), t, .17, hh, rnd.choice(BOOKS))
            x += t + .0015
        if lit:
            for s in (-1, 1):
                x = s * (w / 2 - .05)
                board(g, (.006, .010, step - .09), M @ at(x, -dep + .04, z + step / 2), "#ffb866", mat="glow", bevel=.002, seg=1)
                B.lamps.append(("strip", M @ at(x - s * .008, -dep + .04, z + step / 2, ry=-s * 90), (step - .09) * .8))


def library():
    Z, D, W = B.LOFT, B.D, B.W
    for x, h in ((-4.49, 1.66), (-3.57, 2.04), (-2.65, 2.42), (-1.73, 2.72)):
        case(at(x, -D + .1, Z, rz=180), .92, h)
    B.up(-W, -1.27, -D, -D + .46)
    case(at(-W + .1, -2.75, Z, rz=90), 2.2, 1.2, lit=False)
    B.up(-W, -W + .46, -3.9, -1.6)
    # Merdiven: kitaplığa dayalı
    a, b = Vector((-2.2, -D + 1.0, Z)), Vector((-2.2, -D + .47, Z + 2.5))
    for s in (-1, 1):
        o = Vector((s * .2, 0, 0))
        add("kutup", "wood", vary(B.OAK), tube([a + o, b + o * .85], [.024, .02], 10), uv=False)
    for i in range(1, 8):
        c = a.lerp(b, i / 8)
        add("kutup", "wood", vary(B.OAK), tube([c - Vector((.2, 0, 0)), c + Vector((.2, 0, 0))], .015, 8), uv=False)
    B.up(-2.45, -1.95, -D, -D + 1.04)
    # Alçak kitaplığın üstü: küre, eğrelti, mumlar
    x, z = -W + .27, Z + 1.245
    add("kutup", "brass", "#a57c3c", lathe([(0, 0), (.075, 0), (.07, .012), (.012, .03), (.012, .07), (0, .07)], 24), at(x, -2.0, z))
    ball = lathe([(.115 * math.sin(k * math.pi / 14), -.115 * math.cos(k * math.pi / 14)) for k in range(15)], 28)
    col = ball.loops.layers.float_color.new("Color")
    sea, land = lin("#6d8a86"), lin("#b48a4c")
    for f in ball.faces:
        for lp in f.loops:
            lp[col] = land if noise.noise(lp.vert.co * 13) > .02 else sea
    add("kutup", "glaze", None, ball, at(x, -2.0, z + .2, rx=22), uv=False)
    add("kutup", "brass", "#c0924a", tube([(x, -2.0 + .135 * math.cos(a), z + .2 + .135 * math.sin(a)) for a in [(-1.7 + k * .17) for k in range(20)]], .005, 6), uv=False)
    add("kutup", "glaze", "#8a5a3c", lathe([(0, 0), (.07, 0), (.1, .13), (.09, .135), (0, .12)], 24), at(x, -3.4, z))
    for i in range(26):
        a, l = i * 2.399, rnd.uniform(.2, .36)
        d = Vector((math.cos(a), math.sin(a), 0))
        pts = [Vector((x, -3.4, z + .12)) + d * l * t + Vector((0, 0, .34 * t - .42 * t * t)) for t in (0, .3, .6, 1)]
        for p in pts:
            p.x = max(p.x, -W + .13)
        add("kutup", "leaf", vary("#4a6b38", .25), tube(pts, [.003, .012, .014, .002], 4, False), uv=False)
    for y, h in ((-2.62, .16), (-2.74, .1)):
        add("kutup", "wax", "#f0dfbf", lathe([(0, 0), (.032, 0), (.032, h - .006), (.027, h), (.018, h - .008), (0, h - .01)], 16), at(x, y, z))
        B.flames.append([round(v, 3) for v in (x, y, z + h + .005)])


def reading():
    Z = B.LOFT
    M = at(-2.55, -2.35, Z, rz=-24)
    B.armchair("okuma", M, "#46543c", "#52634a", fleece=False)
    # Kolundan sarkan örgü battaniye
    cushion("okuma", (.24, .5, .05), M @ at(.37, .05, .70), "#d2b98a", round_=4, puff=.1, wrinkle=.012)
    cushion("okuma", (.05, .5, .42), M @ at(.475, .05, .5), "#d2b98a", round_=4, puff=.1, wrinkle=.014)
    B.up(-3.0, -2.1, -2.8, -1.9)
    e = M @ Vector((0, .02, 1.2))
    B.spot("reading", -2.55, -2.35, Z + .5, .75, .75, .5, eye=tuple(e), to=(.2, B.D, 1.5))
    B.shade_lamp("okuma", -3.35, -2.0, Z, 1.24, .21, .14, .27, 17)
    B.up(-3.45, -3.25, -2.1, -1.9)
    M = at(-1.6, -2.3, Z)
    add("okuma", "wood", vary("#7a4b2a"), lathe([(0, .5), (.24, .5), (.25, .515), (.24, .54), (0, .54)], 32), M)
    for k in range(3):
        a = k * 2.094 + .4
        add("okuma", "wood", vary("#5a361f"), tube([(.1 * math.cos(a), .1 * math.sin(a), .5), (.2 * math.cos(a), .2 * math.sin(a), 0)], [.018, .012], 10), M, uv=False)
    B.book("okuma", M @ at(.05, .04, .54, rz=20), .15, .21, .03, "#8a4a2a")
    B.book("okuma", M @ at(.04, .05, .571, rz=-6), .14, .2, .024, "#c9b48c")
    B.mug("okuma", M @ at(-.12, -.06, .54), "#a34a2c")
    B.up(-1.82, -1.38, -2.52, -2.08)
    # Yuvarlak kilim: iç içe halkalar
    rings = [("#d5c3a0", 1.2, 1.08), ("#7a2c20", 1.08, .92), ("#d5c3a0", .92, .87), ("#31453f", .87, .58), ("#c08a42", .58, .52), ("#7a2c20", .52, .0)]
    for c, r1, r0 in rings:
        add("hali", "fabric", vary(c, .04), lathe([(r0, .012), ((r0 + r1) / 2, .016), (r1, .012), (r1, .002)], 64), at(-2.3, -2.3, Z), grain=0)


def study():
    """Üst katın sağı: yazı masası, dürbün; duvarda kar ayakkabıları."""
    g, Z = "masa", B.LOFT
    M = at(B.W - .48, -1.9, Z, rz=-90)
    board(g, (1.45, .66, .045), M @ at(0, 0, .73), "#7a4a29", bevel=.014, seg=3)
    board(g, (1.3, .54, .12), M @ at(0, 0, .65), "#5d3820", bevel=.006)
    for s in (-1, 1):
        board(g, (.4, .012, .085), M @ at(s * .4, -.275, .65), B.OAK, bevel=.005)
        add(g, "brass", "#c0924a", lathe([(0, 0), (.008, 0), (.014, .016), (0, .024)], 12), M @ at(s * .4, -.28, .65, rx=90))
        for k in (-1, 1):
            add(g, "wood", vary(B.DARK), tube([(s * .62, k * .24, .62), (s * .64, k * .26, 0)], [.03, .018], 10), M, uv=False)
    x, y = (M @ Vector((-.5, .1, 0))).xy
    B.shade_lamp(g, x, y, Z + .75, .26, .15, .1, .17, 11)
    # Açık defter ve kalem
    for s in (-1, 1):
        cushion(g, (.17, .24, .014), M @ at(.08 + s * .087, -.08, .762, ry=s * 3), "#e4d6b6", mat="plain", round_=12, puff=.5, wrinkle=.001, n=6)
        for i in range(7):
            board(g, (.12, .002, .0006), M @ at(.08 + s * .087, -.0 - i * .025, .773), "#7d6a4c", mat="plain", bevel=0, by=0)
    add(g, "brass", "#b98a44", tube([(.26, -.16, .762), (.33, -.02, .765)], [.002, .005], 8), M, uv=False)
    for i, c in enumerate(("#7a2a20", "#27323f", "#a5763a")):
        B.book(g, M @ at(.52, .1, .753 + i * .034, rz=8 - i * 9), .17, .24, .033, c)
    B.up(B.W - .82, B.W, -2.65, -1.15)
    N = at(B.W - 1.12, -1.9, Z, rz=10)
    add(g, "leather", "#7a4a2e", lathe([(0, .44), (.19, .44), (.2, .47), (.18, .5), (0, .51)], 28), N)
    for k in range(4):
        a = k * math.pi / 2 + .78
        add(g, "wood", vary(B.OAK), tube([(.13 * math.cos(a), .13 * math.sin(a), .45), (.21 * math.cos(a), .21 * math.sin(a), 0)], [.017, .013], 8), N, uv=False)
    B.up(B.W - 1.32, B.W - .9, -2.1, -1.7)
    # Dürbün: yuvarlak pencereye bakar
    p = Vector((1.18, -B.D + 1.32, Z + 1.3))
    d = Vector((-.42, -1, .1)).normalized()
    for k in range(3):
        a = k * 2.094 + .3
        add(g, "wood", vary("#7a4b2a"), tube([p - Vector((0, 0, .06)), p + Vector((.3 * math.cos(a), .3 * math.sin(a), -1.3))], [.016, .012], 8), uv=False)
    add(g, "brass", "#a57c3c", lathe([(0, -.08), (.03, -.08), (.03, -.02), (.014, 0), (0, 0)], 16), Matrix.Translation(p))
    for a, b, r, m in ((-.32, .3, .036, "#7a3b22"), (.26, .42, .043, None), (-.42, -.3, .024, None), (-.05, 0, .039, None)):
        add(g, "brass" if m is None else "leather", m or "#c0924a", tube([p + d * a, p + d * b], r, 18), uv=False)
    B.up(.98, 1.38, -B.D + 1.1, -B.D + 1.5)
    B.spot("scope", *p, .3, .7, .4, eye=(-.15, -B.D - .35, B.ROUND[0]), to=(-9, -34, 1.9))
    # Kar ayakkabıları
    for s in (-1, 1):
        M = at(2.75 + s * .2, -B.D + .12, 4.15, ry=s * 24)
        pts = [(.13 * math.sin(a) * (1 - .25 * math.cos(a)), 0, .34 * -math.cos(a)) for a in [k * math.pi / 20 for k in range(41)]]
        add(g, "wood", vary("#b0622e"), tube(pts, .011, 8, False), M, uv=False)
        for i in range(-5, 6):
            z = i * .055
            w = .13 * math.sqrt(max(0, 1 - (z / .34) ** 2)) * (1 + .25 * z / .34)
            add(g, "plain", "#c9b188", tube([(-w, 0, z), (w, 0, z + .03)], .0025, 4, False), M, uv=False)
            add(g, "plain", "#c9b188", tube([(-w, .003, z + .03), (w, .003, z)], .0025, 4, False), M, uv=False)


def clock():
    """Ayaklı saat: akrep, yelkovan ve sarkacı uygulama çevirir."""
    g, x, y = "saat", -3.25, -B.D + .3
    board(g, (.5, .32, .32), at(x, y, .16), "#6b4125", bevel=.012)
    for s in (-1, 1):
        board(g, (.05, .26, 1.1), at(x + s * .175, y, .86), "#7a4a29", bevel=.008)
    board(g, (.4, .02, 1.1), at(x, y - .12, .86), "#2c1a10", bevel=.002)
    for z in (.34, 1.38):
        board(g, (.4, .26, .06), at(x, y, z), "#7a4a29", bevel=.008)
    board(g, (.5, .32, .48), at(x, y, 1.65), "#6b4125", bevel=.012)
    board(g, (.58, .38, .05), at(x, y, 1.915), "#8a562f", bevel=.016, seg=3)
    add(g, "wood", vary("#8a562f"), lathe([(0, 0), (.03, 0), (.045, .04), (.02, .09), (0, .11)], 16), at(x, y, 1.94))
    f = y + .162
    add(g, "brass", "#c0924a", lathe([(.17, 0), (.19, 0), (.19, .016), (.17, .016), (.17, 0)], 48), at(x, f, 1.65, rx=-90))
    add(g, "plain", "#efe2c4", lathe([(0, .005), (.172, .005)], 48), at(x, f, 1.65, rx=-90))
    for k in range(12):
        a = k * math.pi / 6
        big = k % 3 == 0
        board(g, (.009 if big else .005, .003, .03 if big else .018), at(x, f + .007, 1.65) @ Matrix.Rotation(a, 4, "Y") @ at(0, 0, .143), "#2a1c12", mat="plain", bevel=0)
    B.solid(x - .28, x + .28, -B.D, y + .2)
    B.CLOCK.update(at=(x, f + .01, 1.65), swing=(x, y + .02, 1.33))


def guitar():
    M = at(3.5, -B.D + .26, .03, rx=-9, rz=180) @ at(0, 0, .24, ry=4)
    n, half = 64, []
    for k in range(n):
        a = 2 * math.pi * k / n
        z = -math.cos(a)
        w = .155 + .035 * -z - .055 * math.exp(-((z - .18) / .28) ** 2)
        half.append((math.copysign(abs(math.sin(a)) ** .75, math.sin(a)) * w, z * .24))
    bm = bmesh.new()
    fr, bk = [bm.verts.new((x, -.045, z)) for x, z in half], [bm.verts.new((x, .045, z)) for x, z in half]
    bm.faces.new(fr)
    bm.faces.new(bk[::-1])
    for k in range(n):
        bm.faces.new((fr[k], bk[k], bk[(k + 1) % n], fr[(k + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    add("gitar", "wood", vary("#c9853e", .02), bm, M, grain=2, smooth=False)
    add("gitar", "plain", "#1a100a", lathe([(0, 0), (.042, 0)], 28), M @ at(0, -.0465, .05, rx=90))
    add("gitar", "wood", "#4d2e1b", tube([(.047 * math.cos(a), -.047, .05 + .047 * math.sin(a)) for a in [k * math.pi / 14 for k in range(29)]], .003, 6, False), M, uv=False)
    board("gitar", (.05, .025, .55), M @ at(0, -.05, .42), "#3a2417", bevel=.005)
    board("gitar", (.07, .02, .14), M @ at(0, -.045, .75), "#5a361f", bevel=.008)
    board("gitar", (.12, .012, .022), M @ at(0, -.05, -.1), "#3a2417", bevel=.003)
    for i in range(6):
        add("gitar", "metal", "#c9c2b4", tube([(-.0175 + i * .007, -.06, -.1), (-.0175 + i * .007, -.066, .7)], .0009, 4, False), M, uv=False)


def cat():
    """Halıda kıvrılmış uyuyan kedi; nefesini uygulama verir."""
    g, X, Y = "kedi", 1.12, 2.72
    M = at(X, Y, .018, rz=-14)
    base, dark, pale = "#a8683a", "#6b3d20", "#d8bd96"

    def fur(p, nrm, along, tint, l):
        d = (nrm * .42 + along * .9 + Vector((rnd.gauss(0, .12), rnd.gauss(0, .12), rnd.gauss(0, .08)))).normalized()
        q = p + d * l
        q.z = max(q.z, .002)
        add(g, "fur", vary(tint, .14), tube([p - nrm * .004, q], [.0046, .0007], 3, False), M, uv=False)

    # Gövde: C biçiminde kalın hortum, boyunda incelir
    spine = []
    for i in range(25):
        t = i / 24
        a = math.radians(-20 + 255 * t)
        r = .070 + .052 * math.sin(math.pi * min(1, t * 1.05 + .02)) ** .8
        R = .135 - .012 * t
        spine.append((Vector((R * math.cos(a), R * .92 * math.sin(a), r * .86)), r))
    # İki ucu yuvarlak kapanır
    for end, step in ((0, 1), (-1, -1)):
        (p0, r0), (p1, _) = spine[end], spine[end + step]
        out = (p0 - p1).normalized()
        cap = [(p0 + out * r0 * math.sin(q) * .9, max(.003, r0 * math.cos(q))) for q in (.35, .7, 1.0, 1.25, 1.45, 1.55)]
        spine = cap[::-1] + spine if end == 0 else spine + cap
    bm = tube([p for p, _ in spine], [r for _, r in spine], 20)
    for v in bm.verts:
        v.co.z = max(v.co.z * .92, .001)
    add(g, "fur", base, bm, M, uv=False)
    # Baş, ön patilerin üstünde
    head = Vector((-.01, -.085, .072))
    face = Vector((.55, -.8, -.12)).normalized()
    side = face.cross(Vector((0, 0, 1))).normalized()
    top = side.cross(face)

    def ball(c, r, tint, sq=(1, 1, 1)):
        b = lathe([(r * math.sin(k * math.pi / 10), -r * math.cos(k * math.pi / 10)) for k in range(11)], 16)
        fr = Matrix((side * sq[0], face * sq[1], top * sq[2])).transposed().to_4x4()
        fr.translation = c
        add(g, "fur", tint, b, M @ fr, uv=False)

    ball(head, .070, base, (1.08, 1, .9))
    ball(head + face * .056 - top * .017, .031, pale, (1.15, .8, .8))
    add(g, "plain", "#a0584a", lathe([(0, 0), (.006, .003), (0, .006)], 8), M @ Matrix.Translation(head + face * .083 - top * .006), uv=False)
    for s in (-1, 1):
        c = head + side * s * .042 + top * .046 - face * .004
        tip = c + top * .050 + side * s * .014
        add(g, "fur", dark, tube([c, c.lerp(tip, .6), tip], [.026, .016, .001], 6), M, uv=False)
        add(g, "plain", "#c48a74", tube([c + face * .007, (c + face * .007).lerp(tip, .75)], [.012, .001], 5), M, uv=False)
        # Kapalı göz çizgisi
        eye = head + side * s * .030 + face * .062 + top * .013
        add(g, "plain", "#2a160c", tube([eye - side * .013 + top * .003, eye - top * .003 + face * .003, eye + side * .013 + top * .003], .0021, 5), M, uv=False)
        for k in range(3):
            w = head + face * .076 - top * .015 + side * s * .016
            add(g, "plain", "#f4ead6", tube([w, w + side * s * .05 + top * (.012 - k * .011) + face * .012], [.0007, .0003], 3, False), M, uv=False)
    tail = [Vector((.205 * math.cos(a), .19 * math.sin(a), .032)) for a in [math.radians(-28 - 10 * k) for k in range(17)]]
    add(g, "fur", dark, tube(tail, [.024 - .0006 * k for k in range(17)], 10), M, uv=False)
    for _ in range(6000):
        k = rnd.randrange(len(spine) - 1)
        (p0, r0), (p1, r1) = spine[k], spine[k + 1]
        f = rnd.random()
        c, r, along = p0.lerp(p1, f), r0 + (r1 - r0) * f, (p1 - p0).normalized()
        a = rnd.uniform(-.6, math.pi + .6)
        o = Vector((0, 0, 1)).cross(along).normalized()
        nrm = (o * math.cos(a) + Vector((0, 0, 1)) * math.sin(a) + along * (r0 - r1) / max(.004, (p1 - p0).length) * .8).normalized()
        p = c + nrm * r
        p.z = max(p.z * .92, .004)
        band = math.sin((k + f) * 2.1 + math.sin(a * 2) * .5)
        fur(p, nrm, -along, dark if band > .62 else pale if a > math.pi + .1 else base, rnd.uniform(.015, .026))
    for _ in range(1000):
        n = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized()
        if n.dot(face) > .86 or n.z < -.6:
            continue
        fur(head + side * n.dot(side) * .075 + face * n.dot(face) * .069 + top * n.dot(top) * .062, n, -face, base if abs(n.dot(side)) > .2 else dark, rnd.uniform(.008, .013))
    for _ in range(700):
        k = rnd.randrange(16)
        along = (tail[k + 1] - tail[k]).normalized()
        n = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), abs(rnd.gauss(0, 1)))).normalized()
        fur(tail[k].lerp(tail[k + 1], rnd.random()) + n * .022, n, along, dark if k % 4 < 2 else base, rnd.uniform(.014, .024))
    B.spot("cat", X, Y, .1, .46, .46, .2)


def porch_lamp():
    """Kapının yanında duvar lambası: girişte yüz hizasından vurur."""
    x, y, z = .76, -B.D + .1, 1.72
    add("giris", "brass", "#a57c3c", lathe([(0, 0), (.036, 0), (.036, .008), (.012, .016), (0, .016)], 20), at(x, y, z - .06, rx=-90))
    add("giris", "brass", "#a57c3c", tube([(x, y, z - .06), (x, y + .07, z - .08), (x, y + .12, z - .05), (x, y + .12, z)], .006, 8), uv=False)
    add("giris", "shade", "#f2c98d", lathe([(.066, 0), (.042, .13), (.039, .13), (.063, 0), (.066, 0)], 28), at(x, y + .12, z - .01))
    B.lamps.append(("wall", (x, y + .2, z + .03), 5))


PARTS = (floor, stairs, round_window, library, reading, study, clock, guitar, cat, porch_lamp)
