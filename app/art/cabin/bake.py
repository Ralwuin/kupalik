"""Işığı yüzeylere pişirir ve uygulamanın okuduğu dosyaları yazar.

İki katman ayrı pişer: ocak ve kamp ateşi (uygulamada titrer), lambalar ve gece göğü (durgun).
Üç ışık haritası var: 0 kabuk (duvar, zemin, veranda, halı; yerleri house.py'de belli), 1 kitaplık duvarı (düz karşıdan), 2 kalan
seyrek örülü her şey. Sık örülü parçaların ışığı köşelerine pişer. Oyunlar ve kapaklar uygulamada dizilir, ışığı 1. haritadan alır.

cabin.bin, gzip'li; köşe başına 32 bayt (küçük uçlu):
  konum int16x3 (/1500 m; dışarısı /400) + boş int16 | normal int8x3 + boş | renk uint8x3 + boş
  uv int16x2 (/meshes[].uv) | ışık uv uint16x2 (/65535) | ateş uint8x3 + boş | lamba uint8x3 + boş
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
SIZES = [tuple(v // (2 if DRAFT else 1) for v in p) for p in ((3072, 1920), (2048, 2048), (2048, 2048))]
LIGHT_MAX = 8.0
SAMPLES = 24 if DRAFT else 64  # kalan kumu gürültü giderici alır
SPARSE = .0016  # köşe başına m²: bundan seyrekse harita gerekir
UNLIT = {"ember", "ground"}
CORNERS = {"steel", "wax", "bark"}  # ince parçalar: ışıkları hep köşelerine pişer
WALL = ("kitap.", "bas.")


def say(*a):
    print("PISIR", *a, flush=True)


def area(o):
    return sum(p.area for p in o.data.polygons)


def only(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def unwrap(obs, size):
    """Her nesneye kendi ışık yeri açılır."""
    for o in obs:
        o.data.uv_layers.new(name="Light")
        o.data.uv_layers.active = o.data.uv_layers["Light"]
    only(obs)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0, area_weight=0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(rotate=True, rotate_method="CARDINAL", margin_method="FRACTION", margin=2.0 / size[0], shape_method="AABB")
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


def denoise(img, tag):
    """Işık haritasının kumlanmasını Blender'ın gürültü gidericisiyle temizler."""
    s = bpy.data.scenes.new("temizle")
    s.render.engine = "BLENDER_WORKBENCH"
    s.render.resolution_x, s.render.resolution_y = img.size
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
    # Sığmayan parlaklık üç renkte birden kısılır; yoksa ateşin dibi yeşile kayar
    x = x / np.maximum(1, x.max(-1, keepdims=True) / LIGHT_MAX)
    return np.clip(np.cbrt(np.maximum(x, 0) / LIGHT_MAX), 0, 1)


def flatten():
    """İnce kabartmayı uygulama ekler; burada da sayılırsa seyrek haritada leke olur."""
    for m in bpy.data.materials:
        n = m.node_tree and m.node_tree.nodes.get("Principled BSDF")
        for link in list(n.inputs["Normal"].links) if n else []:
            m.node_tree.links.remove(link)


def bake_layer(s, tag, atlases, dense, off):
    if "kuru" in sys.argv:  # ışıksız: yalnız dosya yazımını dener
        return [np.full((h, w, 3), .1, np.float32) for w, h in SIZES], np.full((len(dense.data.vertices), 3), .1, np.float32)
    for o in off:
        o.hide_render = True
    maps = []
    for i, one in enumerate(atlases):
        obs = [one]
        t = time.time()
        img = bpy.data.images.new(f"{tag}{i}", *SIZES[i], float_buffer=True, alpha=False)
        target(obs, img)
        only(obs)
        s.render.bake.target = "IMAGE_TEXTURES"
        bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=6, margin_type="EXTEND", uv_layer="Light")
        maps.append(denoise(img, f"{tag}{i}"))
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


def rows(o, dense=None, unit=1500, uvs=2048):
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
    uv = uv - np.round((uv.min(0) + uv.max(0)) / 2)
    lu = get(me.uv_layers["Light"].uv, "vector", 2) if "Light" in me.uv_layers else np.zeros((n, 2))
    col = get(me.color_attributes["Color"].data, "color", 4)[:, :3] if "Color" in me.color_attributes else np.ones((n, 3), np.float32)
    r = np.zeros(n, dtype=[("p", "<i2", 4), ("n", "i1", 4), ("c", "u1", 4), ("u", "<i2", 2), ("l", "<u2", 2), ("f", "u1", 4), ("k", "u1", 4)])
    assert np.abs(pos).max() * unit < 32767, f"{o.name}: {np.abs(pos).max():.1f} m sığmıyor"  # kırpılan parça düzlemde ezilir
    r["p"][:, :3] = np.round(swap(pos)[vi] * unit)
    r["n"][:, :3] = np.round(swap(nor) * 127)
    r["c"][:, :3] = np.round(np.clip(col, 0, 1) ** (1 / 2.2) * 255)
    r["u"] = np.round(np.clip(uv * uvs, -32767, 32767))
    r["l"] = np.round(np.clip(lu, 0, 1) * 65535)
    if dense is not None:
        for field, tag in (("f", "ates"), ("k", "lamba")):
            r[field][:, :3] = np.round(encode(dense[tag][vi]) * 255)
    uniq, inv = np.unique(r.view("V32").ravel(), return_inverse=True)
    tri = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("loops", tri)
    ev.to_mesh_clear()
    return uniq, inv.ravel()[tri].astype("<u4")


def texture(m):
    """Hazır modelin dokusunun adı: ..._diff_1k.jpg'nin başı."""
    b = m.node_tree.nodes.get("Principled BSDF")
    todo = [k.from_node for k in b.inputs["Base Color"].links]
    while todo:
        n = todo.pop()
        if n.type == "TEX_IMAGE":
            return Path(n.image.filepath).name.split("_diff_")[0]
        todo += [k.from_node for i in n.inputs for k in i.links]
    raise ValueError(m.name)


def run(s, info):
    t0 = time.time()
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "OPTIX"
    s.render.engine, s.cycles.device, s.cycles.samples = "CYCLES", "GPU", SAMPLES
    if "sakin" in sys.argv:  # bilgisayarda oyun açıkken: ekran kartına dokunmaz, yalnız boşta kalan işlemciyi kullanır
        import ctypes
        k = ctypes.windll.kernel32
        k.GetCurrentProcess.restype = ctypes.c_void_p
        k.SetPriorityClass(ctypes.c_void_p(k.GetCurrentProcess()), 0x40)
        s.cycles.device, s.render.threads_mode, s.render.threads = "CPU", "FIXED", 6
    s.cycles.use_denoising, s.cycles.max_bounces, s.cycles.sample_clamp_indirect = False, 6, 4
    s.render.use_persistent_data = s.render.bake.use_clear = True
    lights = sorted((o for o in s.objects if o.type == "LIGHT"), key=lambda o: math.dist(o.location, info["fire"]))
    camp = min(lights[1:], key=lambda o: math.dist(o.location, info["camp"]))
    fire, calm = [lights[0], camp], [o for o in lights[1:] if o is not camp]
    room = [o for o in s.objects if o.type == "MESH"]
    looks = dict(info["looks"])
    seeds = {}  # dışarıya serpilenler
    for i, ((parts, base, *_), at) in enumerate(info["scattered"]):
        for name, d, mx in parts:
            o = bpy.data.objects.new(f"serpme{i}.{name}", d)
            o.matrix_world = base @ mx
            o.hide_render = True
            s.collection.objects.link(o)
            seeds[o] = at
    for m in {o.data.materials[0] for o in [*room, *seeds]}:
        if m.name not in looks:
            looks[m.name] = dict(key=texture(m), model=True)
    flatten()
    bpy.context.view_layer.update()

    lit = [o for o in room if o.data.materials[0].name not in UNLIT]
    shell = [o for o in lit if "Light" in o.data.uv_layers and not o.name.startswith(WALL)]
    wall = [o for o in lit if o.name.startswith(WALL)]
    rest = [o for o in lit if o not in shell and o not in wall]
    flat = [o for o in rest if area(o) / len(o.data.vertices) > SPARSE and o.data.materials[0].name not in CORNERS]
    dense = [o for o in rest if o not in flat]
    atlases = [shell, wall, flat]
    say("eşya haritası", len(flat), "nesne", round(sum(map(area, flat)), 1), "m2; köşeye pişen", len(dense), "nesne", sum(len(o.data.vertices) for o in dense), "köşe")
    unwrap(flat, SIZES[2])
    say("açılım", round(time.time() - t0, 1), "sn")
    joined = [merged(a, f"harita{i}") for i, a in enumerate(atlases)]
    corners = merged(dense, "koseler")
    world = next(n for n in s.world.node_tree.nodes if n.type == "BACKGROUND").inputs[1]
    calm_maps, calm_light = bake_layer(s, "lamba", joined, corners, fire)
    keep, world.default_value = world.default_value, 0
    fire_maps, fire_light = bake_layer(s, "ates", joined, corners, calm)
    world.default_value = keep
    for tag, maps in (("fire", fire_maps), ("calm", calm_maps)):
        for i, px in enumerate(maps):
            save_webp(encode(px), OUT / f"{tag}{i}.webp")

    # Birleşik ağda köşeler nesnelerin sırasıyla durur
    own, k = {}, 0
    for o in dense:
        n = len(o.data.vertices)
        own[o.name] = dict(ates=fire_light[k:k + n], lamba=calm_light[k:k + n])
        k += n
    assert k == len(fire_light)

    def light(o):
        return "inst" if o in seeds else "none" if o not in lit else "vertex" if o in dense else next(i for i, a in enumerate(atlases) if o in a)
    # Aynı malzeme ve aynı ışık tek parça olur: çizim sayısı azalır. Rafların önündeki yüzey yalnız ışık içindi.
    kept = {}
    for o in [*(o for o in room if not (o in wall and o.name.endswith(".case"))), *seeds]:
        mat, how = o.data.materials[0].name, light(o)
        kept.setdefault((mat, how, o.name if how == "inst" else ""), []).append(o)
    blob, idx, table, base, at = [], [], [], 0, 0
    r3 = lambda p: [round(float(p[0]), 3), round(float(p[2]), 3), round(-float(p[1]), 3), *(round(float(v), 3) for v in p[3:])]  # noqa: E731
    for (mat, how, _), obs in kept.items():
        unit, uvs, start = 400 if mat == "ground" else 1500, 4096 if looks[mat].get("model") else 400 if mat == "ground" else 2048, at
        for o in obs:
            v, i = rows(o, own.get(o.name), unit, uvs)
            blob.append(v)
            idx.append(i + base)
            base += len(v)
            at += len(i)
        table.append(dict(mat=mat, light=how, start=start, count=at - start, unit=unit, uv=uvs) | (dict(at=[r3(q) for q in seeds[obs[0]]]) if how == "inst" else {}))
    data = np.concatenate(blob).tobytes() + np.concatenate(idx).astype("<u4").tobytes()
    (OUT / "cabin.bin").write_bytes(gzip.compress(bytes(data), 9, mtime=0))

    flip = lambda a: [round(v, 3) for v in (a[0], a[1], -a[3], -a[2], *a[4:])]  # noqa: E731
    hero = info["hero"]
    slots = [dict(kind="hero", w=hero["w"], h=hero["h"], at=r3(hero["at"]), face=[.9925, .1219, 0], floor=0)]
    slots += [dict(kind="box", w=.2, h=.3, at=r3((q["x"], q["y"], q["z"])), face=[0, .0872, .9962], floor=q["floor"]) for q in info["slots"]]
    spots = [q | dict(at=r3(q["at"]), size=[q["size"][0], q["size"][2], q["size"][1]]) | {k: r3(q[k]) for k in ("eye", "to") if k in q} for q in info["spots"]]
    looks = {k: {a: ([round(x, 3) for x in b] if isinstance(b, tuple) else b) for a, b in v.items()} for k, v in looks.items() if any(e["mat"] == k for e in table)}
    meta = dict(vertices=base, indices=at, lightMax=LIGHT_MAX, wall=info["wall"], slope=info["slope"], deck=info["deck"], yard=info["yard"], camp=r3(info["camp"]), bed=r3(info["bed"]), front=round(-info["front"], 4), fire=r3(info["fire"]), clock=r3(info["clock"]),
                flames=[r3(p) for p in info["flames"]], lamps=[r3(p) for p in info["lamps"]], solids=[flip(a) for a in info["solids"]], floors=[flip(a) for a in info["floors"]], stair=flip(info["stair"]),
                spots=spots, slots=slots, bays=info["bays"], trees=[[k, *r3(p), kk, v] for k, *p, kk, v in info["trees"]], looks=looks, meshes=table)
    (OUT / "cabin.json").write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8", newline="\n")
    say("BİTTİ", round(time.time() - t0), "sn", base, "köşe", at // 3, "üçgen", len(table), "parça", len(slots), "kapak yeri", {p.name: p.stat().st_size // 1024 for p in OUT.iterdir() if p.is_file()})


def save_webp(px, path):
    h, w, _ = px.shape
    img = bpy.data.images.new(path.stem, w, h, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(np.concatenate([px, np.ones((h, w, 1), np.float32)], 2).astype(np.float32).ravel())
    img.filepath_raw = str(path)
    img.file_format = "WEBP"
    img.save(quality=92)
