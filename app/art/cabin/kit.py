"""Küçük modelleme takımı: parçalar grup ve malzemeye göre tek ağda toplanır (az çizim çağrısı), doku koordinatı metredir."""
import math
import random
from collections import OrderedDict

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

# Bir doku karosunun metre olarak boyu (damar yönü, enine).
TILE = {"wood": (1.4, .7), "stone": (.9, .9), "fabric": (.25, .25), "knit": (.25, .25)}
parts = OrderedDict()
rnd = random.Random(7)


def lin(hexa, k=1.0):
    c = [int(hexa[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(((v / 12.92) if v <= .04045 else ((v + .055) / 1.055) ** 2.4) * k for v in c) + (1.0,)


def vary(hexa, by=.12):
    return lin(hexa, 1 + rnd.uniform(-by, by))


def at(x=0, y=0, z=0, rx=0, ry=0, rz=0):
    return Matrix.Translation((x, y, z)) @ Euler([math.radians(a) for a in (rx, ry, rz)]).to_matrix().to_4x4()


def uv_layer(bm):
    return bm.loops.layers.uv.get("UVMap") or bm.loops.layers.uv.new("UVMap")


def box_uv(bm, mat, grain):
    """Yüzün baktığı yöne göre düz izdüşüm; `grain` damarın gittiği yerel eksen."""
    uv = uv_layer(bm)
    tu, tv = TILE.get(mat, (1, 1))
    ou, ov = rnd.random(), rnd.random()
    for f in bm.faces:
        n = [abs(c) for c in f.normal]
        axis = n.index(max(n))
        rest = [a for a in range(3) if a != axis]
        if rest[1] == grain:
            rest.reverse()
        for lp in f.loops:
            lp[uv].uv = (lp.vert.co[rest[0]] / tu + ou, lp.vert.co[rest[1]] / tv + ov)


def add(group, mat, tint, bm, m=None, uv=True, grain=0, smooth=True):
    bm.normal_update()
    if uv:
        box_uv(bm, mat, grain)
    col = bm.loops.layers.float_color.new("Color") if not bm.loops.layers.float_color else bm.loops.layers.float_color[0]
    c = lin(tint) if isinstance(tint, str) else tint
    if c is not None:
        for f in bm.faces:
            for lp in f.loops:
                lp[col] = c
    for f in bm.faces:
        f.smooth = smooth
    if m is not None:
        bm.transform(m)
    me = bpy.data.meshes.new("tmp")
    bm.to_mesh(me)
    bm.free()
    key = (group, mat)
    if key not in parts:
        t = bmesh.new()
        t.loops.layers.uv.new("UVMap")
        t.loops.layers.float_color.new("Color")
        parts[key] = t
    parts[key].from_mesh(me)
    bpy.data.meshes.remove(me)


def cube(sx, sy, sz, bevel=.006, seg=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((sx, sy, sz, 1)))
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(sx, sy, sz) * .45), segments=seg, profile=.6, affect="EDGES")
    return bm


def board(group, size, m, tint, mat="wood", bevel=.006, seg=2, by=.12):
    size = [max(s, .001) for s in size]
    add(group, mat, vary(tint, by) if isinstance(tint, str) else tint, cube(*size, bevel=bevel, seg=seg), m, grain=size.index(max(size)))


def tube(points, radius, sides=10, caps=True):
    """Noktalar boyunca boru; yarıçap sayı ya da nokta başına liste."""
    bm = bmesh.new()
    uv = uv_layer(bm)
    pts = [Vector(p) for p in points]
    rad = radius if isinstance(radius, (list, tuple)) else [radius] * len(pts)
    rings, length, along = [], 0, []
    ref = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if abs(d.dot(ref)) > .95:
            ref = Vector((1, 0, 0))
        a = d.cross(ref).normalized()
        b = d.cross(a)
        rings.append([bm.verts.new(p + (a * math.cos(2 * math.pi * k / sides) + b * math.sin(2 * math.pi * k / sides)) * rad[i]) for k in range(sides)])
        if i:
            length += (p - pts[i - 1]).length
        along.append(length)
    girth = 2 * math.pi * max(rad)
    ou, ov = rnd.random(), rnd.random()
    for i in range(len(pts) - 1):
        for k in range(sides):
            f = bm.faces.new((rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][(k + 1) % sides], rings[i + 1][k]))
            for lp, (u, v) in zip(f.loops, [(along[i], k), (along[i], k + 1), (along[i + 1], k + 1), (along[i + 1], k)]):
                lp[uv].uv = (u / 1.4 + ou, v / sides * girth / .7 + ov)
    if caps:
        for ring in (rings[0], rings[-1][::-1]):
            f = bm.faces.new(ring)
            for lp in f.loops:
                lp[uv].uv = (lp.vert.co.y / 1.4 + ou, lp.vert.co.z / .7 + ov)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def lathe(profile, sides=24):
    """[(yarıçap, z), ...] döndürülür."""
    bm = bmesh.new()
    uv = uv_layer(bm)
    rings = [[bm.verts.new((max(r, .0004) * math.cos(2 * math.pi * k / sides), max(r, .0004) * math.sin(2 * math.pi * k / sides), z)) for k in range(sides)] for r, z in profile]
    for i in range(len(rings) - 1):
        for k in range(sides):
            f = bm.faces.new((rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][(k + 1) % sides], rings[i + 1][k]))
            for lp, (u, v) in zip(f.loops, [(k, i), (k + 1, i), (k + 1, i + 1), (k, i + 1)]):
                lp[uv].uv = (u / sides * 3, v / len(rings) * 1.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def grid_cube(n):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=n, use_grid_fill=True)
    return bm


def cushion(group, size, m, tint, mat="fabric", round_=6, puff=.18, wrinkle=.006, n=7):
    """Yumuşak minder: köşeleri yuvarlak, ortası şişkin, hafif kırışık."""
    bm = grid_cube(n)
    seed = rnd.random() * 50
    h = [s / 2 for s in size]
    thin = h.index(min(h))
    for v in bm.verts:
        p = v.co.copy()
        big = max(abs(c) for c in p)
        k = (sum(abs(c) ** round_ for c in p)) ** (1 / round_)
        q = p * (big / k) if k else p
        wide = [q[a] for a in range(3) if a != thin]
        q[thin] *= 1 + puff * (1 - wide[0] ** 2) * (1 - wide[1] ** 2) - puff * .35
        co = Vector((q[0] * h[0], q[1] * h[1], q[2] * h[2]))
        w = noise.noise(co * 7 + Vector((seed, 0, 0))) + .5 * noise.noise(co * 17 + Vector((0, seed, 0)))
        v.co = co + p.normalized() * w * wrinkle
    add(group, mat, vary(tint, .05), bm, m)


def pillow(group, w, h, t, m, tint, mat="fabric"):
    bm = grid_cube(9)
    seed = rnd.random() * 50
    for v in bm.verts:
        x, y, z = v.co
        edge = max(0, (1 - x ** 4) * (1 - y ** 4)) ** .5
        pull = 1 - .07 * (1 - abs(x * y)) * max(abs(x), abs(y)) ** 3
        co = Vector((x * w / 2 * pull, y * h / 2 * pull, z * (t / 2 * edge + .004)))
        co.z += .012 * noise.noise(co * 9 + Vector((seed, 0, 0))) * edge
        v.co = co
    add(group, mat, vary(tint, .05), bm, m)


def rock(group, size, m, tint, mat="stone", n=3, rough=.10):
    bm = grid_cube(n)
    seed = Vector((rnd.random() * 90, rnd.random() * 90, 0))
    for v in bm.verts:
        p = v.co.copy()
        big = max(abs(c) for c in p)
        k = sum(abs(c) ** 5 for c in p) ** .2
        q = p * (big / k) if k else p
        q *= 1 + rough * noise.noise(q * 1.1 + seed) + rough * .5 * noise.noise(q * 2.7 + seed)
        v.co = Vector((q.x * size[0] / 2, q.y * size[1] / 2, q.z * size[2] / 2))
    add(group, mat, vary(tint, .22), bm, m)


def plain_plane(w, h):
    """xy düzleminde, uv 0-1."""
    bm = bmesh.new()
    uv = uv_layer(bm)
    vs = [bm.verts.new((x * w / 2, y * h / 2, 0)) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    f = bm.faces.new(vs)
    for lp, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        lp[uv].uv = c
    return bm
