"""Dağ evini kurar, ışığını pişirir, uygulamanın okuduğu dosyaları yazar.
Çalıştır: blender --background --factory-startup --python art/cabin/build.py -- [bak <klasör>|pisir [taslak]]
bak: yalnız deneme görüntüsü. pisir: ışık haritaları + cabin.bin + cabin.json; taslak bir dakikada biter.
Eksenler: x sağa, y şömineye, z yukarı; ölçüler metre."""
import json
import math
import sys
import time
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
import kit  # noqa: E402
from kit import add, at, board, cube, cushion, lathe, lin, pillow, plain_plane, rnd, rock, tube, uv_layer, vary  # noqa: E402

OUT = HERE.parents[1] / "src/main/room/assets"
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["bak"]

W, D, EAVE, RIDGE = 4.2, 3.6, 2.7, 4.7
SLOPE = (RIDGE - EAVE) / W
LOG, FLOOR, BEAM, OAK, DARK = "#cba57c", "#a98260", "#856045", "#b58a60", "#634632"

solids, slots, flames, lamps = [], [], [], []


def solid(x0, x1, y0, y1):
    solids.append([round(v, 3) for v in (x0, x1, y0, y1)])


# ---------------------------------------------------------------- kabuk
def shell():
    # Zemin tahtaları
    y = -D
    while y < D:
        x = -W - rnd.uniform(0, 1.6)
        while x < W:
            ln = rnd.uniform(1.6, 2.8)
            a, b = max(x, -W), min(x + ln, W)
            if b - a > .05:
                board("oda", (b - a - .003, .177, .03), at((a + b) / 2, y + .09, -.015), FLOOR, bevel=.003, seg=1, by=.22)
            x += ln
        y += .18

    # Tomruk duvarlar: her sıra, açıklıklarda bölünür
    def log(p, q, r):
        n = max(2, int((Vector(q) - Vector(p)).length / .7))
        pts = [Vector(p).lerp(Vector(q), i / n) for i in range(n + 1)]
        add("oda", "wood", vary(LOG, .16), tube(pts, [r * rnd.uniform(.965, 1.03) for _ in pts], 14), uv=False)

    z = .09
    while z < RIDGE:
        half = W if z < EAVE else (RIDGE - z) / SLOPE + .1
        for s in (-1, 1):
            spans = [(-half, half)]
            if s < 0 and z < 2.16:
                spans = [(-half, -.56), (.56, half)]
            for a, b in spans:
                if b - a > .1:
                    log((a, s * (D + .045), z), (b, s * (D + .045), z), .127)
        if z < EAVE + .05:
            log((-W - .045, -D, z), (-W - .045, D, z), .127)
            for a, b in ([(-D, -1.44), (.94, D)] if .72 < z < 2.42 else [(-D, D)]):
                log((W + .045, a, z), (W + .045, b, z), .127)
        z += .232
    # Derz dolgusu: tomrukların ardında ışık sızdırmayan duvar
    for s in (-1, 1):
        for a, b, z0, z1 in ([(-W - .2, W + .2, 0, 4.8)] if s > 0 else [(-W - .2, -.56, 0, 4.8), (.56, W + .2, 0, 4.8), (-.56, .56, 2.16, 4.8)]):
            board("oda", (b - a, .05, z1 - z0), at((a + b) / 2, s * (D + .06), (z0 + z1) / 2), "#5b4a3a", mat="plain", bevel=0)
    board("oda", (.05, 2 * D + .3, 2.9), at(-W - .06, 0, 1.45), "#5b4a3a", mat="plain", bevel=0)
    for y0, y1, z0, z1 in ((-D, -1.44, 0, 2.9), (.94, D, 0, 2.9), (-1.44, .94, 0, .72), (-1.44, .94, 2.42, 2.9)):
        board("oda", (.05, y1 - y0, z1 - z0), at(W + .06, (y0 + y1) / 2, (z0 + z1) / 2), "#5b4a3a", mat="plain", bevel=0)
    # Köşe direkleri ve süpürgelik
    for sx in (-1, 1):
        for sy in (-1, 1):
            board("oda", (.2, .2, 2.75), at(sx * (W - .06), sy * (D - .06), 1.37), BEAM, bevel=.02)

    # Çatı tahtaları
    ang = math.degrees(math.atan(SLOPE))
    ln = math.hypot(W, RIDGE - EAVE) + .15
    rows = int(ln / .2) + 1
    for s in (-1, 1):
        for i in range(rows):
            d = (i + .5) * .2
            cx, cz = W - d * math.cos(math.radians(ang)) + .1, EAVE + d * math.sin(math.radians(ang)) - .03
            for y0, y1 in ((-D - .1, rnd.uniform(-.9, .9)),):
                for a, b in ((y0, y1), (y1, D + .1)):
                    board("oda", (.197, b - a - .003, .03), at(s * cx, (a + b) / 2, cz + .05, ry=s * ang), "#c5a07a", bevel=.004, seg=1, by=.18)
    board("oda", (.5, 2 * D + .4, .05), at(0, 0, RIDGE + .06), "#3a2a1c", mat="plain", bevel=0)
    # Mahya, aşıklar, makaslar
    board("oda", (.2, 2 * D, .24), at(0, 0, RIDGE - .17), BEAM, bevel=.015)
    for s in (-1, 1):
        board("oda", (.15, 2 * D, .18), at(s * 2.1, 0, EAVE + 2.1 * SLOPE - .11, ry=s * ang), BEAM, bevel=.012)
        board("oda", (.18, 2 * D, .2), at(s * (W - .05), 0, EAVE - .02), BEAM, bevel=.015)
    for y in (-1.75, 1.05):
        board("oda", (2 * W, .2, .24), at(0, y, EAVE + .02), BEAM, bevel=.018)
        board("oda", (.17, .17, RIDGE - EAVE - .25), at(0, y, (EAVE + RIDGE) / 2 - .02), BEAM, bevel=.014)
        for s in (-1, 1):
            a, b = Vector((s * .1, y, EAVE + .25)), Vector((s * 1.45, y, EAVE + (W - 1.45) * SLOPE - .1))
            mid, d = (a + b) / 2, b - a
            board("oda", (d.length, .13, .14), at(mid.x, mid.y, mid.z, ry=-math.degrees(math.atan2(d.z, d.x))), BEAM, bevel=.012)
            for k in (-1, 1):
                add("oda", "metal", "#2b2927", lathe([(0, 0), (.018, 0), (.014, .012), (0, .014)], 8), at(s * .35, y - .1, EAVE + .02 + k * .05, rx=90))


def door():
    for s in (-1, 1):
        board("oda", (.12, .2, 2.2), at(s * .55, -D + .02, 1.1), BEAM, bevel=.012)
    board("oda", (1.36, .22, .16), at(0, -D + .02, 2.2), BEAM, bevel=.014)
    for i in range(6):
        board("oda", (.163, .05, 2.08), at(-.41 + i * .164, -D - .02, 1.05), "#7c4a28", bevel=.007, by=.1)
    for z in (.4, 1.75):
        board("oda", (.96, .03, .13), at(0, -D + .015, z), "#6a3f22", bevel=.006)
        board("oda", (.62, .012, .045), at(-.17, -D + .035, z), "#242220", mat="metal", bevel=.003)
    board("oda", (1.27, .03, .12), at(0, -D + .012, 1.075, ry=55.5), "#6a3f22", bevel=.006)
    add("oda", "metal", "#242220", tube([(.38, -D + .02, 1.0), (.38, -D + .075, 1.02), (.38, -D + .075, 1.17), (.38, -D + .02, 1.19)], .011, 8), uv=False)
    # Paspas
    board("oda", (.95, .55, .022), at(0, -D + .48, .011), "#6e5b43", mat="fabric", bevel=.008)


def window():
    y0, y1, z0, z1 = -1.44, .94, .72, 2.42
    g = "pencere"
    for y in (y0 + .05, y1 - .05):
        board(g, (.24, .11, z1 - z0), at(W + .03, y, (z0 + z1) / 2), BEAM, bevel=.01)
    for z in (z0 + .045, z1 - .045):
        board(g, (.26, y1 - y0 + .1, .1), at(W + .03, (y0 + y1) / 2, z), BEAM, bevel=.01)
    for i in (1, 2):
        board(g, (.07, .06, z1 - z0 - .15), at(W + .06, y0 + (y1 - y0) * i / 3, (z0 + z1) / 2), BEAM, bevel=.008)
    board(g, (.06, y1 - y0 - .15, .05), at(W + .06, (y0 + y1) / 2, z0 + (z1 - z0) * .62), BEAM, bevel=.008)
    # Dışarıda pervaza birikmiş kar
    for i in range(3):
        cushion(g, (.16, .72, .12), at(W + .19, y0 + .42 + i * .78, z0 + .11), "#b9cfe6", mat="snow", wrinkle=.02, n=5)
    # Kadife perdeler, yanda toplanmış
    for y, s in ((y0 - .1, 1), (y1 + .1, -1)):
        bm = bmesh.new()
        nu, nv = 40, 22
        vs = []
        for j in range(nv + 1):
            v = j / nv
            tie = math.exp(-((v - .56) / .17) ** 2)
            wide = .40 * (1 - .52 * tie) * (1 + .1 * v)
            for i in range(nu + 1):
                u = i / nu
                fold = math.sin(u * math.pi * 11 + .6 * math.sin(v * 5)) * (.034 + .014 * v) * (1 - .45 * tie)
                vs.append(bm.verts.new((W - .19 + fold, y + s * ((u - .5) * wide + .05 + .02 * (1 - tie)), 2.5 - v * 1.98)))
        for j in range(nv):
            for i in range(nu):
                a = j * (nu + 1) + i
                bm.faces.new((vs[a], vs[a + 1], vs[a + nu + 2], vs[a + nu + 1]))
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.007)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        add(g, "fabric", "#7a3020", bm, grain=2)
        add(g, "brass", "#c99a4a", tube([(W - .19 + .075 * math.cos(a), y + s * .055 + .135 * math.sin(a), 1.39) for a in [k * math.pi / 8 for k in range(17)]], .011, 6, False), uv=False)
    add(g, "metal", "#2b2826", tube([(W - .19, y0 - .42, 2.53), (W - .19, y1 + .42, 2.53)], .016, 10), uv=False)
    for y in (y0 - .44, y1 + .44):
        add(g, "metal", "#2b2826", lathe([(0, -.035), (.026, -.022), (.034, 0), (.026, .022), (0, .035)], 12), at(W - .19, y, 2.53, rx=90))
    # Pencere önü sediri
    board("sedir", (.52, 2.5, .05), at(W - .27, -.25, .455), OAK, bevel=.01)
    board("sedir", (.03, 2.44, .36), at(W - .5, -.25, .25), OAK, bevel=.006)
    board("sedir", (.46, 2.4, .08), at(W - .25, -.25, .04), DARK, bevel=.004)
    for i in range(3):
        board("sedir", (.012, .68, .24), at(W - .52, -1.05 + i * .8, .26), "#a87042", bevel=.006)
        add("sedir", "brass", "#b98a44", lathe([(0, 0), (.013, 0), (.016, .012), (0, .02)], 10), at(W - .526, -1.05 + i * .8, .3, ry=-90))
    cushion("sedir", (.5, 2.44, .11), at(W - .27, -.25, .535), "#b9a283", round_=9, puff=.12, n=11)
    pillow("sedir", .48, .48, .17, at(W - .2, .72, .80, rx=68, rz=-22), "#8c3a26")
    pillow("sedir", .42, .42, .15, at(W - .22, -1.2, .77, rx=-66, rz=20), "#d8c7a6")
    pillow("sedir", .5, .32, .13, at(W - .3, -.92, .72, rx=-60, rz=12), "#4d5a3c")
    solid(W - .56, W + .2, -1.52, 1.02)


def fireplace():
    g = "somine"
    ow, oh, base = 1.14, .82, .26  # ağız
    face = D - .72
    # Ocak eşiği
    x = -1.25
    while x < 1.2:
        w = min(rnd.uniform(.3, .46), 1.25 - x)
        rock(g, (w - .012, .62, base), at(x + w / 2, face - .2, base / 2), "#8f867b", rough=.05, n=4)
        x += w
    board(g, (2.62, .72, .05), at(0, face - .19, base + .02), "#77716a", mat="stone", bevel=.018, seg=3)
    # Gövdenin harcı ve ağız kutusu
    for s in (-1, 1):
        board(g, (1.1 - ow / 2, .7, 1.6), at(s * (ow / 2 + 1.1) / 2, D - .33, .8), "#4a423b", mat="plain", bevel=0)
    board(g, (2.2, .7, 1.6 - base - oh - .05), at(0, D - .33, (1.6 + base + oh + .05) / 2), "#4a423b", mat="plain", bevel=0)
    board(g, (ow, .03, oh + .1), at(0, D - .17, base + oh / 2), "#1a1512", mat="soot", bevel=0)
    for s in (-1, 1):
        board(g, (.03, .66, oh + .1), at(s * ow / 2, D - .38, base + oh / 2), "#1f1814", mat="soot", bevel=0)
    board(g, (1.5, .5, 3.4), at(0, D - .2, 3.2), "#4a423b", mat="plain", bevel=0)
    # Taşlar
    tones = ["#8d857b", "#a1968a", "#756e67", "#9a8671", "#837a70", "#b0a596"]

    def course(z, h, half, yf, depth, holes=None, side=True):
        spans = [(-half, half)] if not holes else [(-half, -holes), (holes, half)]
        for a, b in spans:
            x = a
            while x < b - .02:
                w = rnd.uniform(.17, .40)
                if b - (x + w) < .13:
                    w = b - x
                rock(g, (w - .012, .2, h - .012), at(x + w / 2, yf + .055 + rnd.uniform(-.018, .014), z + h / 2, ry=rnd.uniform(-1.5, 1.5)), rnd.choice(tones))
                x += w
        if side:
            for s in (-1, 1):
                y = yf + .12
                while y < D - .05:
                    w = min(rnd.uniform(.2, .34), D - y + .04)
                    rock(g, (.2, w - .012, h - .012), at(s * (half - .03), y + w / 2, z + h / 2), rnd.choice(tones))
                    y += w

    z = base
    while z < base + oh - .05:
        h = min(rnd.uniform(.12, .19), base + oh - z)
        if base + oh - z - h < .08:
            h = base + oh - z
        course(z, h, 1.1, face, .7, ow / 2)
        z += h
    # Ağzın üstünde kemer taşları
    n = 9
    for i in range(n):
        t = (i + .5) / n * 2 - 1
        rock(g, (ow / n + .035, .24, .25 - .03 * abs(t)), at(t * (ow / 2 + .1), face + .03, base + oh + .12 - .02 * t * t, ry=t * 17), rnd.choice(tones), rough=.07)
    for s in (-1, 1):
        rock(g, (.36, .2, .235), at(s * .92, face + .05, base + oh + .115), rnd.choice(tones))
        rock(g, (.2, .5, .235), at(s * 1.07, face + .4, base + oh + .115), rnd.choice(tones))
    course(base + oh + .235, .13, 1.1, face, .7)
    mantel = base + oh + .37  # 1.45
    board(g, (2.6, .5, .15), at(0, face + .13, mantel + .075), "#7a4a29", bevel=.022, seg=3)
    for s in (-1, 1):
        board(g, (.14, .3, .2), at(s * .92, face + .02, mantel - .1), "#6b4125", bevel=.02)
    top = mantel + .15
    z = top
    while z < RIDGE - .15:
        h = rnd.uniform(.14, .22)
        half = .82 if z < EAVE else .82 - (z - EAVE) * .03
        course(z, h, half, D - .5, .5)
        z += h
    solid(-1.32, 1.32, face - .5, D)

    # Baş köşe çerçevesi: ortası ilk platinin kapağı
    fy, fz, fw, fh = D - .575, top + .56, .56, .84
    for s in (-1, 1):
        board(g, (.055, .06, fh + .11), at(s * (fw / 2 + .027), fy, fz), "#8a5a30", bevel=.012, seg=3)
        board(g, (fw + .11, .06, .055), at(0, fy, fz + s * (fh / 2 + .027)), "#8a5a30", bevel=.012, seg=3)
        add(g, "brass", "#d0a254", tube([(s * fw / 2, fy - .031, fz - fh / 2), (s * fw / 2, fy - .031, fz + fh / 2)], .005, 6), uv=False)
        add(g, "brass", "#d0a254", tube([(-fw / 2, fy - .031, fz + s * fh / 2), (fw / 2, fy - .031, fz + s * fh / 2)], .005, 6), uv=False)
    slots.append(dict(kind="hero", w=fw, h=fh, m=at(0, fy + .012, fz), d=.02, rank=-1))

    # Baş köşenin iki yanında duvar lambası: ışık resme yandan gelir
    for s in (-1, 1):
        x, y = s * .56, D - .56
        add(g, "brass", "#a57c3c", lathe([(0, 0), (.036, 0), (.036, .008), (.012, .016), (0, .016)], 20), at(x, y, fz - .06, rx=90))
        add(g, "brass", "#a57c3c", tube([(x, y, fz - .06), (x, y - .06, fz - .08), (x, y - .10, fz - .05), (x, y - .10, fz + .0)], .006, 8), uv=False)
        add(g, "shade", "#f2c98d", lathe([(.058, 0), (.038, .11), (.035, .11), (.055, 0), (.058, 0)], 28), at(x, y - .10, fz - .01))
        for r, z in ((.058, -.01), (.038, .10)):
            add(g, "brass", "#a57c3c", tube([(x + r * math.cos(a), y - .10 + r * math.sin(a), fz + z) for a in [k * math.pi / 12 for k in range(25)]], .003, 6, False), uv=False)
        lamps.append(("wall", (s * .50, y - .19, fz + .02), 3.4))

    # Raf üstü: mumlar, fener, çam dalı
    def candle(x, y, z, h, r=.028, grp=g):
        add(grp, "wax", "#f0dfbf", lathe([(0, 0), (r, 0), (r, h - .006), (r * .86, h), (r * .6, h - .008), (0, h - .01)], 16), at(x, y, z))
        flames.append([round(v, 3) for v in (x, y, z + h + .005)])

    my = face + .05
    for x, h in ((-1.08, .19), (-.98, .12), (-.86, .15), (.92, .13), (1.08, .2)):
        add(g, "brass", "#a57c3c", lathe([(0, 0), (.05, 0), (.052, .008), (.034, .012), (0, .012)], 18), at(x, my, top))
        candle(x, my, top + .012, h)
    for i in range(150):
        x = rnd.uniform(-.72, .72)
        a = rnd.uniform(0, 360)
        l = rnd.uniform(.05, .12)
        p = Vector((x, my + rnd.gauss(0, .018), top + .035 + rnd.gauss(0, .012)))
        d = Vector((rnd.choice((-1, 1)) * rnd.uniform(.4, 1), math.sin(math.radians(a)) * .75, math.cos(math.radians(a)) * .6)).normalized()
        q = p + d * l
        q.z = max(q.z, top + .006)
        add(g, "leaf", vary("#3b5a34", .35), tube([p, (p + q) / 2 + Vector((0, 0, .006)), q], [.0045, .0065, .001], 4, False), uv=False)
    for i in range(9):
        x = -.66 + i * .165
        add(g, "plain", "#9c2a1c", lathe([(0, -.013), (.011, -.007), (.013, 0), (.009, .009), (0, .013)], 8), at(x + rnd.uniform(-.03, .03), my - .035, top + .05))
        add(g, "glow", "#ffc978", lathe([(0, -.009), (.007, -.004), (.007, .004), (0, .009)], 8), at(x + .08, my - .04 + rnd.uniform(0, .05), top + .06 + rnd.uniform(-.01, .02)))

    # Ateş: ızgara, odunlar, kor
    for s in (-1, 1):
        add(g, "metal", "#1c1a19", tube([(s * .3, face + .16, base + .05), (s * .3, face + .16, base + .3), (s * .3, face + .13, base + .33)], .012, 8), uv=False)
        add(g, "metal", "#1c1a19", tube([(s * .3, face + .16, base + .11), (s * .3, D - .14, base + .11)], .012, 8), uv=False)
    for (x0, y0, z0), (x1, y1, z1), r in (((-.42, .30, .17), (.40, .33, .18), .062), ((-.38, .46, .18), (.44, .43, .17), .07), ((-.30, .34, .27), (.30, .47, .33), .055), ((.34, .30, .26), (-.18, .46, .35), .046)):
        a, b = Vector((x0, face + y0, base + z0)), Vector((x1, face + y1, base + z1))
        pts = [a.lerp(b, i / 5) for i in range(6)]
        add(g, "charred", vary("#3a2417", .2), tube(pts, [r * rnd.uniform(.88, 1.08) for _ in pts], 10), uv=False)
    for i in range(46):
        r = rnd.uniform(.016, .04)
        rock(g, (r * 2, r * 1.7, r * 1.3), at(rnd.gauss(0, .2), face + .38 + rnd.gauss(0, .07), base + .06 + rnd.uniform(0, .03), rz=rnd.uniform(0, 90)), "#ff7a2a" if rnd.random() < .6 else "#2a1a12", mat="ember" if rnd.random() < .62 else "charred", n=1)

    # Şömine takımı
    for i, x in enumerate((1.33, 1.4, 1.47)):
        add(g, "metal", "#26231f", tube([(x, face - .02, .32), (x, face - .02, .95)], .007, 8), uv=False)
        add(g, "brass", "#b58a45", lathe([(0, 0), (.013, .008), (.016, .03), (.008, .05), (0, .055)], 10), at(x, face - .02, .95))
    add(g, "metal", "#26231f", tube([(1.28, face, .72), (1.52, face, .72)], .007, 8), uv=False)
    for x in (1.29, 1.51):
        add(g, "metal", "#26231f", tube([(x, face, 0), (x, face, .74)], .009, 8), uv=False)


# ---------------------------------------------------------------- kupa rafları
BW, BH, BD = .25, .375, .045


def shelf_unit(m, bays, bay_w, rank0):
    """Yerel eksen: x raf boyunca, -y odaya bakar, sırt y=0'da."""
    g, dep, z0, pitch, tiers = "raflar", .34, .68, .52, 3
    total = bays * bay_w
    top = z0 + tiers * pitch
    board(g, (total + .1, .03, top), m @ at(0, -.015, top / 2), "#5d3820", bevel=.003)
    for i in range(bays + 1):
        x = -total / 2 + i * bay_w
        board(g, (.05, dep, top), m @ at(x, -dep / 2, top / 2), OAK, bevel=.008)
    board(g, (total + .16, dep + .07, .055), m @ at(0, -dep / 2 - .01, top + .027), "#8a562f", bevel=.014, seg=3)
    board(g, (total + .05, dep + .045, .045), m @ at(0, -dep / 2 - .012, z0 - .022), "#8a562f", bevel=.01)
    board(g, (total, dep - .06, .08), m @ at(0, -dep / 2 + .02, .04), DARK, bevel=.004)
    for b in range(bays):
        cx = -total / 2 + (b + .5) * bay_w
        # Alt dolap: çerçeveli iki kapak
        dw = (bay_w - .06) / 2
        for s in (-1, 1):
            dx = cx + s * dw / 2
            board(g, (dw - .006, .02, z0 - .14), m @ at(dx, -dep + .008, .08 + (z0 - .13) / 2), "#85532e", bevel=.004)
            for k in (-1, 1):
                board(g, (.055, .016, z0 - .15), m @ at(dx + k * (dw / 2 - .033), -dep - .004, .08 + (z0 - .13) / 2), OAK, bevel=.005)
                board(g, (dw - .12, .016, .055), m @ at(dx, -dep - .004, .08 + (z0 - .13) / 2 + k * (z0 / 2 - .105)), OAK, bevel=.005)
            add(g, "brass", "#c0924a", lathe([(0, 0), (.007, 0), (.007, .012), (.014, .018), (.012, .026), (0, .029)], 12), m @ at(cx + s * .035, -dep - .012, .42, rx=90))
        for t in range(tiers):
            z = z0 + t * pitch
            if t:
                board(g, (bay_w - .05, dep - .03, .032), m @ at(cx, -dep / 2 - .005, z - .016), OAK, bevel=.006)
            # Işık yandan: dikmelerin iç yüzünde sıcak şeritler
            for s in (-1, 1):
                x = cx + s * (bay_w / 2 - .029)
                board(g, (.006, .012, pitch - .09), m @ at(x, -dep + .055, z + pitch / 2 - .02), "#ffb866", mat="glow", bevel=.002, seg=1)
                lamps.append(("strip", m @ at(x - s * .008, -dep + .055, z + pitch / 2 - .02, ry=-s * 90), pitch - .09))
            per = 4
            gap = (bay_w - .05 - per * BW) / (per + 1)
            for i in range(per):
                x = cx - (bay_w - .05) / 2 + gap * (i + 1) + BW * (i + .5)
                eye = abs(t - 1) * 1.3 + (0 if t else .4)
                slots.append(dict(kind="box", w=BW, h=BH, d=BD, m=m @ at(x, -.135, z + BH / 2 + .003, rx=-5), rank=rank0(b) + eye + i * .01))


def shelves():
    # Sol duvar boyunca, şömineye doğru iyi yerler
    m = at(-W + .1, -.15, 0, rz=90)
    shelf_unit(m, 4, 1.32, lambda b: abs(b - 2.2) * .9)
    solid(-W, -W + .5, -2.88, 2.58)
    m = at(-2.18, -D + .1, 0, rz=180)
    shelf_unit(m, 2, 1.32, lambda b: 6 + b)
    solid(-3.6, -.78, -D, -D + .5)


# ---------------------------------------------------------------- mobilya
def sofa():
    g, c = "koltuk", "#5b6846"
    M = at(-.1, -.55, 0)  # +y'ye (ateşe) bakar
    w, d = 2.35, .98
    for x in (-1.02, 1.02):
        for y in (-.38, .38):
            add(g, "wood", vary("#5a361f"), lathe([(0, 0), (.02, 0), (.034, .13), (0, .13)], 12), M @ at(x, y, 0))
    cushion(g, (w - .06, d - .06, .2), M @ at(0, 0, .23), c, round_=12, puff=.02, n=9)
    for s in (-1, 1):
        cushion(g, (.26, d, .5), M @ at(s * (w / 2 - .13), 0, .38), c, round_=5, puff=.16, n=9)
    cushion(g, (w - .1, .26, .66), M @ at(0, -d / 2 + .13, .47, rx=6), c, round_=6, puff=.06, n=10)
    for i in range(3):
        x = (i - 1) * .605
        cushion(g, (.60, .70, .19), M @ at(x, .12, .405), "#66744f", round_=7, puff=.22, wrinkle=.008, n=9)
        cushion(g, (.59, .22, .47), M @ at(x, -.24, .69, rx=13), "#66744f", round_=5, puff=.34, wrinkle=.010, n=9)
    pillow(g, .47, .47, .19, M @ at(-.76, -.05, .72, rx=72, rz=-16), "#a34a2c")
    pillow(g, .42, .42, .17, M @ at(-.50, .06, .68, rx=68, rz=9), "#dccbab")
    pillow(g, .47, .47, .19, M @ at(.78, -.06, .72, rx=72, rz=17), "#c08a42")
    # Kolun üstünden sarkan battaniye
    bm = bmesh.new()
    nu, nv, L = 22, 46, 1.36
    vs = []
    prof = [(.60, .505), (.80, .53), (.92, .66), (1.05, .69), (1.17, .65), (1.215, .5), (1.22, .3), (1.225, .12)]
    seg = [0]
    for a, b in zip(prof, prof[1:]):
        seg.append(seg[-1] + math.dist(a, b))
    for j in range(nv + 1):
        t = seg[-1] * j / nv
        k = max(i for i in range(len(prof) - 1) if seg[i] <= t + 1e-9)
        f = (t - seg[k]) / (seg[k + 1] - seg[k])
        x, z = (prof[k][q] + (prof[k + 1][q] - prof[k][q]) * f for q in (0, 1))
        hang = max(0, (t - .62) / (seg[-1] - .62))
        for i in range(nu + 1):
            u = i / nu - .5
            fold = math.sin(u * 19 + 1.2) * .016 * (.35 + hang) + .006 * math.sin(u * 37 + t * 6)
            vs.append(bm.verts.new((x + (fold if hang else 0) + .008, .05 + u * .62 * (1 - .10 * hang) + .015 * math.sin(t * 5), z + (0 if hang else abs(fold)) + .012)))
    for j in range(nv):
        for i in range(nu):
            a = j * (nu + 1) + i
            bm.faces.new((vs[a], vs[a + 1], vs[a + nu + 2], vs[a + nu + 1]))
    ends = [v.co.copy() for v in vs[-(nu + 1):]]
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.009)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    # Ekose: renk karelere göre
    col = bm.loops.layers.float_color.new("Color")
    A, B, C = lin("#8e2f20"), lin("#2f2724"), lin("#dcc49a")
    for fc in bm.faces:
        cy, cz = fc.calc_center_median().y, fc.calc_center_median().z + fc.calc_center_median().x
        a, b = int(math.floor((cy + 2) / .082)) % 4, int(math.floor((cz + 2) / .082)) % 4
        base = [A[k] * (.45 if a in (1,) else 1) * (.45 if b in (1,) else 1) for k in range(3)]
        if a == 3 or b == 3:
            base = [base[k] * .45 + C[k] * .55 for k in range(3)]
        for lp in fc.loops:
            lp[col] = (*base, 1)
    add(g, "fabric", None, bm, M, grain=2)
    for p in ends:
        for k in (-1, 1):
            q = p + Vector((.003, k * .007, 0))
            add(g, "plain", "#c9b188", tube([q, q + Vector((.004, k * .003, -.03)), q + Vector((0, k * .004, -.06))], .0028, 4, False), M, uv=False)
    solid(-1.3, 1.1, -1.05, -.03)


def rug():
    bm = plain_plane(3.2, 2.2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=24, use_grid_fill=True)
    for v in bm.verts:
        v.co.z = .014 + .0035 * math.sin(v.co.x * 5) * math.sin(v.co.y * 4)
    add("hali", "rug", (1, 1, 1, 1), bm, at(-.1, .78, 0), uv=False)
    board("hali", (3.2, 2.2, .010), at(-.1, .78, .006), "#5c1f17", mat="fabric", bevel=.003)
    for s in (-1, 1):
        for i in range(74):
            y = .78 - 1.085 + i * 2.17 / 73
            x = -.1 + s * 1.6
            add("hali", "plain", vary("#d5c3a0", .15), tube([(x, y, .010), (x + s * .035, y + rnd.uniform(-.006, .006), .007), (x + s * .075, y + rnd.uniform(-.012, .012), .004)], .0035, 4, False), uv=False)


def coffee_table():
    g = "sehpa"
    M = at(-.1, .85, 0)
    # Kalın kütük dilimi: kenarı doğal
    bm = bmesh.new()
    n, h = 48, .075
    ring = []
    for k in range(n):
        a = 2 * math.pi * k / n
        r = 1 + .045 * math.sin(3 * a + .6) + .03 * math.sin(7 * a) + .014 * math.sin(13 * a + 2)
        ex = 3.2
        c, s = math.cos(a), math.sin(a)
        q = (abs(c) ** ex + abs(s) ** ex) ** (-1 / ex)
        ring.append((c * q * r * .60, s * q * r * .33))
    lo = [bm.verts.new((x * .965, y * .955, 0)) for x, y in ring]
    mi = [bm.verts.new((x, y, h * .6)) for x, y in ring]
    hi = [bm.verts.new((x * .985, y * .98, h)) for x, y in ring]
    for a, b in ((lo, mi), (mi, hi)):
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bm.faces.new(hi)
    bm.faces.new(lo[::-1])
    bm.normal_update()
    add(g, "wood", vary("#a06a3a"), bm, M @ at(0, 0, .345))
    for s in (-1, 1):
        for k in (-1, 1):
            add(g, "metal", "#211f1d", tube([(s * .40, k * .2, .345), (s * .47, k * .24, 0)], .012, 8), M, uv=False)
        add(g, "metal", "#211f1d", tube([(s * .40, -.2, .34), (s * .40, .2, .34)], .012, 8), M, uv=False)
    t = .42
    book(g, M @ at(.26, -.03, t, rz=14), .19, .26, .034, "#2f4a52")
    book(g, M @ at(.27, -.02, t + .035, rz=27), .17, .235, .026, "#a5482c")
    mug(g, M @ at(-.02, .13, t), "#c9bba4")
    mug(g, M @ at(.03, -.17, t, rz=130), "#5c6b52")
    # Tepsi, mumlar, kozalak
    add(g, "wood", vary("#6a4124"), lathe([(0, 0), (.15, 0), (.165, .02), (.158, .022), (.146, .008), (0, .008)], 32), M @ at(-.32, .0, t))
    for x, y, h in ((-.37, .03, .10), (-.28, .05, .07), (-.32, -.05, .055)):
        add(g, "wax", "#f0dfbf", lathe([(0, 0), (.034, 0), (.034, h - .006), (.029, h), (.02, h - .008), (0, h - .01)], 18), M @ at(x, y, t + .008))
        p = M @ Vector((x, y, t + h + .012))
        flames.append([round(v, 3) for v in p])
    solid(-.72, .52, .5, 1.2)


def book(g, m, w, h, t, tint):
    board(g, (w, h, .004), m @ at(0, 0, .002), tint, mat="cloth", bevel=.001, seg=1, by=0)
    board(g, (w, h, .004), m @ at(0, 0, t - .002), tint, mat="cloth", bevel=.001, seg=1, by=0)
    board(g, (.005, h, t), m @ at(-w / 2 + .002, 0, t / 2), tint, mat="cloth", bevel=.002, seg=1, by=0)
    board(g, (w - .01, h - .012, t - .008), m @ at(-.001, 0, t / 2), "#dccfb2", mat="plain", bevel=0, by=0)


def mug(g, m, tint):
    add(g, "glaze", tint, lathe([(0, 0), (.034, 0), (.040, .008), (.041, .088), (.038, .091), (.036, .086), (.035, .066), (0, .064)], 22), m)
    add(g, "glaze", tint, tube([(.039, 0, .072), (.062, 0, .070), (.070, 0, .048), (.060, 0, .026), (.039, 0, .022)], .0058, 8), m, uv=False)


def armchair():
    g, c = "berjer", "#8a5232"
    M = at(2.42, 1.42, 0, rz=48)
    for x in (-.3, .3):
        for y in (-.3, .32):
            add(g, "wood", vary("#4d2e1b"), tube([(x, y, .2), (x * 1.1, y * 1.12, 0)], [.024, .014], 10), M, uv=False)
    cushion(g, (.80, .80, .16), M @ at(0, 0, .26), c, mat="leather", round_=9, puff=.03)
    cushion(g, (.56, .64, .17), M @ at(0, .07, .40), "#96603c", mat="leather", round_=6, puff=.24)
    cushion(g, (.72, .19, .84), M @ at(0, -.36, .70, rx=10), c, mat="leather", round_=4.5, puff=.2, n=9)
    for s in (-1, 1):
        cushion(g, (.15, .74, .44), M @ at(s * .36, .02, .46), c, mat="leather", round_=5, puff=.12)
        cushion(g, (.12, .30, .52), M @ at(s * .33, -.24, .86, rx=10, rz=-s * 14), c, mat="leather", round_=4, puff=.1)
    # Sırtından sarkan koyun postu: uzun tüyler
    for i in range(1500):
        u, v = rnd.uniform(-1, 1), rnd.random()
        wide = .25 * (1 - .25 * abs(v - .5)) * (1 + .1 * math.sin(v * 21))
        if v < .62:
            s = v / .62
            p = Vector((u * wide, -.215 - .05 * s + .02, .50 + s * .60))
            nrm = Vector((0, 1, .15))
        elif v < .74:
            s = (v - .62) / .12
            p = Vector((u * wide, -.25 - .22 * s, 1.105 + .03 * math.sin(s * math.pi)))
            nrm = Vector((0, 0, 1))
        else:
            s = (v - .74) / .26
            p = Vector((u * wide, -.50 + .02 * s, 1.08 - s * .34))
            nrm = Vector((0, -1, .1))
        d = (nrm * .7 + Vector((rnd.gauss(0, .45), rnd.gauss(0, .3), rnd.uniform(-1, -.2)))).normalized()
        l = rnd.uniform(.03, .055)
        add(g, "plain", vary("#e6dac2", .12), tube([p - nrm * .012, p + d * l * .5, p + d * l + Vector((0, 0, -.012))], [.009, .007, .001], 3, False), M, uv=False)
    solid(1.98, 2.86, .98, 1.86)
    # Kütük sehpa
    M = at(1.72, .92, 0)
    add("kutuk", "wood", vary("#7a4b2a"), tube([(0, 0, 0), (0, 0, .15), (0, 0, .3), (0, 0, .46)], [.17, .158, .155, .163], 26), M, uv=False)
    mug("kutuk", M @ at(-.05, .06, .46), "#8a3a28")
    book("kutuk", M @ at(.04, -.04, .46, rz=-24), .14, .205, .03, "#3f5138")
    solid(1.54, 1.9, .74, 1.1)


def shade_lamp(g, x, y, z, stem, r0, r1, h, power):
    add(g, "brass", "#a57c3c", lathe([(0, 0), (.13 if stem > .8 else .075, 0), (.13 if stem > .8 else .075, .014), (.02, .03), (0, .03)], 28), at(x, y, z))
    add(g, "brass", "#a57c3c", tube([(x, y, z + .02), (x, y, z + stem + h * .5)], .010, 10), uv=False)
    t = .004
    b = z + stem
    add(g, "shade", "#f2c98d", lathe([(r0, b), (r1, b + h), (r1 - t, b + h), (r0 - t, b), (r0, b)], 40), at(x, y, 0))
    for r, zz in ((r0, b), (r1, b + h)):
        add(g, "brass", "#a57c3c", tube([(x + r * math.cos(a), y + r * math.sin(a), zz) for a in [k * math.pi / 16 for k in range(33)]], .004, 6, False), uv=False)
    lamps.append(("bulb", (x, y, b + h * .5), power))


def right_side():
    shade_lamp("ayakli", 3.38, 1.42, 0, 1.28, .23, .15, .29, 26)
    solid(3.24, 3.52, 1.28, 1.56)
    # Kitaplık
    g, x, y0, y1 = "kitaplik", W - .22, 1.86, 3.34
    for y in (y0, (y0 + y1) / 2, y1):
        board(g, (.32, .036, 2.15), at(x, y, 1.075), OAK, bevel=.007)
    board(g, (.02, y1 - y0, 2.15), at(W - .07, (y0 + y1) / 2, 1.075), "#5d3820", bevel=.003)
    zs = [.10, .50, .88, 1.24, 1.60, 1.94]
    for z in zs + [2.15]:
        board(g, (.33, y1 - y0, .032), at(x, (y0 + y1) / 2, z), OAK, bevel=.006)
    palette = ["#7a2a20", "#2f4a52", "#3f5138", "#a5763a", "#4a2f45", "#c9b48c", "#8a4a2a", "#27323f", "#6d6a45", "#9c3f2a", "#d9c9a5"]
    for zi, z in enumerate(zs[:-1]):
        for c in (0, 1):
            y, end = y0 + .03 + c * (y1 - y0) / 2, y0 - .03 + (c + 1) * (y1 - y0) / 2
            room = zs[zi + 1] - z - .06
            stop = y + (end - y) * rnd.choice((.62, .8, .98))
            while True:
                t, hh = rnd.uniform(.018, .042), room * rnd.uniform(.66, .96)
                if y + t > stop:
                    break
                lean = 9 if y + t * 2.6 > stop and stop < end - .08 else 0
                book(g, at(x - .03, y + t / 2 + (.02 if lean else 0), z + .017 + hh / 2, rx=90 + lean) @ at(0, 0, -t / 2, rz=0), .17, hh, t, rnd.choice(palette))
                y += t + .0015
            if stop < end - .15:
                yy = (stop + end) / 2 + .02
                if rnd.random() < .5:
                    add(g, "glaze", vary("#7d8a78", .2), lathe([(0, 0), (.035, 0), (.055, .05), (.05, .1), (.025, .14), (.03, .155), (.024, .155), (0, .13)], 22), at(x - .04, yy, z + .016))
                else:
                    for k in range(3):
                        book(g, at(x - .03, yy, z + .016 + k * .03, rz=rnd.uniform(-10, 10)), .16, .2, .028, rnd.choice(palette))
    solid(W - .42, W, 1.82, 3.4)
    # Konsol, pikap, abajur
    g = "konsol"
    M = at(W - .32, -2.55, 0, rz=-90)
    board(g, (1.5, .44, .04), M @ at(0, 0, .72), "#8a562f", bevel=.01)
    board(g, (1.44, .40, .5), M @ at(0, .0, .45), "#5d3820", bevel=.006)
    for i in range(3):
        for k in range(9):
            board(g, (.044, .014, .44), M @ at(-.48 + i * .48 - .19 + k * .0475, -.207, .45), OAK, bevel=.005, seg=1)
    for sx in (-.66, .66):
        for sy in (-.16, .16):
            add(g, "wood", vary(DARK), tube([(sx, sy, .2), (sx * 1.03, sy * 1.1, 0)], [.024, .014], 10), M, uv=False)
    board(g, (.46, .35, .1), M @ at(.05, .01, .79), "#6e4326", bevel=.012)
    add(g, "metal", "#2e2c2a", lathe([(0, 0), (.15, 0), (.15, .012), (0, .012)], 40), M @ at(.0, .01, .84))
    add(g, "vinyl", "#131212", lathe([(0, .0125), (.142, .0125), (.142, .0155), (.055, .0155), (.054, .0145), (0, .0145)], 48), M @ at(.0, .01, .84))
    add(g, "plain", "#b5502c", lathe([(0, .016), (.05, .016), (.05, .0166), (0, .0166)], 28), M @ at(.0, .01, .84))
    add(g, "metal", "#b9b2a6", tube([(.215, .12, .87), (.215, -.02, .868), (.16, -.10, .862)], .0055, 8), M, uv=False)
    add(g, "metal", "#8f887c", lathe([(0, 0), (.022, 0), (.022, .03), (0, .032)], 16), M @ at(.215, .12, .84))
    for i, c in enumerate(["#a5482c", "#2f4a52", "#c08a42", "#3f5138", "#d9c9a5", "#4a2f45"]):
        board(g, (.012, .31, .31), M @ at(.42 + i * .016, .02, .90, ry=-7), c, mat="cloth", bevel=.001, seg=1, by=0)
    board(g, (.02, .2, .2), M @ at(.54, .02, .84), OAK, bevel=.004)
    x, y = (M @ Vector((-.52, .02, 0))).xy
    shade_lamp(g, x, y, .74, .24, .15, .095, .19, 13)
    # Duvarda dağ resmi
    for s in (-1, 1):
        board(g, (.92, .03, .04), M @ at(.05, .24, 1.62 + s * .32), "#5a3720", bevel=.007)
        board(g, (.04, .03, .68), M @ at(.05 + s * .44, .24, 1.62), "#5a3720", bevel=.007)
    board(g, (.86, .008, .62), M @ at(.05, .25, 1.62), "#d9b98a", mat="plain", bevel=0, by=0)
    for tint, pts in (("#c98a55", [(-.42, 0), (-.25, .24), (-.12, .12), (.06, .36), (.2, .2), (.31, .28), (.42, .06)]), ("#8a5436", [(-.42, .1), (-.3, .16), (-.08, -.02), (.1, .14), (.27, .02), (.42, .16)]), ("#3f3b2e", [(-.42, -.1), (-.2, -.02), (.02, -.12), (.24, -.03), (.42, -.11)])):
        bm = bmesh.new()
        k = {"#c98a55": 0, "#8a5436": 1, "#3f3b2e": 2}[tint]
        vs = [bm.verts.new((x, -.0055 - k * .0012, z)) for x, z in [(.42, -.3), (-.42, -.3)] + [(x, z * .8 - .05) for x, z in pts]]
        f = bm.faces.new(vs)
        bmesh.ops.triangulate(bm, faces=[f])
        bm.normal_update()
        bm.faces.ensure_lookup_table()
        if bm.faces[0].normal.y > 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
        add(g, "plain", tint, bm, M @ at(.05, .25, 1.62))
    solid(W - .58, W, -3.35, -1.76)


def corner():
    # Odunluk
    g = "odunluk"
    x0, x1, y = -2.36, -1.5, 3.2
    for x in (x0, x1):
        for yy in (y - .16, y + .16):
            add(g, "metal", "#211f1d", tube([(x, yy, 0), (x, yy, .95)], .012, 8), uv=False)
        add(g, "metal", "#211f1d", tube([(x, y - .16, .95), (x, y + .16, .95)], .012, 8), uv=False)
    for yy in (y - .16, y + .16):
        add(g, "metal", "#211f1d", tube([(x0, yy, .08), (x1, yy, .08)], .012, 8), uv=False)
    z, row = .16, 0
    while z < .92:
        x = x0 + .075 + (.05 if row % 2 else 0)
        while x < x1 - .05:
            r = rnd.uniform(.046, .06)
            ln = rnd.uniform(.38, .44)
            yy = y + rnd.uniform(-.02, .02)
            add(g, "wood", vary("#5e3b24", .3), tube([(x, yy - ln / 2, z), (x + .005, yy, z + .004), (x, yy + ln / 2, z)], r, 9, False), uv=False)
            add(g, "wood", vary("#c99a68", .15), lathe([(0, .001), (r * .97, 0)], 9), at(x, yy - ln / 2, z, rx=90))
            x += r * 2 + .004
        z += .098
        row += 1
    solid(x0 - .05, x1 + .05, 2.95, D)
    # Saksı bitkisi
    g, X, Y = "bitki", -3.3, 3.1
    add(g, "glaze", "#a06a48", lathe([(0, 0), (.13, 0), (.19, .30), (.2, .33), (.18, .335), (.17, .3), (0, .29)], 30), at(X, Y, 0))
    for i in range(17):
        a, el = i * 2.399, rnd.uniform(25, 72)
        ln = rnd.uniform(.55, 1.05) * (1 if el > 45 else .75)
        base = Vector((X, Y, .3))
        d = Vector((math.cos(a) * math.cos(math.radians(el)), math.sin(a) * math.cos(math.radians(el)), math.sin(math.radians(el))))
        pts = [base + d * ln * t + Vector((0, 0, -.32 * ln * t ** 2.4)) for t in (0, .25, .5, .75, 1)]
        for p in pts:
            p.x, p.y = max(p.x, -W + .2), min(p.y, D - .16)
        add(g, "leaf", vary("#3f5a30", .15), tube(pts, [.009, .008, .007, .006, .004], 6), uv=False)
        # Yaprak: ortadan katlı, ucu sarkık
        tip = pts[-1]
        fwd = (pts[-1] - pts[-2]).normalized()
        side = fwd.cross(Vector((0, 0, 1))).normalized()
        up = side.cross(fwd)
        L, Wd = rnd.uniform(.26, .38), rnd.uniform(.10, .15)
        bm = bmesh.new()
        rows = []
        for j in range(9):
            t = j / 8
            wd = Wd * math.sin(math.pi * min(1, t * .93 + .07) ** .72)
            c = tip + fwd * L * t - Vector((0, 0, .16 * L * t * t * 2))
            rows.append([bm.verts.new(c + side * s * wd + up * (abs(s) * wd * .32)) for s in (-1, -.5, 0, .5, 1)])
        for r0, r1 in zip(rows, rows[1:]):
            for k in range(4):
                bm.faces.new((r0[k], r0[k + 1], r1[k + 1], r1[k]))
        for v in bm.verts:
            v.co.x, v.co.y = max(v.co.x, -W + .16), min(v.co.y, D - .12)
        add(g, "leaf", vary("#4a6b38", .22), bm)
    solid(X - .24, X + .24, Y - .24, Y + .24)
    # Örgü sepette battaniyeler (şöminenin sağı)
    g, X, Y = "sepet", 2.0, 3.12
    for k in range(13):
        r = .20 + .035 * math.sin(k / 12 * math.pi)
        add(g, "fabric", vary("#a9814f", .2), tube([(X + (r + .006 * math.sin(a * 14 + k * math.pi)) * math.cos(a), Y + (r + .006 * math.sin(a * 14 + k * math.pi)) * math.sin(a), .02 + k * .027) for a in [q * math.pi / 28 for q in range(57)]], .0155, 6, False), uv=False)
    add(g, "plain", "#3b2a1a", lathe([(0, .02), (.2, .02)], 20), at(X, Y, 0))
    cushion(g, (.30, .22, .16), at(X - .04, Y, .37, rx=20, rz=20), "#dccbab", round_=3.5, puff=.2)
    cushion(g, (.26, .2, .15), at(X + .07, Y + .05, .40, ry=24), "#7c3626", round_=3.5, puff=.2)
    solid(X - .26, X + .26, Y - .26, Y + .26)


def entry():
    g, y = "giris", -D + .1
    board(g, (1.7, .03, .16), at(2.0, y + .03, 1.75), OAK, bevel=.01)
    for i in range(6):
        x = 1.32 + i * .27
        add(g, "metal", "#26231f", tube([(x, y + .04, 1.76), (x, y + .11, 1.73), (x, y + .13, 1.76), (x, y + .13, 1.79)], .007, 8), uv=False)
    # Mont: omuzdan sarkan kalın kumaş
    for x, tint, ln in ((1.59, "#4d5a3c", .86), (2.13, "#8e3b22", .78)):
        bm = lathe([(.03, 0), (.09, -.03), (.17, -.12), (.19, -.3), (.2, -.55), (.225, -ln), (.2, -ln), (.17, -.5), (0, -.2)], 36)
        for v in bm.verts:
            a = math.atan2(v.co.y, v.co.x)
            t = -v.co.z / ln
            f = 1 + .10 * math.sin(a * 6 + 1) * t + .05 * math.sin(a * 11 + v.co.z * 7) * t
            v.co.x *= f
            v.co.y *= .50 * f
        add(g, "fabric", tint, bm, at(x, y + .15, 1.74), grain=2)
        for s in (-1, 1):
            add(g, "fabric", tint, tube([(x + s * .13, y + .15, 1.64), (x + s * .21, y + .16, 1.42), (x + s * .22, y + .18, 1.12)], [.062, .06, .05], 14), uv=False)
    # Atkı
    for s, l in ((-1, .72), (1, .55)):
        add(g, "fabric", "#d3b27a", tube([(2.67 + s * .03, y + .13, 1.8), (2.67 + s * .06, y + .16, 1.6), (2.67 + s * .05, y + .15, 1.8 - l)], [.035, .045, .05], 8), uv=False)
    # Kayaklar
    for i, x in enumerate((3.08, 3.2)):
        pts = [(x, y + .32 - .2 * t, .02 + 1.78 * t + 0) for t in [k / 14 for k in range(15)]]
        pts += [(x, y + .12 + .03 * k * k, 1.80 + .055 * k) for k in (1, 2, 3)]
        bm = tube(pts, .045, 4)
        for v in bm.verts:
            c = v.co
            t = min(1, max(0, (c.z - .02) / 1.78))
            yc = y + .32 - .2 * t if c.z < 1.82 else None
            if yc is not None:
                c.y = yc + (c.y - yc) * .22
        add(g, "wood", vary("#b0622e" if i else "#a85a2a", .05), bm, uv=False, smooth=False)
    # Çizmeler
    for x, r in ((1.35, 4), (1.52, -7)):
        M = at(x, y + .32, 0, rz=r)
        add(g, "leather", "#5b3a22", lathe([(0, .1), (.055, .1), (.052, .2), (.06, .31), (.064, .325), (.05, .32), (0, .24)], 20), M @ at(0, -.05, 0))
        cushion(g, (.105, .28, .115), M @ at(0, .02, .068), "#5b3a22", mat="leather", round_=3.2, puff=.05, n=5)
        board(g, (.108, .29, .022), M @ at(0, .02, .011), "#2a1c12", mat="plain", bevel=.006)
    solid(1.1, 3.4, -D, -D + .52)


def fairy():
    """Pencere çevresinde ve makas kirişinde minik ışıklar."""
    g = "isiklar"

    def string(pts, every=.105):
        pts = [Vector(p) for p in pts]
        add(g, "metal", "#2b241c", tube(pts, .0028, 4, False), uv=False)
        acc = 0
        for a, b in zip(pts, pts[1:]):
            acc += (b - a).length
            if acc >= every:
                acc = 0
                add(g, "glow", vary("#ffc06a", .15), lathe([(0, -.012), (.0075, -.006), (.008, .003), (0, .011)], 7), Matrix.Translation(b + Vector((rnd.uniform(-.01, .01), rnd.uniform(-.01, .01), -.012))))

    for y in (-1.75, 1.05):
        s = -1 if y > 0 else 1
        pts = []
        for i in range(97):
            t = i / 96
            sag = abs(math.sin(t * math.pi * 6)) ** .8
            pts.append((-W + .3 + t * (2 * W - .6), y + s * .115, EAVE - .02 - .13 * sag))
        string(pts, .15)
    lamps.append(("line", (0, -1.75, EAVE - .1), 5))
    lamps.append(("line", (0, 1.05, EAVE - .1), 5))


def props():
    """Boş raf gözlerine konan süsler; konumunu uygulama verir."""
    for i, cols in enumerate((["#7a2a20", "#2f4a52", "#c9b48c", "#3f5138", "#a5763a"], ["#27323f", "#8a4a2a", "#d9c9a5", "#6d6a45"])):
        x = -.095
        for k, c in enumerate(cols):
            t, h = (.034, .040, .026, .038, .030)[k], (.25, .22, .27, .235, .26)[(k + i * 2) % 5]
            book(f"sus{i}", at(x + t / 2, 0, h / 2, rx=90, rz=90) @ at(0, 0, -t / 2), .17, h, t, c)
            x += t + .002
    add("sus2", "glaze", "#75876f", lathe([(0, 0), (.045, 0), (.085, .06), (.09, .12), (.06, .19), (.03, .22), (.04, .25), (.032, .25), (0, .2)], 28))
    add("sus3", "glaze", "#b98d62", lathe([(0, 0), (.055, 0), (.075, .1), (.07, .105), (0, .09)], 26))
    for i in range(16):
        a, l = i * 2.4, rnd.uniform(.09, .17)
        q = Vector((math.cos(a) * l * .55, math.sin(a) * l * .4, .1 + l))
        add("sus3", "leaf", vary("#4f7040", .25), tube([(0, 0, .09), q * .55 + Vector((0, 0, .06)), q], [.005, .013, .001], 5, False), uv=False)
    # Küçük fener
    g = "sus4"
    add(g, "metal", "#3a332c", lathe([(0, 0), (.062, 0), (.062, .012), (.05, .02), (0, .02)], 24))
    add(g, "metal", "#3a332c", lathe([(.056, .165), (.058, .172), (.03, .2), (.016, .212), (0, .214)], 24))
    for k in range(6):
        a = k * math.pi / 3
        add(g, "metal", "#3a332c", tube([(.053 * math.cos(a), .053 * math.sin(a), .016), (.053 * math.cos(a), .053 * math.sin(a), .17)], .003, 6), uv=False)
    add(g, "metal", "#3a332c", tube([(.03 * math.cos(a), 0, .212 + .04 * math.sin(a)) for a in [k * math.pi / 12 for k in range(13)]], .0028, 6), uv=False)
    add(g, "wax", "#f0dfbf", lathe([(0, .02), (.026, .02), (.026, .085), (.02, .09), (0, .084)], 18))
    add(g, "glow", "#ffbe6a", lathe([(0, .092), (.006, .1), (.007, .108), (.003, .124), (0, .132)], 10))


def backdrop():
    add("disari", "outside", (1, 1, 1, 1), plain_plane(17, 8.5), at(13, -.2, 3.0) @ Matrix(((0, 0, -1, 0), (-1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), uv=False)


# ---------------------------------------------------------------- Blender'a dökme
ROUGH = dict(wood=.55, stone=.9, fabric=.95, rug=1, metal=.45, brass=.32, plain=.8, wax=.5, glow=1, ember=1, leaf=.6, snow=.9, soot=1, charred=1, cloth=.8, glaze=.3, leather=.48, shade=.9, vinyl=.25, outside=1, cover=.4)
METAL = {"metal", "brass"}
EMIT = dict(glow=6, ember=5, shade=1.1, outside=1.4)


def material(name):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = ROUGH[name]
    b.inputs["Metallic"].default_value = 1 if name in METAL else 0
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Color"
    out = vc.outputs[0]
    tex = {"leather": None}.get(name, name)
    f = OUT / f"{tex}.webp"
    if tex and f.exists():
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = bpy.data.images.load(str(f), check_existing=True)
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1
        nt.links.new(vc.outputs[0], mix.inputs[6])
        nt.links.new(t.outputs[0], mix.inputs[7])
        out = mix.outputs[2]
        nf = OUT / f"{tex}_n.webp"
        if nf.exists():
            tn = nt.nodes.new("ShaderNodeTexImage")
            tn.image = bpy.data.images.load(str(nf), check_existing=True)
            tn.image.colorspace_settings.name = "Non-Color"
            nm = nt.nodes.new("ShaderNodeNormalMap")
            nm.uv_map = "UVMap"
            nm.inputs[0].default_value = .8
            nt.links.new(tn.outputs[0], nm.inputs[1])
            nt.links.new(nm.outputs[0], b.inputs["Normal"])
    nt.links.new(out, b.inputs["Base Color"])
    if name in EMIT:
        nt.links.new(out, b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = EMIT[name]
    return m


def realize():
    obs = []
    for (g, mat), bm in kit.parts.items():
        me = bpy.data.meshes.new(f"{g}.{mat}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(material(mat))
        me.set_sharp_from_angle(angle=math.radians(52))
        o = bpy.data.objects.new(f"{g}.{mat}", me)
        bpy.context.scene.collection.objects.link(o)
        mod = o.modifiers.new("n", "WEIGHTED_NORMAL")
        mod.keep_sharp = True
        obs.append(o)
    # Kapak kutuları: her göz ayrı nesne, tek malzeme; yan yüzler kapağın kenar rengini uzatır
    slots.sort(key=lambda s: s["rank"])
    for i, s in enumerate(slots):
        bm = cube(s["w"], s["d"], s["h"], bevel=.003, seg=1)
        uv = uv_layer(bm)
        col = bm.loops.layers.float_color.new("Color")
        for f in bm.faces:
            f.smooth = False
            for lp in f.loops:
                lp[uv].uv = (min(.985, max(.015, lp.vert.co.x / s["w"] + .5)), min(.99, max(.01, lp.vert.co.z / s["h"] + .5)))
                lp[col] = (.35, .3, .27, 1)
        me = bpy.data.meshes.new(f"goz{i}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(material("cover"))
        o = bpy.data.objects.new(f"goz{i}", me)
        o.matrix_world = s["m"]
        bpy.context.scene.collection.objects.link(o)
        obs.append(o)
    return obs


def lights():
    """İki ayrı ışık takımı: ateş (titrer) ve lambalar (durgun)."""
    fire, calm = [], []

    def light(kind, loc, power, color, into, **kw):
        l = bpy.data.lights.new("isik", kind)
        l.energy, l.color = power, color
        for k, v in kw.items():
            setattr(l, k, v)
        o = bpy.data.objects.new("isik", l)
        if isinstance(loc, Matrix):
            o.matrix_world = loc
        else:
            o.location = loc
        bpy.context.scene.collection.objects.link(o)
        into.append(o)
        return o

    F = (1, .50, .20)
    for x, y, z, p in ((-.16, D - .40, .58, 78), (.14, D - .36, .66, 78), (0, D - .46, .84, 52)):
        light("POINT", (x, y, z), p, F, fire, shadow_soft_size=.11)
    # Ağızdan taşan parıltı eşiği ve halıyı yalar
    o = light("AREA", (0, D - .74, .62), 60, F, fire, shape="RECTANGLE", size=.95, size_y=.55)
    o.rotation_euler = (math.radians(-90), 0, 0)
    for kind, loc, p in lamps:
        if kind == "strip":
            light("AREA", loc, 3.4, (1, .74, .48), calm, shape="RECTANGLE", size=p, size_y=.012)
        elif kind == "wall":
            light("POINT", loc, p, (1, .74, .47), calm, shadow_soft_size=.05)
        elif kind == "bulb":
            light("POINT", loc, p * 1.9, (1, .68, .38), calm, shadow_soft_size=.05)
        else:
            o = light("AREA", loc, p * 2.2, (1, .70, .40), calm, shape="RECTANGLE", size=7.4, size_y=.05)
    for x, y, z in flames:
        light("POINT", (x, y, z + .03), .55, (1, .56, .22), calm, shadow_soft_size=.012)
    # Ay ışığı
    light("AREA", at(W + 1.1, -.25, 2.5, ry=62), 60, (.42, .62, 1), calm, shape="RECTANGLE", size=1.8, size_y=2.6)
    w = bpy.data.worlds.new("gece")
    bpy.context.scene.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (.02, .012, .008, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = .25
    return fire, calm


def setup():
    s = bpy.context.scene
    for o in list(s.collection.all_objects):
        bpy.data.objects.remove(o)
    s.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "OPTIX"
    s.cycles.device = "GPU"
    s.cycles.sample_clamp_indirect = 4
    s.view_settings.view_transform = "AgX"
    return s


def look(s):
    out = Path(ARGS[1])
    s.cycles.samples = 48
    s.cycles.time_limit = 25  # ekran kartı başka işle paylaşılabilir
    s.cycles.use_denoising = True
    s.render.resolution_x, s.render.resolution_y = 768, 432
    s.render.image_settings.file_format = "PNG"
    s.view_settings.exposure = float(ARGS[3]) if len(ARGS) > 3 else .6
    cam = bpy.data.cameras.new("c")
    cam.lens_unit = "FOV"
    cam.angle = math.radians(82)
    o = bpy.data.objects.new("c", cam)
    s.collection.objects.link(o)
    s.camera = o
    views = {"giris": ((.95, -2.75, 1.62), (-.35, 3, 1.35)), "raf": ((-1.7, .3, 1.6), (-4.2, .3, 1.3)), "sag": ((-1.9, -1.6, 1.62), (4, .5, 1.1)), "geri": ((1.2, 2.2, 1.62), (-1.6, -3.2, 1.2)), "ates": ((-.6, .2, 1.15), (.1, 3.4, 1.1))}
    for name in (ARGS[2].split(",") if len(ARGS) > 2 else views):
        a, b = views[name]
        o.location = a
        o.rotation_euler = (Vector(b) - Vector(a)).to_track_quat("-Z", "Y").to_euler()
        s.render.filepath = str(out / f"{name}.png")
        t = time.time()
        bpy.ops.render.render(write_still=True)
        print("KARE", name, round(time.time() - t, 1), flush=True)


def main():
    s = setup()
    for f in (shell, door, window, fireplace, shelves, sofa, rug, coffee_table, armchair, right_side, corner, entry, fairy, props, backdrop):
        f()
    obs = realize()
    fire, calm = lights()
    print("NOKTA", sum(len(o.data.vertices) for o in obs), "UCGEN", sum(len(p.vertices) - 2 for o in obs for p in o.data.polygons), "NESNE", len(obs), "GOZ", len(slots))
    top = sorted(obs, key=lambda o: -len(o.data.vertices))[:12]
    print([(o.name, len(o.data.vertices)) for o in top])
    if ARGS[0] == "bak":
        for o in obs:
            if o.name.startswith("sus"):
                o.hide_render = True
        look(s)
    else:
        import bake
        bake.run(s, obs, fire, calm, slots, dict(solids=solids, flames=flames, size=[W, D], fire=[0, round(D - .4, 3), .3]))


main()
