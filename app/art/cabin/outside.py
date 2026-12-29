"""Pencerelerin ardındaki dünya: karlı arazi, orman, donmuş göl, patika, komşu evler. Ay ışığını uygulama verir."""
import math

import __main__ as B
import bmesh
from mathutils import Matrix, Vector, noise

from kit import add, at, board, lathe, lin, rnd, tube, vary

HOMES = ((24, -7, -104), (-9, -35, 162))
POND = (16.5, 4.5, 6.2, 4.2)
trees, glows, smoke = [], [], []


def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def path_x(y):
    """Kapıdan komşu eve kıvrılan patika."""
    t = min(1, max(0, (-y - 5) / 27))
    return -9 * t ** 1.4 + 1.5 * math.sin(t * 7) * t * (1 - t) * 2


def on_path(x, y):
    return abs(x - path_x(y)) if -33 < y < -4.5 else 99


def pond(x, y):
    return math.hypot((x - POND[0]) / POND[2], (y - POND[1]) / POND[3])


def height(x, y):
    r = math.hypot(x, y)
    n = lambda s, o: noise.noise(Vector((x * s + o, y * s - o, o)))  # noqa: E731
    h = -.45 + .22 * n(.23, 3) + .05 * n(.9, 8)
    h += smooth(13, 58, r) * (6.5 + 9 * n(.035, 11) + 2 * n(.1, 5))
    for hx, hy, _ in HOMES:
        k = 1 - smooth(4, 9, math.hypot(x - hx, y - hy))
        h += (.6 - h) * k
    h += (-.62 - h) * (1 - smooth(.95, 1.7, pond(x, y)))
    p = on_path(x, y)
    return h - .13 * (1 - smooth(.3, .85, p))


def ground():
    n = 150
    bm = bmesh.new()
    col = bm.loops.layers.float_color.new("Color")
    axis = [math.copysign(abs(u) ** 1.9 * 70 + abs(u) * 6, u) for u in [k / n * 2 - 1 for k in range(n + 1)]]
    v = [[bm.verts.new((x, y, height(x, y))) for x in axis] for y in axis]
    for j in range(n):
        for i in range(n):
            cx, cy = (axis[i] + axis[i + 1]) / 2, (axis[j] + axis[j + 1]) / 2
            if abs(cx) < B.W + .1 and abs(cy) < B.D + .1:
                continue
            bm.faces.new((v[j][i], v[j][i + 1], v[j + 1][i + 1], v[j + 1][i]))
    spots = [(t[1], t[2], t[4]) for t in trees]
    tone = {}
    for row in v:
        for q in row:
            x, y = q.co.x, q.co.y
            k = 1 + .10 * noise.noise(Vector((x * 1.7, y * 1.7, 2)))
            c = [.80 * k, .87 * k, .97 * k]
            if pond(x, y) < 1.02:
                s = .5 + .5 * noise.noise(Vector((x * .8, y * 2.2, 5)))
                c = [.16 + .25 * s, .25 + .28 * s, .36 + .3 * s]
            c = [a * (1 - .22 * (1 - smooth(.25, .75, on_path(x, y)))) for a in c]
            # Ağaçların ay gölgesi: ay +x -y yönünden vurur, gölge arkaya uzar
            if math.hypot(x, y) < 34:
                for tx, ty, s in spots:
                    dx, dy = x - tx, y - ty
                    if abs(dx) < s and abs(dy) < s:
                        a = dx * -.55 + dy * .83
                        b = dx * .83 + dy * .55
                        d = math.hypot(b / (.19 * s), (a - .28 * s) / (.52 * s))
                        c = [w * (1 - .42 * (1 - smooth(.35, 1.1, d))) for w in c]
            tone[q] = (*c, 1)
    for f in bm.faces:
        for lp in f.loops:
            lp[col] = tone[lp.vert]
    add("dis", "outside", None, bm, uv=False)


def mountains():
    for ring, (rad, h0, h1, tint) in enumerate(((66, 7, 15, "#5a6c84"), (76, 13, 27, "#7d90a8"))):
        n = 220
        bm = bmesh.new()
        lo, mid, hi = [], [], []
        for k in range(n):
            a = 2 * math.pi * k / n
            c, s = math.cos(a), math.sin(a)
            r = 1 - abs(noise.noise(Vector((c * 3.1 + ring * 7, s * 3.1, 4)))) * 1.7
            r += .35 * noise.noise(Vector((c * 11, s * 11, ring)))
            top = h0 + (h1 - h0) * max(0, r)
            lo.append(bm.verts.new((c * rad, s * rad, -4)))
            mid.append(bm.verts.new((c * (rad + 1), s * (rad + 1), top * (.55 + .12 * noise.noise(Vector((c * 24, s * 24, 1)))))))
            hi.append(bm.verts.new((c * (rad + 2.4), s * (rad + 2.4), top)))
        col = bm.loops.layers.float_color.new("Color")
        for k in range(n):
            j = (k + 1) % n
            for a, b, top in ((lo, mid, False), (mid, hi, True)):
                f = bm.faces.new((a[j], a[k], b[k], b[j]))
                for lp in f.loops:
                    lp[col] = (.80, .87, .97, 1) if top else lin(tint, .55)
        add("dis", "outside", None, bm, uv=False)


def far_tree(name, layers, wide):
    """Uzaktaki çam: üst üste karlı koniler. Boyu 1."""
    seed = rnd.random() * 9
    add(name, "outside", "#4a3324", tube([(0, 0, -.06), (0, 0, .3)], [.024, .018], 5), uv=False)
    for k in range(layers):
        t = k / layers
        z0 = .10 + .80 * t ** .95
        z1 = min(1, z0 + .30 * (1 - t * .55))
        rad, n = wide * (1 - t) ** .82 + .022, 12
        bm = bmesh.new()
        tip = bm.verts.new((0, 0, z1))
        rim = []
        for q in range(n):
            a = 2 * math.pi * (q + .5 * (k % 2)) / n
            w = rad * ((1.12 if q % 2 else .74) + .22 * noise.noise(Vector((math.cos(a) * 2, math.sin(a) * 2, k * 1.7 + seed))))
            rim.append(bm.verts.new((math.cos(a) * w, math.sin(a) * w, z0 - (.045 if q % 2 else .016) * (1 - t * .6))))
        col = bm.loops.layers.float_color.new("Color")
        for q in range(n):
            f = bm.faces.new((rim[q], rim[(q + 1) % n], tip))
            for lp in f.loops:
                lp[col] = (.74, .82, .93, 1) if lp.vert is tip else lin("#33513f")
        add(name, "outside", None, bm, uv=False, smooth=False)


def near_tree(name, wide, bushy):
    """Yakındaki çam: gövdeye sarmal dizilmiş, karla sarkan dallar. Boyu 1."""
    add(name, "outside", "#4a3324", tube([(0, 0, -.06), (0, 0, .5), (0, 0, .97)], [.021, .013, .002], 8), uv=False)
    n = 118
    for i in range(n):
        t = (i / n) ** .82
        z = .09 + .88 * t
        ln = wide * (1 - t) ** .78 * rnd.uniform(.84, 1.14) + .018
        a = i * 2.39996 + rnd.uniform(-.2, .2)
        out, across = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
        sag, half = (.30 - .20 * t) * rnd.uniform(.8, 1.2), ln * bushy + .008
        bm = bmesh.new()
        col = bm.loops.layers.float_color.new("Color")
        rows, seg = [], 5
        for k in range(seg + 1):
            u = k / seg
            c = out * ln * u + Vector((0, 0, z + ln * (.10 * u - sag * 1.9 * u * u)))
            # Tırtıklı kenar: iğne demetleri
            w = half * (math.sin(math.pi * min(1, u * .82 + .16)) ** .8) * (1.22 if k % 2 else .78) * (0 if k == seg else 1)
            drop = Vector((0, 0, -w * .62))
            rows.append([bm.verts.new(c - across * w + drop - out * w * .25), bm.verts.new(c - across * w * .45 + Vector((0, 0, -w * .10))), bm.verts.new(c + Vector((0, 0, .006))), bm.verts.new(c + across * w * .45 + Vector((0, 0, -w * .10))), bm.verts.new(c + across * w + drop - out * w * .25)])
        green, load = lin("#2a4a38", rnd.uniform(.7, 1.2)), rnd.uniform(.55, 1)
        for k in range(seg):
            for q in range(4):
                f = bm.faces.new((rows[k][q], rows[k + 1][q], rows[k + 1][q + 1], rows[k][q + 1]))
                for lp in f.loops:
                    r = rows[k] if lp.vert in rows[k] else rows[k + 1]
                    m = r.index(lp.vert)
                    s = (0, .86, 1, .86, 0)[m] * load * min(1, .35 + 1.1 * (rows.index(r) / seg))
                    lp[col] = tuple(x * (1 - s) + y * s for x, y in zip(green, (.80, .87, .96, 1)))
        add(name, "outside", None, bm, uv=False)


def forest():
    for i, (wide, bushy) in enumerate(((.27, .24), (.23, .27), (.31, .21))):
        near_tree(f"agac{i}", wide, bushy)
    far_tree("agac3", 9, .26)
    far_tree("agac4", 7, .21)
    fixed = [(11.2, -4.6, 6.8), (13.5, 9.8, 7.8), (10.4, 7.6, 5.6), (-4.4, -11.5, 6.8), (4.6, -12.5, 7.4), (6.8, -9.4, 5)]
    spots = [(x, y, s) for x, y, s in fixed]
    tries = 0
    while len(spots) < 330 and tries < 20000:
        tries += 1
        r, a = 8.5 + 50 * rnd.random() ** .75, rnd.uniform(0, 2 * math.pi)
        x, y, s = r * math.cos(a), r * math.sin(a), rnd.uniform(4.2, 8.6)
        # Ön ve sol duvarda pencere yok: orası seyrek kalır
        if (y > 14 and abs(x) < y * .7) or x < -26 and y > 6:
            continue
        if on_path(x, y) < 1.9 or pond(x, y) < 1.35 or any(math.hypot(x - hx, y - hy) < 5.5 for hx, hy, _ in HOMES):
            continue
        # Pencereden komşu eve bakış açık kalsın
        if 0 < x < 22 and abs(y - (1.5 - x * .36)) < 1.6 + x * .07:
            continue
        if any(math.hypot(x - q[0], y - q[1]) < (q[2] + s) * .17 for q in spots):
            continue
        spots.append((x, y, s))
    for i, (x, y, s) in enumerate(spots):
        trees.append([i % 3 if math.hypot(x, y) < 30 else 3 + i % 2, round(x, 2), round(y, 2), round(height(x, y) - .05, 2), round(s, 2), round(rnd.uniform(0, 6.28), 2)])


def home(hx, hy, turn):
    M = at(hx, hy, .55, rz=turn)
    for i in range(9):
        for s in (-1, 1):
            add("dis", "outside", vary("#6b4a30", .15), tube([(-2.7, s * 2, .16 + i * .3), (2.7, s * 2, .16 + i * .3)], .165, 8), M, uv=False)
            add("dis", "outside", vary("#6b4a30", .15), tube([(s * 2.6, -2.1, .16 + i * .3), (s * 2.6, 2.1, .16 + i * .3)], .165, 8), M, uv=False)
    for s in (-1, 1):
        bm = bmesh.new()
        vs = [bm.verts.new((s * 2.6, y, z)) for y, z in ((-2.1, 2.7), (2.1, 2.7), (0, 4.5))]
        bm.faces.new(vs)
        bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.1)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        add("dis", "outside", "#5d3f28", bm, M, uv=False, smooth=False)
        board("dis", (6.3, 3.0, .22), M @ at(0, s * 1.25, 3.62, rx=-s * 40.6), (.82, .89, .98, 1), mat="outside", bevel=.09, seg=3)
        board("dis", (6.2, 2.95, .1), M @ at(0, s * 1.25, 3.47, rx=-s * 40.6), "#3a2a1c", mat="outside", bevel=0)
    board("dis", (.6, .6, 2.2), M @ at(1.5, .7, 4.4), "#6f665d", mat="outside", bevel=.03)
    board("dis", (.7, .7, .14), M @ at(1.5, .7, 5.55), (.82, .89, .98, 1), mat="outside", bevel=.05)
    smoke.append(tuple(M @ Vector((1.5, .7, 5.7))))
    for x in (-1.5, 1.5):
        board("dis", (.95, .05, .95), M @ at(x, -2.2, 1.6), "#ffb45c", mat="glow", bevel=0, by=0)
        board("dis", (.05, .09, 1), M @ at(x, -2.22, 1.6), "#3a2a1c", mat="outside", bevel=0)
        board("dis", (1, .09, .05), M @ at(x, -2.22, 1.6), "#3a2a1c", mat="outside", bevel=0)
        glows.append((*(M @ Vector((x, -3.1, 1.2))), 1.3))
    board("dis", (.95, .08, 1.9), M @ at(0, -2.18, 1.0), "#4a2a18", mat="outside", bevel=.02)


def lantern(x, y, h=1.35):
    z = height(x, y)
    add("dis", "outside", "#3a2a1e", tube([(x, y, z - .2), (x, y, z + h)], .045, 8), uv=False)
    add("dis", "outside", "#3a2a1e", tube([(x, y, z + h - .08), (x + .3, y, z + h)], .025, 6), uv=False)
    q = (x + .3, y, z + h - .32)
    add("dis", "glow", "#ffb552", lathe([(0, 0), (.055, 0), (.055, .17), (0, .17)], 10), at(*q))
    add("dis", "outside", "#241c16", lathe([(.1, .17), (.02, .27), (0, .27)], 10), at(*q))
    add("dis", "outside", (.82, .89, .98, 1), lathe([(.1, .185), (.06, .245), (0, .285)], 10), at(*q))
    for k in range(4):
        a = k * math.pi / 2 + .78
        add("dis", "outside", "#241c16", tube([(q[0] + .07 * math.cos(a), q[1] + .07 * math.sin(a), q[2] - .01), (q[0] + .07 * math.cos(a), q[1] + .07 * math.sin(a), q[2] + .18)], .008, 4), uv=False)
    glows.append((q[0], q[1], q[2] + .1, 1))


def snowman():
    x, y = 10.4, .7
    M = at(x, y, height(x, y) - .05, rz=-82)  # yüzü pencereye
    snow = (.86, .92, 1, 1)
    for z, r in ((.40, .46), (1.02, .33), (1.50, .23)):
        ball = lathe([(r * math.sin(k * math.pi / 16), -r * .94 * math.cos(k * math.pi / 16)) for k in range(17)], 28)
        add("dis", "outside", snow, ball, M @ at(0, 0, z), uv=False)
    add("dis", "outside", "#d9702a", tube([(0, -.20, 1.5), (.01, -.46, 1.47)], [.035, .004], 8), M, uv=False)
    for s in (-1, 1):
        add("dis", "outside", "#0c0a09", lathe([(0, -.024), (.026, 0), (0, .024)], 8), M @ at(s * .08, -.205, 1.58))
        add("dis", "outside", "#3b2718", tube([(s * .28, 0, 1.1), (s * .55, -.06, 1.32), (s * .74, -.05, 1.46)], [.02, .015, .008], 6), M, uv=False)
        add("dis", "outside", "#3b2718", tube([(s * .55, -.06, 1.32), (s * .68, -.12, 1.33)], [.012, .005], 5), M, uv=False)
    for z in (.92, 1.08):
        add("dis", "outside", "#0c0a09", lathe([(0, -.024), (.026, 0), (0, .024)], 8), M @ at(0, -.325, z))
    for k in range(5):
        a = (k - 2) * .3
        add("dis", "outside", "#0c0a09", lathe([(0, -.014), (.015, 0), (0, .014)], 7), M @ at(math.sin(a) * .1, -.212, 1.44 - math.cos(a) * .035))
    ring = [(.235 * math.cos(a), .235 * math.sin(a), 1.30 + .012 * math.sin(a * 3)) for a in [k * math.pi / 12 for k in range(25)]]
    add("dis", "outside", "#a82a1e", tube(ring, .05, 8, False), M, uv=False)
    add("dis", "outside", "#a82a1e", tube([(.12, -.23, 1.29), (.15, -.34, 1.1), (.16, -.37, .86)], [.05, .055, .06], 8), M, uv=False)
    add("dis", "outside", "#1c1714", lathe([(0, 0), (.28, 0), (.28, .025), (.165, .03), (.155, .27), (0, .275)], 24), M @ at(0, .02, 1.68, rx=6))
    add("dis", "outside", "#a82a1e", lathe([(.168, .035), (.166, .085)], 24), M @ at(0, .02, 1.68, rx=6))
    # Yanında kızak
    S = at(9.4, 2.3, height(9.4, 2.3) + .02, rz=28)
    for s in (-1, 1):
        add("dis", "outside", "#8a2f20", tube([(-.62, s * .2, .03), (.5, s * .2, .03), (.68, s * .2, .1), (.72, s * .2, .24)], .018, 6), S, uv=False)
        for q in (-.35, .3):
            add("dis", "outside", "#6b4a30", tube([(q, s * .2, .03), (q, s * .17, .2)], .014, 6), S, uv=False)
    for k in range(4):
        board("dis", (1.05, .085, .02), S @ at(-.05, -.15 + k * .1, .21), "#a8713f", mat="outside", bevel=.006)


def yard():
    for hx, hy, t in HOMES:
        home(hx, hy, t)
    for i, y in enumerate((-7.4, -12.5, -18, -24, -30)):
        lantern(path_x(y) + (1.05 if i % 2 else -1.25), y)
    lantern(9.2, 3.9, 1.5)
    lantern(18.5, -3.9)
    # Çit
    pts = [(7.6 + i * 1.5, -5.4 - i * .28) for i in range(7)]
    for i, (x, y) in enumerate(pts):
        z = height(x, y)
        add("dis", "outside", vary("#5a4130"), tube([(x, y, z - .2), (x, y, z + .95)], .055, 7), uv=False)
        add("dis", "outside", (.82, .89, .98, 1), lathe([(0, 0), (.075, .0), (.06, .05), (0, .075)], 10), at(x, y, z + .95))
        if i:
            px, py = pts[i - 1]
            pz = height(px, py)
            for h in (.42, .78):
                add("dis", "outside", vary("#5a4130"), tube([(px, py, pz + h), (x, y, z + h)], .036, 6), uv=False)
                add("dis", "outside", (.82, .89, .98, 1), tube([(px, py, pz + h + .035), (x, y, z + h + .035)], .026, 5), uv=False)


PARTS = (forest, ground, mountains, yard, snowman)
