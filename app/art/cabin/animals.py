"""Evin hayvanları: hazır modeller sadeleşir, uygulamanın okuduğu hale gelir. Çalıştır:
  blender --background --factory-startup --python art/cabin/animals.py
Kaynaklar %USERPROFILE%/.kupalik/modeller altında durur (CC BY 4.0, adları uygulamada Ayarlar'da yazar):
  kedi: "Somali Cat Animated ver 1.2", DreamNoms; kus1: "Parakeet", 69.ash.lucas.69 (gövde); kus2: "Parakeet bird", FAKlR (açık kanatlar);
  el: @webxr-input-profiles/assets generic-hand (MIT).
Dokular ayrı webp olarak yazılır: uygulamanın güvenlik kuralı model dosyasının içindeki görseli açtırmaz."""
import math
import shutil
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

FROM, OUT = Path.home() / ".kupalik/modeller", Path(__file__).parents[2] / "src/main/room/assets"


def open_(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(FROM / name / f"{name}.glb"))
    for o in [o for o in bpy.data.objects if o.name.startswith("Icosphere")]:
        bpy.data.objects.remove(o)


def pick(obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def join(obs, name):
    pick(obs)
    if len(obs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = o.data.name = name
    return o


def paint(o, col):
    """Köşe rengi: `col(konum)` doğrusal renk verir."""
    a = o.data.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    a.data.foreach_set("color", np.array([(*col(v.co), 1) for v in o.data.vertices], np.float32).ravel())
    o.data.color_attributes.active_color = a


def image(img, name, size, tone=None):
    img.scale(*size) if tuple(img.size) != size else None
    px = np.empty(size[0] * size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    if tone:
        px[:, :3] = np.clip(tone(px[:, :3]), 0, 1)
    px[:, 3] = 1
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw, img.file_format = str(OUT / f"{name}.webp"), "WEBP"
    img.save(quality=88)


def export(name, obs, **k):
    pick(obs)
    bpy.ops.export_scene.gltf(filepath=str(OUT / f"{name}.glb"), export_format="GLB", use_selection=True, export_image_format="NONE", export_yup=True, export_vertex_color="ACTIVE", export_all_vertex_colors=False, export_active_vertex_color_when_no_material=True, **k)
    print("HAYVAN", name, (OUT / f"{name}.glb").stat().st_size // 1024, "KB", {o.name: len(o.data.vertices) for o in obs if o.type == "MESH"}, flush=True)


def by(*mats):
    return [o for o in bpy.data.objects if o.type == "MESH" and o.data.materials[0].name in mats]


def cat():
    open_("kedi")
    # Turuncusu kısılır: loş odada oyuncak gibi parlamasın
    grey = lambda c: c @ np.array([.3, .59, .11])  # noqa: E731
    image(by("SomaliTexture")[0].data.materials[0].node_tree.nodes["Principled BSDF"].inputs["Base Color"].links[0].from_node.image, "cat", (1024, 1024),
          lambda c: (grey(c)[:, None] + (c - grey(c)[:, None]) * .66) * np.array([.92, .90, .86]))
    for o in by("material_0", "Glass"):
        bpy.data.objects.remove(o)
    tail = min(by("SomaliTexture"), key=lambda o: len(o.data.vertices))
    pick([tail])
    m = tail.modifiers.new("yumusak", "SUBSURF")
    m.levels = 1
    bpy.ops.object.modifier_move_to_index(modifier="yumusak", index=0)
    bpy.ops.object.modifier_apply(modifier="yumusak")
    for o in by("material"):
        paint(o, lambda p: (.30, .20, .035))
    for o in by("Pupils.001"):
        paint(o, lambda p: (.003, .003, .003))
    fur, eyes, hair = join(by("SomaliTexture"), "fur"), join(by("material", "Pupils.001"), "eyes"), join(by("Whiskers"), "whiskers")
    paint(hair, lambda p: (.55, .5, .45))
    eyes.data.materials.clear()
    hair.data.materials.clear()
    arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    export("cat", [arm, fur, eyes, hair], export_animations=True, export_animation_mode="ACTIONS", export_optimize_animation_size=True)


def bird():
    # Açık kanatlar ikinci modelden: omuzdan kesilir, seyreltilir, birincinin tüylerine göre boyanır
    open_("kus2")
    wing = by("lambert5")[0]
    b = bmesh.new()
    b.from_mesh(wing.data)
    b.transform(wing.matrix_world)
    bmesh.ops.remove_doubles(b, verts=b.verts, dist=1e-4)
    bmesh.ops.delete(b, geom=[v for v in b.verts if v.co.x < .42], context="VERTS")
    # Yalnız en büyük parça kanattır
    parts, seen = [], set()
    for v in b.verts:
        if v in seen:
            continue
        todo, isle = [v], []
        seen.add(v)
        while todo:
            q = todo.pop()
            isle.append(q)
            for e in q.link_edges:
                w = e.other_vert(q)
                if w not in seen:
                    seen.add(w)
                    todo.append(w)
        parts.append(isle)
    parts.sort(key=len)
    bmesh.ops.delete(b, geom=[v for p in parts[:-1] for v in p], context="VERTS")
    top = [v.co for v in b.verts if v.co.x < .56]
    root = sum(top, Vector()) / len(top)
    b.transform(Matrix.Translation(-root))
    me = bpy.data.meshes.new("wing")
    b.to_mesh(me)
    print("HAYVAN kanat", len(me.vertices), "omuz", root[:], "kutu", [(round(min(v.co[i] for v in me.vertices), 2), round(max(v.co[i] for v in me.vertices), 2)) for i in range(3)], flush=True)
    verts, faces = [v.co[:] for v in me.vertices], [tuple(p.vertices) for p in me.polygons]
    open_("kus1")
    body = [o for o in bpy.data.objects if o.type == "MESH"]
    for o in body:
        mx = o.matrix_world.copy()
        o.parent = None
        o.modifiers.clear()
        o.vertex_groups.clear()
        o.data.transform(mx)
        o.matrix_world = Matrix()
    trunk = by("mat_1")[0]
    trunk.name = "body"
    img = lambda m: m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].links[0].from_node.image  # noqa: E731
    image(img(by("mat_1")[0].data.materials[0]), "bird", (256, 256), lambda c: c * .92)
    # Gözler tek renk
    eyes = join(by("mat_0", "mat_2"), "eyes")
    paint(eyes, lambda p: (.004, .004, .005))
    eyes.data.materials.clear()
    wings = []
    for s, name in ((1, "wingL"), (-1, "wingR")):
        me = bpy.data.meshes.new(name)
        me.from_pydata([(x * s, y, z) for x, y, z in verts], [], [f if s > 0 else f[::-1] for f in faces])
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        pick([o])
        m = o.modifiers.new("seyrek", "DECIMATE")
        m.ratio = min(1, 1400 / len(faces))
        bpy.ops.object.modifier_apply(modifier="seyrek")
        for p in o.data.polygons:
            p.use_smooth = True
        far = max(abs(v.co.x) for v in o.data.vertices)

        def feather(p):
            k = abs(p.x) / far
            bar = .5 + .5 * math.sin((p.z * 9 + k * 5) * 2.4)
            pale, dark = Vector((.16, .34, .68)), Vector((.012, .018, .04))
            return pale.lerp(dark, min(1, max(0, (k - .45) * 1.7) + bar * .35))
        paint(o, feather)
        o.location = (s * .30, -.42, .30)
        wings.append(o)
    export("bird", [trunk, eyes, *wings], export_animations=False, export_skins=False)


cat()
bird()
shutil.copy(FROM / "el/el.glb", OUT / "hand.glb")
