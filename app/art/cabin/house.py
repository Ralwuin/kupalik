"""Ormandaki üçgen ev: gövde burada örülür, eşyalar Poly Haven'dan (CC0) gelir.
Sırası: python art/cabin/fetch.py (modelleri %USERPROFILE%/.kupalik/modeller altına indirir)
Bak:    blender --background --factory-startup --python art/cabin/house.py -- bak <çıktı klasörü> <görünüm,görünüm> [süre sn]
Pişir:  blender --background --factory-startup --python art/cabin/house.py -- pisir [taslak|kuru], ardından python art/cabin/textures.py
Eksenler: x sağa, y arka duvardaki kitaplığa, z yukarı; ölçüler metre."""
import math
import random
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

PH = Path.home() / ".kupalik/modeller"
MODE, *REST = sys.argv[sys.argv.index("--") + 1:]
LOOKING = MODE == "bak"
OUT, VIEWS, LIMIT = (REST[0], REST[1], float(REST[2]) if len(REST) > 2 else 20) if LOOKING else ("", "", 0)
rnd = random.Random(4)

W, H, F, B = 5.7, 10.2, -7.5, 7.5  # yarı en, mahya, ön cam, arka duvar
LOFT, LY = 3.05, 2.9  # asma katın zemini ve salona bakan kenarı
SX, SY = (1.75, 2.75), (-1.35, LY)  # merdiven
FX, FY = -3.65, -2.3  # ocak
ANG, SLOPE = math.atan2(H, W), math.hypot(W, H)
DECK, YARD = -.05, -.22  # veranda ve bir basamak altındaki toprak
CAMP = (.9, F - 10.7)  # kamp ateşi
CLEAR = (.9, F - 10.6, 5.6, 4.6)  # ateşin çevresindeki açıklık: orta ve yarı enler

bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene


def half(z):
    """Bu yükseklikte evin yarı eni."""
    return W * (1 - z / H)


def turn(deg, axis="Z"):
    return Matrix.Rotation(math.radians(deg), 4, axis)


# ---------------------------------------------------------------- malzeme
def shader(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree
    return m, n, next(x for x in n.nodes if x.type == "BSDF_PRINCIPLED")


def tinted(n, b, src):
    """Köşe rengiyle çarpar: her tahta biraz farklı olsun."""
    mix, c = n.nodes.new("ShaderNodeMix"), n.nodes.new("ShaderNodeVertexColor")
    mix.data_type, mix.blend_type, c.layer_name = "RGBA", "MULTIPLY", "Color"
    mix.inputs[0].default_value = 1
    if isinstance(src, tuple):
        mix.inputs[6].default_value = (*src, 1)
    else:
        n.links.new(src, mix.inputs[6])
    n.links.new(c.outputs[0], mix.inputs[7])
    n.links.new(mix.outputs[2], b.inputs["Base Color"])


SIZE = {}  # malzeme -> dokunun gerçek boyu
LOOKS = {}  # malzeme -> uygulamadaki görünüşü


def scan(name, asset, size, rough=(.6, .95), bump=1.0, spec=.3):
    """Poly Haven dokusu. `size`: dokunun gerçek boyu; `rough`: pürüz aralığı, içeride hiçbir şey parlamasın."""
    m, n, b = shader(name)
    find = lambda *k: next(p for p in sorted((PH / asset / "textures").iterdir()) if any(x in p.name for x in k))  # noqa: E731
    uv = n.nodes.new("ShaderNodeUVMap")
    uv.uv_map = "UVMap"
    SIZE[name], LOOKS[name] = size, dict(key=asset, rough=rough, bump=bump)

    def image(p, data=False):
        i = n.nodes.new("ShaderNodeTexImage")
        i.image = bpy.data.images.load(str(p), check_existing=True)
        if data:
            i.image.colorspace_settings.name = "Non-Color"
        n.links.new(uv.outputs[0], i.inputs[0])
        return i.outputs[0]
    tinted(n, b, image(find("_diff_", "_albedo_")))
    arm = find("_arm_", "_rough_")
    r = image(arm, True)
    if "_arm_" in arm.name:
        s = n.nodes.new("ShaderNodeSeparateColor")
        n.links.new(r, s.inputs[0])
        r = s.outputs[1]
    k = n.nodes.new("ShaderNodeMapRange")
    k.inputs[3].default_value, k.inputs[4].default_value = rough
    n.links.new(r, k.inputs[0])
    n.links.new(k.outputs[0], b.inputs["Roughness"])
    nm = n.nodes.new("ShaderNodeNormalMap")
    nm.inputs[0].default_value = bump
    n.links.new(image(find("_nor_"), True), nm.inputs[1])
    n.links.new(nm.outputs[0], b.inputs["Normal"])
    b.inputs["Specular IOR Level"].default_value = spec
    return m


def plain(name, col, rough=.7, emit=0, spec=.3):
    m, n, b = shader(name)
    LOOKS[name] = dict(color=col, rough=rough)
    tinted(n, b, col)
    b.inputs["Roughness"].default_value, b.inputs["Specular IOR Level"].default_value = rough, spec
    if emit:
        b.inputs["Emission Color"].default_value, b.inputs["Emission Strength"].default_value = (*col, 1), emit
    return m


def flame_shader():
    """Alev: ortası dolu, kenarı saydam."""
    m = bpy.data.materials.new("flame")
    m.use_nodes = True
    n = m.node_tree
    n.nodes.clear()
    o, e, t, x, l = (n.nodes.new("ShaderNode" + k) for k in ("OutputMaterial", "Emission", "BsdfTransparent", "MixShader", "LayerWeight"))
    e.inputs[0].default_value, e.inputs[1].default_value, l.inputs[0].default_value = (1, .36, .08, 1), 3.4, .62
    n.links.new(l.outputs[1], x.inputs[0])
    n.links.new(e.outputs[0], x.inputs[1])
    n.links.new(t.outputs[0], x.inputs[2])
    n.links.new(x.outputs[0], o.inputs[0])
    return m


def glass_shader():
    """Pencere: saydam, üstünde yağmur damlaları."""
    m = bpy.data.materials.new("glass")
    m.use_nodes = True
    n = m.node_tree
    n.nodes.clear()
    o, t, g, x, y, r, tc, v, mr, bu = (n.nodes.new("ShaderNode" + k) for k in ("OutputMaterial", "BsdfTransparent", "BsdfGlossy", "MixShader", "MixShader", "BsdfRefraction", "TexCoord", "TexVoronoi", "MapRange", "Bump"))
    g.inputs[1].default_value, x.inputs[0].default_value = .03, 0
    v.inputs["Scale"].default_value = 26
    mr.inputs[1].default_value, mr.inputs[2].default_value, mr.inputs[3].default_value, mr.inputs[4].default_value = .10, .24, 1, 0
    bu.inputs["Distance"].default_value, r.inputs["Roughness"].default_value, r.inputs["IOR"].default_value = .012, .05, 1.2
    n.links.new(tc.outputs["Object"], v.inputs[0])
    n.links.new(v.outputs[0], mr.inputs[0])
    n.links.new(mr.outputs[0], bu.inputs["Height"])
    n.links.new(bu.outputs[0], r.inputs["Normal"])
    n.links.new(t.outputs[0], x.inputs[1])
    n.links.new(g.outputs[0], x.inputs[2])
    n.links.new(mr.outputs[0], y.inputs[0])
    n.links.new(x.outputs[0], y.inputs[1])
    n.links.new(r.outputs[0], y.inputs[2])
    n.links.new(y.outputs[0], o.inputs[0])
    return m


MAT = dict(
    oak=scan("oak", "oak_wood_planks", 1.2, (.62, .95)), floor=scan("floor", "oak_wood_planks", 1.2, (.5, .85)),
    deck=scan("deck", "wood_floor_deck", 1.8, (.12, .62), spec=.5), wall=scan("wall", "black_painted_planks", 1.6, (.55, .9)),
    stone=scan("stone", "rustic_stone_wall_02", 1.5, (.75, 1), 1.4), slate=scan("slate", "roof_slates_02", 3, (.25, .7)),
    ground=scan("ground", "forest_floor", 2.14, (.35, .9)), bark=scan("bark", "pine_bark", 1.2, (.8, 1)),
    steel=plain("steel", (.018, .018, .019), .55), case=plain("case", (1, 1, 1), .62), wool=plain("wool", (1, 1, 1), 1, spec=.1),
    ember=plain("ember", (1, 1, 1), 1, spec=0), wax=plain("wax", (.75, .62, .42), .6), wick=plain("wick", (1, .5, .16), 1, 9), flame=flame_shader(), glass=glass_shader())
OAK, WALNUT, FLOOR, WET = (.74, .67, .58), (.34, .27, .22), (.46, .38, .31), (.36, .34, .34)

# ---------------------------------------------------------------- geometri
mesh = {}  # (malzeme, harita) -> ağ

# Işık haritasında yeri belli büyük yüzeyler: sol, alt, genişlik, boy (36 x 22,5 m'lik sayfada) ve ölçek
SHEET = (36, 22.5)
CHARTS = dict(sol=(.2, .2, 1), sag=(12.3, .2, 1), zemin=(24.4, .2, 1), kat=(.2, 15.6, 1), tavan=(8.6, 15.6, 1), deck=(17, 15.6, 1), hali1=(30.1, 15.6, 1), hali2=(33, 15.6, 1), hali3=(33, 17.3, 1),
              dam1=(30.1, 19.5, 1 / 6), dam2=(32.3, 19.5, 1 / 6), arka=(.2, 20.4, .2))
CORNER = {}  # halıların sol alt köşesi


def chart(name, p):
    """Dünyadaki noktanın ışık haritasındaki yeri."""
    if name == "kitap":
        return (p.x + W) / (2 * W), p.z / H
    if name == "bas":  # şöminenin üstündeki kapak, kitaplık haritasının boş köşesinde
        return .01 + (FY + .2 - p.y) / .4 * .05, .93 + (p.z - 1.85) / .6 * .06
    u0, v0, k = CHARTS[name]
    if name in ("sol", "sag", "dam1", "dam2"):
        q = (W - (1 if name in ("sag", "dam2") else -1) * p.x) * math.cos(ANG) + p.z * math.sin(ANG) + .15, p.y - F
        if "dam" in name:
            q = q[0] + .6, q[1] + 2
    elif name == "arka":
        q = p.x + W, p.z
    elif name == "deck":
        q = p.x + 6.4, p.y - F + 6.6
    elif name in ("kat", "tavan"):
        q = p.x + 4.1, p.y - LY
    elif name == "zemin":
        q = p.x + W, p.y - F
    else:
        q = p.x - CORNER[name][0], p.y - CORNER[name][1]
    return (u0 + q[0] * k) / SHEET[0], (v0 + q[1] * k) / SHEET[1]


def put(m, t, mx, tint=(1, 1, 1), by=0.0, smooth=False, tidy=False, on=None, cull=None):
    """Parçayı malzemenin ağına ekler; doku en uzun kenar boyunca akar. `tidy`: doku kaydırılmaz.
    `on`: ışık haritasındaki yeri belliyse adı; `cull`: bu yöne bakan, hiç görünmeyen yüzler atılır."""
    if (m, on) not in mesh:
        b = mesh[m, on] = bmesh.new()
        b.loops.layers.uv.new("UVMap")
        b.loops.layers.float_color.new("Color")
        if on:
            b.loops.layers.uv.new("Light")
    b = mesh[m, on]
    uv, col, lay = b.loops.layers.uv["UVMap"], b.loops.layers.float_color["Color"], b.loops.layers.uv.get("Light")
    k, size = 1 + rnd.uniform(-by, by), SIZE.get(m, 1)
    off = (0, 0) if tidy else (rnd.random(), rnd.random())
    dims = [max(v.co[i] for v in t.verts) - min(v.co[i] for v in t.verts) for i in range(3)]
    long, turned = dims.index(max(dims)), mx.to_3x3()
    vs = {}
    for f in t.faces:
        if cull and (turned @ f.normal).dot(cull) > .7:
            continue
        nf = b.faces.new([vs.get(v) or vs.setdefault(v, b.verts.new(mx @ v.co)) for v in f.verts])
        nf.smooth = smooth
        d = max(range(3), key=lambda i: abs(f.normal[i]))
        p, q = [i for i in range(3) if i != d]
        if long == q and not tidy and m != "stone":
            p, q = q, p
        for a, s in zip(nf.loops, f.loops):
            a[uv].uv = (s.vert.co[p] / size + off[0], s.vert.co[q] / size + off[1])
            a[col] = (tint[0] * k, tint[1] * k, tint[2] * k, 1)
            if on:
                a[lay].uv = chart(on, a.vert.co)
    t.free()


def box(m, size, at, rot=None, tint=(1, 1, 1), by=0.0, bev=.006, seg=1, **kw):
    t = bmesh.new()
    bmesh.ops.create_cube(t, size=1)
    bmesh.ops.scale(t, vec=size, verts=t.verts)
    if bev and min(size) > bev * 2.5:
        bmesh.ops.bevel(t, geom=t.edges[:], offset=bev, segments=seg, affect="EDGES")
        t.normal_update()
    put(m, t, Matrix.Translation(at) @ (rot or Matrix()), tint, by, **kw)


def beam(m, p, q, w, h, tint=(1, 1, 1), by=.08):
    p, q = Vector(p), Vector(q)
    d = q - p
    box(m, (d.length, w, h), (p + q) / 2, d.to_track_quat("X", "Z").to_matrix().to_4x4(), tint, by)


def cyl(m, r, h, at, r2=None, n=16, rot=None, tint=(1, 1, 1), smooth=True):
    t = bmesh.new()
    bmesh.ops.create_cone(t, cap_ends=True, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=h)
    put(m, t, Matrix.Translation(at) @ (rot or Matrix()), tint, smooth=smooth)


def flame(at, h, r):
    """Damla biçimli tek alev dili."""
    t = bmesh.new()
    bmesh.ops.create_uvsphere(t, u_segments=14, v_segments=12, radius=1)
    bend = rnd.uniform(-.4, .4)
    for v in t.verts:
        k = (v.co.z + 1) / 2
        w = r * (1 - k) ** .55 * 1.35
        v.co = Vector((v.co.x * w + bend * r * k * k * 2.4, v.co.y * w, k * h))
    put("flame", t, Matrix.Translation(at) @ turn(rnd.random() * 360), smooth=True)


def triangle(m, y, grow=1.0, tint=(1, 1, 1), **kw):
    t = bmesh.new()
    t.faces.new([t.verts.new(p) for p in ((-W * grow, 0, 0), (W * grow, 0, 0), (0, 0, H * grow))])
    t.normal_update()
    put(m, t, Matrix.Translation((0, y, 0)), tint, tidy=True, **kw)


lamps, flames = [], []  # uygulamaya giden ışık noktaları ve alevler
solids, spots = [], []
DOWN, UP = Vector((0, 0, -1)), Vector((0, 0, 1))


def lamp(at, watt, r=.05, col=(1, .71, .46)):
    lamps.append((*at, watt))
    d = bpy.data.lights.new("lamp", "POINT")
    d.energy, d.color, d.shadow_soft_size = watt, col, r
    o = bpy.data.objects.new("lamp", d)
    o.location = at
    sc.collection.objects.link(o)


def planks(m, x0, x1, y0, y1, z, w, tint, by=.16, on=None):
    """y boyunca uzanan, boyları farklı tahtalar."""
    x = x0
    while x < x1 - .02:
        ww, y = min(w, x1 - x), y0
        while y < y1 - .01:
            e = min(y1, y + rnd.uniform(1.8, 3.4))
            e = y1 if y1 - e < .5 else e
            box(m, (ww - .004, e - y - .004, .03), (x + ww / 2, (y + e) / 2, z - .015), None, tint, by, .003, on=on, cull=DOWN)
            y = e
        x += w


# ---------------------------------------------------------------- hazır model
_kept, _base = {}, {}
# Uygulamada sık örülü parçalar seyreltilir: kalan oran
THIN = dict(Lantern_01=.08, wooden_lantern_01=.35, potted_plant_01_leaves=.2, potted_plant_01_pebbles=.05, potted_plant_01_pot=.12, potted_plant_02_dirt=.06, potted_plant_02_pot=.4, potted_plant_04=.5, chess_set=.09,
            gaming_console=.12, horse_statue_01=.15, rubber_boots=.2, wicker_basket_02=.6, tree_stump_01=.12, book_encyclopedia_set_01=.14, tea_set_01=.5, cassette_player=.7, wine_barrel_01=.5, rock_moss_set_01=.25,
            fern_02=.8, Ukulele_01=.6, Rockingchair_01=.8, vintage_suitcase=.5, throw_pillows_01=.6)


def clear(m):
    """Hazır modellerin camı donuk geliyor (dokusunda saydamlık yok): saat kadranı ve mumlar görünsün."""
    n = m.node_tree
    n.nodes.clear()
    o, t, g, x = (n.nodes.new("ShaderNode" + k) for k in ("OutputMaterial", "BsdfTransparent", "BsdfGlossy", "MixShader"))
    g.inputs[1].default_value, x.inputs[0].default_value = .12, .03
    n.links.new(t.outputs[0], x.inputs[1])
    n.links.new(g.outputs[0], x.inputs[2])
    n.links.new(x.outputs[0], o.inputs[0])


def split(o):
    """Ağı malzemelerine ayırır: uygulamada her parçanın tek malzemesi olur. Cam ve alev orada ayrıca yapılır."""
    out = []
    for i, m in enumerate(o.data.materials):
        if m.name.endswith(("_glass", "_flame")):
            continue
        b = bmesh.new()
        b.from_mesh(o.data)
        bmesh.ops.delete(b, geom=[f for f in b.faces if f.material_index != i], context="FACES")
        for f in b.faces:
            f.material_index = 0
        d = bpy.data.meshes.new(o.data.name)
        b.to_mesh(d)
        b.free()
        d.materials.append(m)
        k = next((v for p, v in THIN.items() if o.name.startswith(p)), 1)
        if k < 1:
            q = bpy.data.objects.new("seyrelt", d)
            sc.collection.objects.link(q)
            q.modifiers.new("d", "DECIMATE").ratio = k
            d = bpy.data.meshes.new_from_object(q.evaluated_get(bpy.context.evaluated_depsgraph_get()))
            bpy.data.objects.remove(q)
        if len(d.polygons):
            out.append((o.name, d, o.matrix_world.copy()))
    return out


def load(name):
    if name in _kept:
        return
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(PH / name / f"{name}.gltf"))
    bpy.context.view_layer.update()
    new = [o for o in bpy.data.objects if o not in old]
    for m in {m for o in new if o.type == "MESH" for m in o.data.materials}:
        if m.name.split(".")[0].endswith("_glass"):
            clear(m)
    _kept[name] = [p for o in new if o.type == "MESH" for p in ([(o.name, o.data, o.matrix_world.copy())] if LOOKING else split(o))]
    for o in new:
        bpy.data.objects.remove(o)


def pick(name, only):
    load(name)
    parts = [p for p in _kept[name] if only is None or p[0].endswith(only)]
    if (name, only) not in _base:
        pts = [mx @ d.vertices[i].co for _, d, mx in parts for i in range(0, len(d.vertices), max(1, len(d.vertices) // 4000))]
        lo, hi = (Vector(f(p[i] for p in pts) for i in range(3)) for f in (min, max))
        _base[name, only] = Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)), lo, hi
    return parts, *_base[name, only]


def model(name, at, rz=0, k=1.0, only=None, rot=None, shadow=True):
    """Poly Haven modelini koyar. `only`: parça adının sonu. Yere basan eşya yürüyeni durdurur."""
    parts, base, lo, hi = pick(name, only)
    mx = Matrix.Translation(at) @ turn(rz) @ (rot or Matrix()) @ Matrix.Scale(k, 4) @ base
    for n, d, m in parts:
        o = bpy.data.objects.new(n, d if LOOKING else d.copy())
        o.matrix_world = mx @ m
        o.visible_shadow = shadow
        sc.collection.objects.link(o)
    pts = [mx @ Vector((x, y, z)) for x in (lo.x, hi.x) for y in (lo.y, hi.y) for z in (lo.z, hi.z)]
    a, b = ([f(p[i] for p in pts) for i in range(3)] for f in (min, max))
    if min(abs(a[2] - v) for v in (0, LOFT, DECK, YARD)) < .05 and b[2] - a[2] > .12:
        # Dönük eşyanın çevresine çizilen kutu ondan büyüktür: gerçek taban alanına küçültülür ki yolu kapamasın
        q = min(1, math.sqrt((hi.x - lo.x) * (hi.y - lo.y) * k * k / ((b[0] - a[0]) * (b[1] - a[1])))) if not rot else 1
        (cx, cy), (w, d) = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), ((b[0] - a[0]) / 2 * q, (b[1] - a[1]) / 2 * q)
        solids.append([cx - w, cx + w, cy - d, cy + d, a[2], b[2]])
    return mx


def lantern(x, y, z, big=False, k=1.0, watt=30):
    """Fener: içindeki mum yanar. Kafesi gölge yapmaz, ışığı lekesiz yayılır."""
    model("wooden_lantern_01" if big else "Lantern_01", (x, y, z), rnd.uniform(0, 360) if not big else rnd.choice((0, 25, -30)), k, shadow=False)
    c = z + .073 * k
    if big:
        cyl("wax", .032 * k, .11 * k, (x, y, z + .08 * k), n=20)
        c = z + .14 * k
    flames.append((x, y, c))
    if LOOKING:
        flame((x, y, c), .055 * k, .012 * k)
    lamp((x, y, z + .13 * k + .05), watt)


# ---------------------------------------------------------------- gövde
def shell():
    box("oak", (2 * W, B - F, .04), (0, 0, -.06), tint=WALNUT)
    planks("floor", -W, W, F, B, 0, .16, FLOOR, on="zemin")
    lx = half(LOFT) + .08
    planks("floor", -lx, lx, LY, B, LOFT, .16, FLOOR, on="kat")
    y = LY + .1
    x = -lx
    while x < lx:
        box("oak", (.178, B - LY, .02), (x + .09, (B + LY) / 2, LOFT - .05), tint=OAK, by=.1, on="tavan", cull=UP)
        x += .18
    while y < B:
        box("oak", (2 * lx, .12, .22), (0, y, LOFT - .17), tint=WALNUT, by=.06)
        y += 1.12
    for s in (-1, 1):
        rot = Matrix.Rotation(math.atan2(H, -s * W), 4, "Y").inverted()
        n = Vector((s * math.sin(ANG), 0, math.cos(ANG)))
        for i in range(int(SLOPE / .17) + 2):
            d, y = (i + .5) * .17 - .1, F
            while y < B:
                e = min(B, y + rnd.uniform(2.4, 4.6))
                e = B if B - e < .8 else e
                box("oak", (.167, e - y - .004, .022), (s * (W - d * math.cos(ANG) + .13), (y + e) / 2, d * math.sin(ANG) + .07), rot, OAK, .12, .003, on="sag" if s > 0 else "sol", cull=n)
                y = e
        # Süpürgelik: eğik duvarla döşemenin arasından dışarısı görünmesin
        box("oak", (.05, B - F, .14), (s * (W - .015), (F + B) / 2, .07), tint=WALNUT)
        for k in range(9):
            y = F + .12 + k * 1.84
            beam("oak", (s * (W - .06), y, -.02), (0, y, H - .1), .13, .24, WALNUT)
        c = Vector((s * W / 2, (F + B) / 2 - .75, H / 2)) + n * .2
        box("steel", (SLOPE + .75, B - F + 2.1, .1), c, rot, on="dam2" if s > 0 else "dam1")
        box("slate", (SLOPE + .8, B - F + 2.16, .05), c + n * .08, rot, (.20, .21, .23), tidy=True, on="dam2" if s > 0 else "dam1", cull=-n)
    box("oak", (.14, B - F, .3), (0, 0, H - .35), tint=WALNUT)
    for k in (1, 3):
        box("oak", (2 * half(5.9), .13, .22), (0, F + .12 + k * 1.84, 5.9), tint=WALNUT)
    triangle("oak", B + .02, 1.05, WALNUT, on="arka")


def front():
    """Ön cephe baştan başa cam; doğramalar siyah."""
    def bar(p, q, w=.1):
        beam("steel", p, q, w, w, by=0)
    z1, z2, z3 = 2.55, 4.7, 6.7
    for z, w in ((.04, .11), (z1, .16), (z2, .11), (z3, .11)):
        bar((-half(z), F, z), (half(z), F, z), w)
    for s in (-1, 1):
        bar((s * W, F, 0), (0, F, H), .2)
        bar((s * 1.95, F, 0), (s * 1.95, F, z3))
        bar((s * 3.85, F, 0), (s * 3.85, F, min(z1, H * (1 - 3.85 / W))))
        bar((s * .62, F, 0), (s * .62, F, z1))
    bar((0, F, z1), (0, F, H))
    # Dışa açılmış kapı kanadı
    a, b = Vector((.6, F - .04, 0)), Vector((1.12, F - 1.08, 0))
    for z in (.1, .85, 1.6, 2.4):
        beam("steel", a + Vector((0, 0, z)), b + Vector((0, 0, z)), .045, .07, by=0)
    for q in (0, .5, 1):
        p = a.lerp(b, q)
        beam("steel", p + Vector((0, 0, .06)), p + Vector((0, 0, 2.44)), .045, .06, by=0)
    for x0, x1 in ((-W, -.6), (.6, W)):
        solids.append([x0, x1, F - .08, F + .08, 0, 2.5])
    solids.append([.55, 1.2, F - 1.1, F, 0, 2.5])
    if not LOOKING:
        return
    t = bmesh.new()
    for ring in (((-W, 0), (-.62, 0), (-.62, z1), (-half(z1), z1)), ((.62, 0), (W, 0), (half(z1), z1), (.62, z1)), ((-half(z1), z1), (half(z1), z1), (0, H))):
        t.faces.new([t.verts.new((x, 0, z)) for x, z in ring])
    t.normal_update()
    put("glass", t, Matrix.Translation((0, F, 0)), tidy=True)
    t = bmesh.new()
    t.faces.new([t.verts.new(p) for p in (a + Vector((0, 0, .1)), b + Vector((0, 0, .1)), b + Vector((0, 0, 2.4)), a + Vector((0, 0, 2.4)))])
    t.normal_update()
    put("glass", t, Matrix())


def rail(p, q):
    p, q = Vector(p), Vector(q)
    up = Vector((0, 0, .98))
    beam("oak", p + up, q + up, .07, .045, WALNUT)
    beam("steel", p + Vector((0, 0, .1)), q + Vector((0, 0, .1)), .012, .03, by=0)
    n = max(1, int((q - p).length / .125))
    for i in range(n + 1):
        box("steel", (.014, .014, .9), p.lerp(q, i / n) + Vector((0, 0, .53)), bev=0)


def stairs():
    n = 16
    run = (SY[1] - SY[0]) / n
    for i in range(n):
        solids.append([*SX, SY[0] + i * run, SY[0] + (i + 1) * run, 0, i * LOFT / n + .02])
        box("oak", (SX[1] - SX[0], run + .05, .055), (sum(SX) / 2, SY[0] + (i + .5) * run, (i + 1) * LOFT / n - .028), tint=FLOOR, by=.07, bev=.01, seg=2)
    for x in SX:
        beam("steel", (x, SY[0] - .1, 0), (x, SY[1], LOFT - .1), .03, .2, by=0)
    rail((-half(LOFT) + .8, LY + .04, LOFT), (SX[0], LY + .04, LOFT))
    rail((SX[0], SY[0], .12), (SX[0], SY[1], LOFT))
    rail((SX[1], LY + .04, LOFT), (half(LOFT + 1) - .05, LY + .04, LOFT))


def hearth():
    """Serbest duran taş ocak: iki yanı ve bacası örme taş, alnı kalın kiriş."""
    grey = (.62, .60, .58)

    def block(size, at, bev=.008):
        box("stone", size, at, tint=grey, bev=bev)
    x = FX - .3
    solids.extend([[x - .55, x + 1.06, FY - 1.49, FY + 1.49, 0, .4], [x - .55, x + .5, FY - 1.2, FY + 1.2, 0, 9], [x - .15, x + .35, FY - 2.7, FY - 1.85, 0, .6]])
    box("stone", (1.55, 2.9, .34), (x + .25, FY, .17), tint=grey, bev=.03, seg=2)
    box("slate", (1.62, 2.98, .06), (x + .25, FY, .37), tint=(.30, .30, .31), bev=.012, seg=2)
    for s in (-1, 1):
        block((1.0, .62, 1.0), (x, FY + s * .86, .9))
    block((.2, 1.2, 1.0), (x - .4, FY, .9))
    block((1.0, 2.34, .5), (x, FY, 1.65))
    block((.84, 1.7, 9.2), (x - .06, FY, 6.4))
    box("steel", (.95, 1.12, .03), (x, FY, 1.385))
    soot = (.10, .09, .085)
    box("stone", (.02, 1.1, .98), (x - .29, FY, .9), tint=soot)
    for s in (-1, 1):
        box("stone", (.80, .02, .98), (x + .06, FY + s * .54, .9), tint=soot)
    cyl("steel", .17, .9, (x - .06, FY, 11.3))
    box("oak", (.44, 2.6, .15), (FX + .3, FY, 1.80), tint=WALNUT, bev=.02, seg=3)
    # Izgara ve odunlar
    for k in range(6):
        box("steel", (.5, .016, .016), (x + .12, FY - .4 + k * .16, .47))
    for at, a, b, r in (((x + .02, FY + .02, .55), 90, 3, .07), ((x + .2, FY - .04, .54), 90, -6, .06), ((x + .1, FY, .66), 84, 16, .055), ((x + .12, FY + .06, .74), 95, -24, .045)):
        cyl("bark", r, .72, at, r * .92, 14, turn(b) @ turn(a, "X"), (.5, .42, .36))
    for k in range(26):  # kor
        t = bmesh.new()
        bmesh.ops.create_icosphere(t, subdivisions=1, radius=rnd.uniform(.014, .032))
        put("ember", t, Matrix.Translation((x + .1 + rnd.uniform(-.13, .13), FY + rnd.uniform(-.34, .34), .475)), tuple(v * rnd.uniform(.3, 1) for v in (1, .24, .04)))
    for _ in range(17 if LOOKING else 0):
        q = rnd.uniform(-1, 1)
        flame((x + .1 + rnd.uniform(-.1, .1), FY + q * .3, .60), rnd.uniform(.22, .52) * (1.15 - abs(q) * .6), rnd.uniform(.035, .065))
    lamp((x + .42, FY, .85), 190, .28, (1, .60, .33))
    # Yedek odun istifi
    for r in range(5):
        for c in range(6 - r % 2):
            q = FY - 1.95 - .13 * c - (.065 if r % 2 else 0)
            cyl("bark", .062, .42, (x + .1, q, .065 + r * .112), .058, 12, turn(rnd.uniform(-4, 4)) @ turn(90, "Y"), (.62, .55, .48))


# ---------------------------------------------------------------- kitaplık
ROW, DEP = .375, .27
CASES = [(.10, .055, .03), (.16, .03, .022), (.03, .07, .055), (.035, .05, .10), (.17, .10, .045), (.035, .035, .038), (.24, .20, .15), (.09, .03, .06), (.05, .09, .10), (.20, .07, .025)]
KEEP = {}  # raf gözlerinde oyun yerine duracak eşyalar
FRONT = B - DEP + .03  # kitap sırtlarının hizası
LADDER = -1.75
bays = []  # oyunların dizileceği boş raf parçaları: [x0, x1, tahtanın üstü]
slots = []  # kapağı öne dönük duran platinler: x, y, z (orta), kat


def fake(x, e, top):
    """Yalnız bakarken: oyunların yerini tutan renkli kutular."""
    while x < e - .05:
        if rnd.random() < .10 and e - x > .27:
            m = Matrix.Translation((x + .115, B - DEP + .03, top + .143)) @ turn(-6, "X")
            box("case", (.195, .022, .282), m.translation, turn(-6, "X"), rnd.choice(CASES), .3, .004, 2)
            x += .235
        else:
            w, hh, t = rnd.uniform(.026, .044), rnd.uniform(.25, .285), rnd.choice(CASES)
            box("case", (w, .195, hh), (x + w / 2, B - DEP + .13, top + hh / 2), tint=t, by=.4, bev=.004, seg=2)
            x += w + .0015


def shelf(z, row):
    """Baştan başa bir raf, göz göz. Göz hizasındaki gözlerin her birinde iki kapak yeri var."""
    h = half(z + ROW) - .1
    box("oak", (2 * half(z) - .06, DEP + .03, .032), (0, B - DEP / 2, z), tint=WALNUT, by=.05, bev=.004, on="kitap")
    n = max(1, round(2 * h / 1.18))
    bw = 2 * h / n
    floor, top = LOFT if z > LOFT else 0, z + .017
    for k in range(n + 1):
        box("oak", (.032, DEP + .02, ROW), (-h + k * bw, B - DEP / 2, z + ROW / 2), tint=WALNUT, by=.05, bev=.004, on="kitap")
    for k in range(n):
        x, e = -h + k * bw + .02, -h + (k + 1) * bw - .02
        item = KEEP.get((row, k))
        if item:
            x += item((x, B - DEP / 2, top), bw)
        if LOOKING:
            fake(x, e, top)
            continue
        bays.append([round(x, 4), round(e, 4), round(top, 4)])
        if e - x < .5 or not .3 < z + .17 - floor < (2.5 if floor == 0 else 2.2):
            continue
        for q in ((.12, .55) if (row + k) % 2 else (.33, .78)):
            c = x + .11 + q * (e - x - .22)
            if abs(c) < half(floor + 1.72) - .3 and not (floor and abs(c - LADDER) < .42):
                slots.append(dict(x=c, y=FRONT + .022, z=top + .157, floor=floor))
    # Sırtların önünü tutan yüzey: ışık buna pişer, oyunlar uygulamada dizilir
    if not LOOKING:
        box("case", (2 * h, .1, .3), (0, FRONT + .05, top + .15), tint=(.09, .06, .045), bev=0, on="kitap", cull=Vector((0, 1, 0)))


def library():
    def books(at, _):
        model("book_encyclopedia_set_01", (at[0] + .28, at[1] - .02, at[2]), 0, 1.05)
        return .60

    def thing(name, w, rz=0, k=1.0):
        def f(at, _):
            model(name, (at[0] + w / 2, at[1] - .03 if LOOKING else FRONT - .01, at[2]), rz, k)
            if name == "cassette_player":
                spots.append(dict(id="music", at=[at[0] + w / 2, FRONT, at[2] + .13], size=[.3, .2, .32]))
            return w + .02
        return f
    KEEP.update({(1, 1): books, (3, 6): books, (5, 5): thing("horse_statue_01", .2, 20, 1.3), (2, 3): thing("potted_plant_04", .24, 0, 1.0), (3, 2): thing("cassette_player", .2, 14, 1.0),
                 (8, 1): books, (9, 3): thing("horse_statue_01", .2, -20, 1.4), (10, 0): thing("potted_plant_04", .24, 40, 1.05), (12, 1): books})
    solids.append([-W, W, FRONT - .04, B, 0, H])
    z, row = .1, 0
    while z < LOFT - .6:
        shelf(z, row)
        z += ROW
        row += 1
    z = LOFT + .08
    while z < H - .75:
        shelf(z, row)
        z += ROW
        row += 1
    # Göze gelen, ortadaki yerler önce dolar
    slots.sort(key=lambda q: abs(q["z"] - q["floor"] - 1.4) * 1.5 + abs(q["x"]) * .3 + (.7 if q["floor"] else 0))
    # Rayda kayan merdiven
    x, top, out = LADDER, LOFT + 3.3, .85
    beam("steel", (-2.2, FRONT - .05, top - .1), (2.2, FRONT - .05, top - .1), .025, .025, by=0)
    solids.append([x - .23, x + .23, B - DEP - out + .3, B, LOFT, LOFT + 2])
    foot, lean = B - DEP - out + .3, out - .34
    for s in (-.21, .21):
        beam("oak", (x + s, foot, LOFT), (x + s, foot + lean, top), .032, .07, WALNUT)
    for k in range(1, 12):
        q = k / 12
        beam("oak", (x - .21, foot + lean * q, LOFT + 3.3 * q), (x + .21, foot + lean * q, LOFT + 3.3 * q), .06, .028, WALNUT)


def carpet(on, cx, cy, z, w, d, base, band):
    """Dokuma kilim: enine şeritler, uçlarında saçak."""
    n = 46
    CORNER[on] = cx - w / 2, cy - d / 2
    for i in range(n):
        q = (i + .5) / n
        e = min(q, 1 - q)
        c = band if .05 < e < .085 or .12 < e < .13 or abs(q - .5) < .022 or .33 < e < .345 else base
        box("wool", (w, d / n + .002, .014), (cx, cy - d / 2 + q * d, z + .007), tint=c, by=.13, bev=.003, on=on, cull=DOWN)
    for s in (-1, 1):
        for k in range(int(w / .035)):
            box("wool", (.006, .09, .004), (cx - w / 2 + .02 + k * .035, cy + s * (d / 2 + .04), z + .004), turn(rnd.uniform(-9, 9)), (.55, .47, .36), .15, 0)


INFO = {}


def rooms():
    """Dört köşe: ocağın önünde salon, sağ önde oyun köşesi, kitaplığın önünde satranç, üst katta okuma.
    Kapıdan kitaplığa ve merdivene giden yol (x -.1 ile 1.7 arası) hep boş kalır."""
    # Salon: kanepe ocağa bakar, iki eş koltuk sehpanın iki başında
    cx = -1.55
    carpet("hali1", cx, FY, 0, 2.7, 3.7, (.12, .04, .032), (.36, .30, .22))
    model("sofa_02", (-.15, FY, 0), -90, 1.22)
    model("throw_pillows_01", (-.17, FY + .72, .50), -80, .78, "pillow01")
    model("mid_century_lounge_chair", (cx - .2, FY + 1.9, 0), -14, .98)
    model("mid_century_lounge_chair", (cx - .2, FY - 1.9, 0), 194, .98)
    tx = cx - .17
    model("modern_coffee_table_01", (tx, FY, .014), 0, 1.12)
    for p, a in (("cup_small_01", (tx + .08, FY - .32)), ("saucer_circular_03", (tx + .08, FY - .32)), ("teapot_01", (tx - .08, FY - .10)), ("teapot_01_lid", (tx - .08, FY - .10))):
        model("tea_set_01", (*a, .45 + (.014 if "cup" in p else .12 if "lid" in p else 0)), 30, 1, p)
    lantern(tx + .02, FY + .40, .452, k=1.1, watt=13)
    # Ocağın alnı: baş köşedeki oyun ve iki fener
    if LOOKING:
        box("case", (.03, .36, .54), (FX + .16, FY, 2.15), turn(-7, "Y"), (.12, .02, .016), bev=.006, seg=2)
    else:
        box("case", (.006, .36, .54), (FX + .16, FY, 2.15), turn(-7, "Y"), bev=0, on="bas", cull=Vector((-1, 0, 0)))
    model("vintage_oil_lamp", (FX + .30, FY - .85, 1.875), 0, .75, shadow=False)
    flames.append((FX + .30, FY - .85, 1.875 + .30))
    lamp((FX + .34, FY - .85, 2.2), 14)
    model("potted_plant_04", (FX + .30, FY + .85, 1.875), 0, .95)
    # Saat merdivenin yanına yaslanır, salona bakar; kollarını uygulama çizer
    mx = model("vintage_grandfather_clock_01", (SX[0] - .26, 1.5, 0), -90, 1.0, None if LOOKING else "Body")
    INFO["clock"] = list(mx @ Vector((0, -.1255, 1.7319)))
    # Oyun köşesi: eski televizyonun karşısında sallanan koltuk
    ty = -4.3
    carpet("hali2", 3.15, ty, 0, 2.3, 1.6, (.05, .075, .06), (.40, .33, .22))
    model("side_table_01", (4.15, ty, 0), -90, 1.15)
    model("Television_01", (4.15, ty, .632), -90, .95)
    model("gaming_console", (4.13, ty, .30), -90, 1.0)
    model("Rockingchair_01", (2.6, ty, 0), 90, 1.05)
    model("potted_plant_01", (4.05, ty + 1.35, 0), 40, 1.1)
    # Camın önünde kedinin minderi
    model("throw_pillows_01", (-2.75, F + .85, 0), 10, 1.15, "pillow02", turn(-90, "X"))
    INFO["bed"] = [-2.75, F + .85, .1]
    model("potted_plant_01", (-3.85, F + .95, 0), 160, 1.15)
    # Kitaplığın önü: satranç masası ve iki puf
    model("modern_coffee_table_01", (-2.75, 4.6, 0), 0, .95)
    model("chess_set", (-2.75, 4.6, .372), 90, .85)
    for s in (-1, 1):
        model("Ottoman_01", (-2.75 + s * .85, 4.6, 0), 90, .72)
    model("potted_plant_02", (3.85, 3.5, 0), 0, 1.0)
    # Asma kat: okuma köşesi. Merdivenin çıktığı yer boş kalır
    carpet("hali3", -.95, 4.7, LOFT, 2.6, 1.9, (.045, .06, .075), (.42, .35, .25))
    model("mid_century_lounge_chair", (-1.25, 5.05, LOFT + .012), 8, .95)
    model("Ottoman_01", (-1.1, 3.95, LOFT + .012), 8, .62)
    model("side_table_01", (-.32, 5.1, LOFT + .012), 0, .8)
    lantern(-.32, 5.07, LOFT + .455, k=1.1, watt=24)
    model("potted_plant_02", (-2.5, 3.45, LOFT), 0, .8)
    # Yerdeki fenerler: yolun dışında, köşelerde
    for a in ((-3.95, 6.75, 0, True, .9, 28), (3.95, 6.75, 0, True, .9, 28), (-2.5, 6.75, LOFT, True, .85, 24), (2.45, 6.75, LOFT, True, .85, 24), (4.15, ty - 1.15, 0, True, 1.1, 34), (-1.85, F + .75, 0, True, 1.0, 26), (3.7, 1.3, 0, True, 1.0, 26), (-3.6, 1.3, 0, True, 1.0, 24)):
        lantern(*a)
    # Kitaplığın önünde zincirle asılı fenerler: göz hizasındaki rafları yandan, loş aydınlatır
    for x, y, z, top in ((-2.75, 5.95, 1.86, LOFT - .1), (0, 5.95, 2.05, LOFT - .1), (2.75, 5.95, 1.86, LOFT - .1), (-1.75, 5.7, LOFT + 1.95, 6.95), (1.3, 5.7, LOFT + 1.95, 7.75)):
        lantern(x, y, z, k=1.15, watt=21)
        cyl("steel", .004, top - z - .3, (x, y, (top + z + .3) / 2), n=6)


# ---------------------------------------------------------------- dışarı
def seats():
    """Oturulan ve kullanılan şeyler: yeri, boyu; oturunca gözün yeri ve baktığı nokta."""
    cx, ty, (x, y) = -1.75, -4.3, CAMP
    spots.extend([
        dict(id="fire", at=[FX - .15, FY, .85], size=[.7, 1.1, .9]),
        dict(id="sofa", at=[-.15, FY, .5], size=[.95, 2.1, .6], eye=[-.27, FY - .1, 1.16], to=[FX - .25, FY, .95]),
        dict(id="armchair", at=[cx, FY + 1.9, .55], size=[.9, .9, .9], eye=[cx, FY + 1.76, 1.14], to=[FX, FY, .85]),
        dict(id="rocker", at=[2.6, ty, .55], size=[.8, .7, .9], eye=[2.66, ty, 1.14], to=[4.15, ty, .88]),
        dict(id="reading", at=[-1.25, 5.05, LOFT + .55], size=[.9, .9, .9], eye=[-1.22, 4.93, LOFT + 1.16], to=[-.3, F, 3.6]),
        dict(id="porch", at=[-2.35, F - 3.8, .35], size=[.5, 2.6, .6], eye=[-2.28, F - 3.9, 1.1], to=[x, y, .3]),
        dict(id="camp", at=[x, y - 1.95, .1], size=[1.8, .5, .6], eye=[x, y - 1.92, YARD + 1.1], to=[x - .3, F, 2.0]),
        dict(id="camplight", at=[x, y, .15], size=[.9, .9, .8])])


def cleared(x, y):
    """Ateşin çevresindeki köşeleri yuvarlak açıklık: 1'den küçükse içinde (yürünen yer de budur, layout.ts)."""
    return (((x - CLEAR[0]) / CLEAR[2]) ** 4 + ((y - CLEAR[1]) / CLEAR[3]) ** 4) ** .25


def rise(x, y):
    """Zemin yüksekliği: evin çevresi ve açıklık düz, orman hafifçe yükselir."""
    if cleared(x, y) < 1.25:
        return YARD
    r = math.hypot(x, y + 5)
    return YARD + max(0, r - 15) * .09 + noise.noise(Vector((x, y, 0)) * .13) * min(1.1, max(0, r - 11) * .12)


trees, scattered = [], {}


def tree(at, k, kind):
    """Çam. Bakarken gerçek model, uygulamada trees.py'nin çektiği resmi: çok uzakta durur, fark edilmez."""
    if LOOKING:
        return model("fir_sapling_medium", at, rnd.random() * 360, k, kind)
    if at[1] < 14:
        trees.append(["abc".index(kind[0]), *at, k, rnd.randrange(6)])


def scatter(name, at, rz=0, k=1.0, only=None):
    """Dışarıya serpilen eğrelti, taş, kütük: tek ağ, çok kopya. Evin arkasındakiler görünmez."""
    if at[1] < 3:
        scattered.setdefault((name, only), []).append([*at, k, math.radians(rz)])


def log(at, length, r, rz, tint=(.55, .47, .40)):
    """Yere yatık kütük; uçlarında kesik odun görünür."""
    q = turn(rz) @ turn(90, "Y")
    cyl("bark", r, length, at, r * .95, 20, q, tint)
    for s in (-1, 1):
        cyl("oak", r * .9, .012, Vector(at) + q.to_3x3() @ Vector((0, 0, s * length / 2)), n=20, rot=q, tint=(.62, .50, .38), smooth=False)


def camp():
    """Kamp ateşi: taş halka, çatılmış odunlar, çevresinde kütük oturaklar, odun ve balta."""
    x, y = CAMP
    (model if LOOKING else scatter)("stone_fire_pit", (x, y, YARD - .04), 0, 1.0)
    solids.append([x - .62, x + .62, y - .62, y + .62, YARD, .5])
    for k in range(7):  # ortada çatılan odunlar
        a = k / 7 * 2 * math.pi + rnd.uniform(-.2, .2)
        p, q = Vector((x + math.cos(a) * .33, y + math.sin(a) * .33, YARD + .06)), Vector((x + math.cos(a + 2.6) * .05, y + math.sin(a + 2.6) * .05, YARD + .52))
        d = q - p
        cyl("bark", .042, d.length, (p + q) / 2, .032, 10, d.to_track_quat("Z", "Y").to_matrix().to_4x4(), (.16, .12, .10))
    for _ in range(40):
        t = bmesh.new()
        bmesh.ops.create_icosphere(t, subdivisions=1, radius=rnd.uniform(.016, .036))
        a, r = rnd.random() * 6.283, .3 * rnd.random() ** .5
        put("ember", t, Matrix.Translation((x + math.cos(a) * r, y + math.sin(a) * r, YARD + .06)), tuple(v * rnd.uniform(.2, 1) for v in (1, .24, .04)))
    INFO["camp"] = [x, y, YARD + .10]
    lamp((x, y, YARD + .95), 190, .22, (1, .56, .28))
    for (dx, dy), ln, rz in (((0, -1.95), 1.9, 3), ((-1.95, -.15), 1.7, 96)):  # oturaklar
        for s in (-1, 1):  # altındaki takozlar
            log((x + dx + math.cos(math.radians(rz)) * s * ln * .32, y + dy + math.sin(math.radians(rz)) * s * ln * .32, YARD + .07), .5, .08, rz + 90)
        log((x + dx, y + dy, YARD + .30), ln, .19, rz)
        w, d = (ln / 2, .25) if rz < 45 else (.25, ln / 2)
        solids.append([x + dx - w, x + dx + w, y + dy - d, y + dy + d, YARD, .3])
    # Sağda odun kütüğü, balta ve istif
    (model if LOOKING else scatter)("tree_stump_01", (x + 2.15, y + .1, YARD - .05), 40, .5)
    solids.append([x + 1.8, x + 2.5, y - .25, y + .45, YARD, .3])
    model("wooden_axe", (x + 2.12, y + .1, YARD + .2), 60, 1.15, rot=turn(24, "X"))
    for r in range(4):
        for c in range(7 - r):
            log((x + 3.0 + rnd.uniform(-.05, .05), y - 1.35 + c * .15 + r * .075, YARD + .07 + r * .128), rnd.uniform(.44, .56), rnd.uniform(.056, .076), rnd.uniform(-5, 5), tuple(v * rnd.uniform(.7, 1.1) for v in (.55, .47, .40)))
    solids.append([x + 2.7, x + 3.3, y - 1.5, y - .3, YARD, .5])


def outside():
    y0 = F - 6.6
    box("deck", (6.5, 12.8, .06), (0, F - 3.35, DECK - .03), turn(90), WET, tidy=True, bev=0, on="deck", cull=DOWN)
    box("steel", (12.7, 6.4, .4), (0, F - 3.35, DECK - .26))
    # Ön kenar: toprağa tek, alçak basamak
    box("oak", (12.8, .05, .2), (0, y0 - .02, DECK - .1), tint=WET, by=.1)
    # Korkuluk ve banklar saçağın bittiği yerden sonra başlar
    y1 = F - 2.25
    for s in (-1, 1):
        for k in range(4):
            box("oak", (.1, .1, 1.0), (s * 6.3, y0 + .1 + k * (y1 - y0 - .2) / 3, DECK + .5), tint=WET, by=.1)
        for z in (.38, .92):
            box("oak", (.05, y1 - y0, .14), (s * 6.3, (y0 + y1) / 2, DECK + z), tint=WET, by=.1)
        for k in range(3):
            box("oak", (.13, 3.1, .045), (s * (5.72 + k * .145), y0 + 2.1, DECK + .45), tint=WET, by=.12)
        for k in (-1.25, 1.25):
            box("oak", (.38, .1, .43), (s * 5.87, y0 + 2.1 + k, DECK + .21), tint=WET, by=.1)
        solids.append([*sorted((s * 5.6, s * 6.3)), y0 + .55, y0 + 3.65, DECK, .45])
    model("wooden_picnic_table", (-3.3, F - 3.8, DECK), 0, .95)
    lantern(-3.3, F - 3.4, DECK + .715, k=1.3, watt=26)
    for a in ((2.35, F - .75, DECK, True, 1.05, 34), (-2.35, F - .75, DECK, True, 1.05, 34), (5.85, y0 + 1.0, DECK + .475, False, 1.35, 24), (-5.85, y0 + 1.0, DECK + .475, False, 1.35, 24)):
        lantern(*a)
    model("rubber_boots", (1.75, F - .45, DECK), 180, 1.0, ("boots_l", "boots_r"))
    model("wine_barrel_01", (3.7, F - .8, DECK), 0, .9)
    model("potted_plant_02", (3.7, F - .8, DECK + .78), 0, .8)
    model("potted_plant_01", (-3.7, F - .8, DECK), 0, 1.15)
    camp()
    put_ = model if LOOKING else scatter
    t = bmesh.new()
    bmesh.ops.create_grid(t, x_segments=170, y_segments=170, size=60)
    for v in t.verts:
        v.co.z = rise(v.co.x, v.co.y)
    t.normal_update()
    put("ground", t, Matrix(), (.30, .36, .25), tidy=True, smooth=True)
    b = mesh["ground", None]
    for f in b.faces:  # açıklıkta çiğnenmiş toprak
        for q in f.loops:
            k = max(0, min(1, (1.25 - cleared(q.vert.co.x, q.vert.co.y)) / .5))
            q[b.loops.layers.float_color["Color"]] = tuple(m + (n - m) * k for m, n in zip((.30, .36, .25), (.34, .27, .20))) + (1,)

    def free(x, y, pad=0):
        return cleared(x, y) > 1 + pad * .15 and not (abs(x) < 7.4 + pad and F - 7.2 - pad < y < B + 1.5 + pad)
    for i in range(260):
        a, r = rnd.random() * 2 * math.pi, 12.5 + 44 * rnd.random() ** .75
        x, y = r * math.cos(a), -5 + r * math.sin(a)
        if not free(x, y, 2.2) or (abs(x) < 9.5 and -25 < y < -14) or math.hypot(x + 6.2, y + 25) < 4:
            continue
        tree((x, y, rise(x, y) - .2), rnd.uniform(1.25, 2.3), ("a_LOD0", "b_LOD0", "c_LOD0")[i % 3])
    for i in range(46):  # camın karşısı: asma kattan bakınca orman dolu görünsün
        x, y = -27 + 54 * (i % 23) / 22 + rnd.uniform(-1, 1), -31 - 6 * (i // 23) + rnd.uniform(-1.5, 1.5)
        tree((x, y, rise(x, y) - .2), rnd.uniform(1.3, 2.1), ("a_LOD0", "b_LOD0", "c_LOD0")[i % 3])
    for i in range(330):
        a, r = rnd.random() * 2 * math.pi, 8 + 19 * rnd.random()
        x, y = r * math.cos(a), -6 + r * math.sin(a)
        if free(x, y):
            put_("fern_02", (x, y, rise(x, y) - .03), rnd.random() * 360, rnd.uniform(.9, 1.9), "abcd"[i % 4])
    for i in range(26):
        a, r = rnd.random() * 2 * math.pi, 9 + 14 * rnd.random()
        x, y = r * math.cos(a), -6 + r * math.sin(a)
        if free(x, y, .6) and not (abs(x + 2) < 9 and y < F - 6):
            put_("rock_moss_set_01", (x, y, rise(x, y) - .12), rnd.random() * 360, rnd.uniform(.25, .6), f"0{1 + i % 6}")


def rain():
    """Yağmur: kameraya göre ince, saydam çizgiler."""
    m = bpy.data.materials.new("rain")
    m.use_nodes = True
    n = m.node_tree
    n.nodes.clear()
    o, e, t, x = (n.nodes.new("ShaderNode" + k) for k in ("OutputMaterial", "Emission", "BsdfTransparent", "MixShader"))
    e.inputs[0].default_value, e.inputs[1].default_value, x.inputs[0].default_value = (.55, .66, .8, 1), .35, .22
    n.links.new(t.outputs[0], x.inputs[1])
    n.links.new(e.outputs[0], x.inputs[2])
    n.links.new(x.outputs[0], o.inputs[0])
    v, f = [], []
    for _ in range(5200):
        p = Vector((rnd.uniform(-16, 16), rnd.uniform(-31, F - .9), rnd.uniform(-.5, 12)))
        a, w, ln = rnd.random() * math.pi, .0022, rnd.uniform(.18, .42)
        s = Vector((math.cos(a), math.sin(a), 0)) * w
        d = Vector((.05, .02, -1)) * ln
        k = len(v)
        v += [p - s, p + s, p + s + d, p - s + d]
        f.append((k, k + 1, k + 2, k + 3))
    d = bpy.data.meshes.new("rain")
    d.from_pydata(v, [], f)
    d.materials.append(m)
    o = bpy.data.objects.new("rain", d)
    o.visible_shadow = o.visible_diffuse = o.visible_glossy = False
    sc.collection.objects.link(o)


def realize():
    for (k, on), b in mesh.items():
        d = bpy.data.meshes.new(k)
        b.to_mesh(d)
        d.materials.append(MAT[k])
        o = bpy.data.objects.new(f"{on or 'ev'}.{k}", d)
        sc.collection.objects.link(o)
        if k in ("flame", "glass"):
            o.visible_shadow = False


def sky():
    """Yağmurlu gece: neredeyse kara, belli belirsiz gri."""
    w = bpy.data.worlds.new("sky")
    sc.world = w
    w.use_nodes = True
    n = w.node_tree
    g = next(x for x in n.nodes if x.type == "BACKGROUND")
    tc, sp, r = (n.nodes.new("ShaderNode" + k) for k in ("TexCoord", "SeparateXYZ", "ValToRGB"))
    n.links.new(tc.outputs[0], sp.inputs[0])
    n.links.new(sp.outputs[2], r.inputs[0])
    n.links.new(r.outputs[0], g.inputs[0])
    a, b = r.color_ramp.elements
    a.position, a.color, b.position, b.color = 0, (.060, .068, .080, 1), .7, (.022, .027, .036, 1)
    g.inputs[1].default_value = .55
    if not LOOKING:
        return
    m = bpy.data.materials.new("mist")
    m.use_nodes = True
    n = m.node_tree
    n.nodes.clear()
    o, s = n.nodes.new("ShaderNodeOutputMaterial"), n.nodes.new("ShaderNodeVolumeScatter")
    s.inputs["Density"].default_value, s.inputs["Color"].default_value = .011, (.82, .9, 1, 1)
    n.links.new(s.outputs[0], o.inputs["Volume"])
    d = bpy.data.meshes.new("mist")
    t = bmesh.new()
    bmesh.ops.create_cube(t, size=1)
    bmesh.ops.scale(t, vec=(118, 52, 26), verts=t.verts)
    t.to_mesh(d)
    d.materials.append(m)
    q = bpy.data.objects.new("mist", d)
    q.location = (0, F - 26.1, 12)
    sc.collection.objects.link(q)


VIEW = dict(
    plan=((0, 0, 20), (0, .001, 2.4), -26, 2.6), plan2=((0, 3.5, 20), (0, 3.501, LOFT + 2.2), -14, 2.6), bahce=((0, F - 7, 20), (0, F - 6.999, 2.4), -26, 3.0),
    dis=((-3.4, F - 14.5, 1.75), (.9, F, 3.4), 24, 2.6), veranda=((-5.0, F - 5.6, 1.6), (2.0, F - 9, .7), 20, 2.6), kamp=((-1.9, F - 13.2, 1.5), (1.1, F - 10.2, .3), 22, 2.2), kapi=((.6, F - .9, 1.6), (.9, F - 10.7, .3), 20, 2.6),
    giris=((.7, F + .5, 1.65), (-.6, 5, 1.7), 17, 2.2), ocak=((1.0, F + .8, 1.6), (-3.2, -1.6, 1.1), 20, 2.0), oyun=((.4, -1.6, 1.6), (4.2, -4.6, .7), 20, 2.4),
    alt=((1.0, .9, 1.6), (-1.6, 6.5, 1.2), 20, 2.4), saat=((-.6, 1.3, 1.65), (1.6, 1.5, 1.3), 24, 2.6),
    kat=((-.6, 6.2, LOFT + 1.65), (-.35, -7, 2.7), 18, 2.2), kitap=((2.4, 3.5, LOFT + 1.65), (-1.4, 7.4, LOFT + 1.7), 20, 2.4))


def look():
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "OPTIX"
    sc.render.engine = "CYCLES"
    c = sc.cycles
    c.device, c.samples, c.time_limit, c.use_denoising, c.max_bounces, c.transparent_max_bounces, c.volume_bounces = "GPU", 400, LIMIT, True, 6, 24, 0
    c.sample_clamp_indirect = 4
    sc.view_settings.view_transform, sc.view_settings.look = "AgX", "AgX - Base Contrast"
    sc.render.resolution_x, sc.render.resolution_y = 1500, 900
    for v in VIEWS.split(","):
        eye, to, lens, ex = VIEW[v]
        d = bpy.data.cameras.new(v)
        d.lens, d.clip_start = lens, .05
        if lens < 0:  # kuş bakışı kesit: -lens kadar geniş, bakılan yükseklikten aşağısı
            d.type, d.ortho_scale, d.clip_start = "ORTHO", -lens, eye[2] - to[2]
        o = bpy.data.objects.new(v, d)
        o.location, o.rotation_euler = eye, (Vector(to) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(o)
        sc.camera, sc.view_settings.exposure = o, math.log2(ex)
        sc.render.filepath = f"{OUT}/{v}.png"
        bpy.ops.render.render(write_still=True)
        print("KARE", v, flush=True)


PARTS = [shell, front, stairs, hearth, library, rooms, seats, outside, *([rain] if LOOKING else []), realize, sky]
for part in PARTS:
    part()
    print("BİTTİ", part.__name__, flush=True)
if LOOKING:
    look()
else:
    sys.path.insert(0, str(Path(__file__).parent))
    import bake
    bake.run(sc, dict(sheet=SHEET, wall=[W, H], slope=[W, H, -F + 1.8], deck=[6.2, -F + 6.5], yard=[CLEAR[0], -CLEAR[1], CLEAR[2], CLEAR[3], YARD], camp=INFO["camp"], bed=INFO["bed"], fire=[FX - .2, FY, .47], flames=flames, lamps=lamps, solids=solids, spots=spots, bays=bays, slots=slots,
                      front=FRONT, hero=dict(at=[FX + .185, FY, 2.15], w=.36, h=.54), clock=INFO["clock"], floors=[[-half(LOFT), half(LOFT), LY, B, LOFT]], stair=[*SX, *SY, LOFT],
                      trees=trees, scattered=[(pick(*k), v) for k, v in scattered.items()], looks=LOOKS))
