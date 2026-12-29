"""Işığı yüzeylere pişirir ve uygulamanın okuduğu dosyaları yazar.

İki katman ayrı pişer: ateş (uygulamada titrer) ve lambalar (durgun).
Büyük düz yüzeyler ışık haritasına (kabuk, üst kat ve şömine, eşya, kapak kutuları), sık örülü parçalar köşe başına pişer.
Oda ve eşya kutular yokken pişer: boş kalan gözün arkası karanlık olmasın.

cabin.bin, gzip'li; köşe başına 32 bayt (küçük uçlu):
  konum int16x3 (/2000 m; dışarısı /400) + boş int16 | normal int8x3 + boş | renk uint8x3 + boş
  uv int16x2 (/1024) | ışık uv uint16x2 (/65535) | ateş uint8x3 + boş | lamba uint8x3 + boş
ardından uint32 üçgen dizini. Işık = (değer / 255)^3 * LIGHT_MAX.
Eksen: Blender (x, y, z) -> uygulama (x, z, -y)."""
import gzip
import json
import math
import sys
import time
from pathlib import Path

import bmesh
import bpy
import numpy as np

OUT = Path(__file__).parents[2] / "src/main/room/assets"
DRAFT = "taslak" in sys.argv  # hızlı deneme: çeyrek boy harita, az örnek
SIZE = 1024 if DRAFT else 2048
LIGHT_MAX = 8.0
SAMPLES = 24 if DRAFT else 64  # kalan kumu gürültü giderici alır
SPARSE = .0016  # köşe başına m²: bundan seyrekse harita gerekir
UNLIT = {"glow", "ember", "outside"}
SHELL = ("oda.",)
UPPER = ("kat.", "pencere.", "somine.", "kutup.")
FAR = ("dis.",)


def say(*a):
    print("PISIR", *a, flush=True)


def cull(obs, W, D):
    """Odadan hiç görünmeyen yüzler: tomrukların arkası, zeminin altı, taşların sırtı."""
    for o in obs:
        if not o.name.startswith(("oda.", "somine.stone")):
            continue
        bm = bmesh.new()
        bm.from_mesh(o.data)
        dead = []
        for f in bm.faces:
            c, n = f.calc_center_median(), f.normal
            if o.name.startswith("oda."):
                hidden = c.z < -.004 or abs(c.x) > W + .075 or abs(c.y) > D + .075 or (c.z > 4.35 and n.z > .5)
            else:
                hidden = n.y > .6 or c.y > D - .02
            if hidden:
                dead.append(f)
        bmesh.ops.delete(bm, geom=dead, context="FACES")
        bm.to_mesh(o.data)
        bm.free()


def area(o):
    return sum(p.area for p in o.data.polygons)


def only(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def unwrap(obs, size):
    for o in obs:
        o.data.uv_layers.new(name="Light")
        o.data.uv_layers.active = o.data.uv_layers["Light"]
    only(obs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0, area_weight=0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="CARDINAL", margin_method="FRACTION", margin=2.0 / size, shape_method="AABB")
    bpy.ops.object.mode_set(mode="OBJECT")


def merged(obs, name):
    """Nesneleri tek ağda toplar: ayrı ayrı pişince oda her seferinde ekran kartına yeniden yüklenir."""
    copies = []
    for o in obs:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        copies.append(c)
    only(copies)
    bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    for o in obs:
        o.hide_render = True
    return j


def target(obs, img):
    """Pişirme hedefi: her malzemede seçili görsel düğümü."""
    for m in {m for o in obs for m in o.data.materials}:
        nt = m.node_tree
        n = nt.nodes.get("Hedef") or nt.nodes.new("ShaderNodeTexImage")
        n.name = "Hedef"
        n.image = img
        nt.nodes.active = n


def sizes():
    return [SIZE, SIZE, SIZE, SIZE // 2]


def denoise(img, tag):
    """Işık haritasının kumlanmasını Blender'ın gürültü gidericisiyle temizler."""
    s = bpy.data.scenes.new("temizle")
    s.render.engine = "BLENDER_WORKBENCH"
    s.render.resolution_x = s.render.resolution_y = img.size[0]
    s.render.resolution_percentage = 100
    cam = bpy.data.objects.new("k", bpy.data.cameras.new("k"))
    s.collection.objects.link(cam)
    s.camera = cam
    tree = bpy.data.node_groups.new("temizle", "CompositorNodeTree")
    tree.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    a, b, c = tree.nodes.new("CompositorNodeImage"), tree.nodes.new("CompositorNodeDenoise"), tree.nodes.new("NodeGroupOutput")
    a.image = img
    tree.links.new(a.outputs[0], b.inputs[0])
    tree.links.new(b.outputs[0], c.inputs[0])
    s.compositing_node_group = tree
    s.render.use_compositing = True
    s.render.image_settings.file_format = "OPEN_EXR"
    s.render.image_settings.color_depth = "32"
    f = Path(bpy.app.tempdir) / f"{tag}.exr"
    s.render.filepath = str(f)
    bpy.ops.render.render(write_still=True, scene=s.name)
    r = bpy.data.images.load(str(f))
    px = pixels(r)
    bpy.data.scenes.remove(s)
    return px


def pixels(img):
    a = np.empty(len(img.pixels), np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], -1)[..., :3]


def encode(x):
    return np.clip(np.cbrt(np.maximum(x, 0) / LIGHT_MAX), 0, 1)


def flatten():
    """İnce kabartmayı uygulama ekler; burada da sayılırsa seyrek haritada leke olur."""
    for m in bpy.data.materials:
        n = m.node_tree and m.node_tree.nodes.get("Principled BSDF")
        for link in list(n.inputs["Normal"].links) if n else []:
            m.node_tree.links.remove(link)


def bake_layer(s, tag, atlases, dense, off, emit):
    if "kuru" in sys.argv:  # ışıksız: yalnız dosya yazımını dener
        return [np.full((z, z, 3), .1, np.float32) for z in sizes()], np.full((len(dense.data.vertices), 3), .1, np.float32)
    for o in off:
        o.hide_render = True
    for name, k in emit.items():
        m = bpy.data.materials.get(name)
        if m:
            m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = k
    maps = []
    for i, one in enumerate(atlases):
        obs = [one]
        t = time.time()
        size = sizes()[i]
        one.hide_render = False
        img = bpy.data.images.new(f"{tag}{i}", size, size, float_buffer=True, alpha=False)
        target(obs, img)
        only(obs)
        s.render.bake.target = "IMAGE_TEXTURES"
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=6, margin_type="EXTEND", uv_layer="Light")
        maps.append(denoise(img, f"{tag}{i}"))
        # Kutuların birleşik eşi yalnız kendisi pişerken durur, ötekiler odanın parçasıdır
        one.hide_render = i == 3
        say(tag, "harita", i, round(time.time() - t, 1), "sn, ortalama", round(float(maps[-1].mean()), 3))
    t = time.time()
    dense.data.color_attributes.active_color = dense.data.color_attributes.new(tag, "FLOAT_COLOR", "POINT")
    only([dense])
    s.render.bake.target = "VERTEX_COLORS"
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"})
    say(tag, "köşeler", round(time.time() - t, 1), "sn")
    light = np.empty(len(dense.data.vertices) * 4, np.float32)
    dense.data.color_attributes[tag].data.foreach_get("color", light)
    for o in off:
        o.hide_render = False
    return maps, light.reshape(-1, 4)[:, :3]


def rows(o, dense=None, unit=2000):
    """Nesnenin üçgen köşelerini sıkıştırılmış satırlara çevirir, eşlerini birleştirir."""
    dg = bpy.context.evaluated_depsgraph_get()
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    me.calc_loop_triangles()
    n = len(me.loops)

    def get(coll, attr, width, count=None, dtype=np.float32):
        a = np.empty((count or n) * width, dtype)
        coll.foreach_get(attr, a)
        return a.reshape(-1, width)

    vi = get(me.loops, "vertex_index", 1, dtype=np.int32)[:, 0]
    m = np.array(o.matrix_world)
    pos = get(me.vertices, "co", 3, len(me.vertices)) @ m[:3, :3].T + m[:3, 3]
    nor = get(me.corner_normals, "vector", 3) @ np.linalg.inv(m[:3, :3])
    nor /= np.maximum(np.linalg.norm(nor, axis=1, keepdims=True), 1e-9)
    swap = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)  # noqa: E731
    uv = get(me.uv_layers["UVMap"].uv, "vector", 2)
    uv = uv - np.floor(uv.min(0))
    lu = get(me.uv_layers["Light"].uv, "vector", 2) if "Light" in me.uv_layers else np.zeros((n, 2))
    col = get(me.color_attributes["Color"].data, "color", 4)[:, :3]
    r = np.zeros(n, dtype=[("p", "<i2", 4), ("n", "i1", 4), ("c", "u1", 4), ("u", "<i2", 2), ("l", "<u2", 2), ("f", "u1", 4), ("k", "u1", 4)])
    r["p"][:, :3] = np.round(np.clip(swap(pos)[vi] * unit, -32767, 32767))
    r["n"][:, :3] = np.round(swap(nor) * 127)
    r["c"][:, :3] = np.round(np.clip(col, 0, 1) ** (1 / 2.2) * 255)
    r["u"] = np.round(np.clip(uv * 1024, -32767, 32767))
    r["l"] = np.round(np.clip(lu, 0, 1) * 65535)
    if dense is not None:
        for field, tag in (("f", "ates"), ("k", "lamba")):
            r[field][:, :3] = np.round(encode(dense[tag][vi]) * 255)
    uniq, inv = np.unique(r.view("V32").ravel(), return_inverse=True)
    tri = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("loops", tri)
    ev.to_mesh_clear()
    return uniq, inv.ravel()[tri].astype("<u4")


def run(s, obs, fire, calm, slots, info):
    t0 = time.time()
    s.render.use_persistent_data = True
    W, D = info["size"]
    cull(obs, W, D)
    flatten()
    props = [o for o in obs if o.name.startswith(("sus", "agac"))]
    for o in props:
        o.hide_render = True
    room = [o for o in obs if o not in props]
    lit = [o for o in room if o.data.materials[0].name not in UNLIT]
    boxes = [o for o in lit if o.name.startswith("goz")]
    rest = [o for o in lit if o not in boxes]
    flat = [o for o in rest if area(o) / len(o.data.vertices) > SPARSE]
    dense = [o for o in rest if o not in flat]
    atlases = [[o for o in flat if o.name.startswith(SHELL)], [o for o in flat if o.name.startswith(UPPER)], [o for o in flat if not o.name.startswith(SHELL + UPPER)], boxes]
    for i, a in enumerate(atlases):
        say("atlas", i, len(a), "nesne", round(sum(map(area, a)), 1), "m2", [o.name for o in a if not o.name.startswith("goz")])
        unwrap(a, sizes()[i])
    say("açılım", round(time.time() - t0, 1), "sn; köşeye pişen", len(dense))
    joined = [merged(a, f"harita{i}") for i, a in enumerate(atlases)]
    joined[3].hide_render = True
    corners = merged(dense, "koseler")
    s.cycles.samples = SAMPLES
    s.cycles.use_denoising = False
    s.render.bake.use_clear = True
    s.cycles.max_bounces = 6
    # Minik ampuller ve közler yüzeyi kumlandırır; ışıklarını zaten lambalar ve ateş verir.
    world = s.world.node_tree.nodes["Background"].inputs[1]
    keep = world.default_value
    calm_maps, calm_light = bake_layer(s, "lamba", joined, corners, fire, dict(glow=0, shade=1.1, outside=1.4, ember=0))
    world.default_value = 0
    fire_maps, fire_light = bake_layer(s, "ates", joined, corners, calm, dict(glow=0, shade=0, outside=0, ember=0))
    world.default_value = keep

    from_raw = Path(bpy.app.tempdir)
    for tag, maps in (("fire", fire_maps), ("calm", calm_maps)):
        for i, px in enumerate(maps):
            save_webp(encode(px), OUT / f"{tag}{i}.webp", from_raw)

    # Birleşik ağda köşeler nesnelerin sırasıyla durur
    own, k = {}, 0
    for o in dense:
        n = len(o.data.vertices)
        own[o.name] = dict(ates=fire_light[k:k + n], lamba=calm_light[k:k + n])
        k += n
    assert k == len(fire_light)
    blob, idx, table, base, at = [], [], [], 0, 0
    kept = dense + sum(atlases, []) + [o for o in room if o not in lit] + props
    for o in kept:
        far = o.name.startswith(FAR)
        v, i = rows(o, own.get(o.name), 400 if far else 2000)
        mode = "tree" if o.name.startswith("agac") else "flat" if o in props else "none" if o not in lit else "vertex" if o in dense else next(i for i, a in enumerate(atlases) if o in a)
        table.append(dict(name=o.name.rsplit(".", 1)[0] if "." in o.name else o.name, mat=o.data.materials[0].name, light=mode, start=at, count=len(i)) | (dict(unit=400) if far else {}))
        blob.append(v)
        idx.append(i + base)
        base += len(v)
        at += len(i)
    data = np.concatenate(blob).tobytes() + np.concatenate(idx).astype("<u4").tobytes()
    (OUT / "cabin.bin").write_bytes(gzip.compress(bytes(data), 9, mtime=0))

    def place(sl):
        m = sl["m"]
        p, n = m.translation, -m.col[1].xyz
        return dict(kind=sl["kind"], w=sl["w"], h=sl["h"], at=[round(p.x, 4), round(p.z, 4), round(-p.y, 4)], face=[round(n.x, 4), round(n.z, 4), round(-n.y, 4)])

    # Boş gözlere konan süslerin ışığı: o gözdeki kutunun ortalaması
    def mean(o, maps):
        u = np.empty(len(o.data.loops) * 2, np.float32)
        o.data.uv_layers["Light"].uv.foreach_get("vector", u)
        big = max(o.data.polygons, key=lambda p: (p.normal.y < -.9) * p.area)
        q = u.reshape(-1, 2)[list(big.loop_indices)]
        a, b = (q.min(0) * sizes()[3]).astype(int), (q.max(0) * sizes()[3]).astype(int) + 1
        return [round(float(x), 4) for x in maps[3][a[1]:b[1], a[0]:b[0]].reshape(-1, 3).mean(0)]

    placed = []
    for i, sl in enumerate(slots):
        o = bpy.data.objects[f"goz{i}"]
        placed.append(place(sl) | dict(fire=mean(o, fire_maps), calm=mean(o, calm_maps)))
    yup = lambda p: [round(p[0], 3), round(p[2], 3), round(-p[1], 3)] + [round(v, 3) for v in p[3:]]  # noqa: E731
    flip = lambda a: [a[0], a[1], -a[3], -a[2], *a[4:]]  # noqa: E731
    spots = [s | dict(at=yup(s["at"]), size=[s["size"][0], s["size"][2], s["size"][1]]) | {k: yup(s[k]) for k in ("eye", "to") if k in s} for s in info["spots"]]
    extra = dict(
        spots=spots, panes=[p | dict(at=yup(p["at"])) for p in info["panes"]], clock={k: yup(v) for k, v in info["clock"].items()},
        trees=[[k, x, z, -y, s, r] for k, x, y, z, s, r in info["trees"]], glows=[yup(p) for p in info["glows"]], smoke=[yup(p) for p in info["smoke"]],
        floors=[flip(a) for a in info["floors"]], stair=flip(info["stair"]),
    )
    meta = dict(vertices=base, indices=at, lightMax=LIGHT_MAX, size=[W, D], solids=[flip(a) for a in info["solids"]], flames=[yup(p) for p in info["flames"]], fire=yup(info["fire"]), slots=placed, meshes=table) | extra
    (OUT / "cabin.json").write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8", newline="\n")
    say("BİTTİ", round(time.time() - t0), "sn", base, "köşe", at // 3, "üçgen", {p.name: p.stat().st_size // 1024 for p in OUT.iterdir()})


def save_webp(px, path, tmp):
    h, w, _ = px.shape
    img = bpy.data.images.new(path.stem, w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.concatenate([px, np.ones((h, w, 1), np.float32)], 2).astype(np.float32).ravel())
    img.filepath_raw = str(path)
    img.file_format = "WEBP"
    img.save(quality=92)
