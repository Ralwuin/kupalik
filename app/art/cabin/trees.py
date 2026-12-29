"""Uzaktaki çamların resmi: Poly Haven'ın fir_sapling_medium modeli (CC0) iki yandan çekilir.
blender --background --factory-startup --python art/cabin/trees.py  ->  assets/cam.webp (3 ağaç x 2 yan, hücre 512 x 1024)"""
import bpy
import math
import numpy as np
from pathlib import Path
from mathutils import Vector

ROOM = Path(__file__).parents[2] / "src/main/room/assets"
W, H = 512, 1024
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(Path.home() / ".kupalik/modeller/fir_sapling_medium/fir_sapling_medium.gltf"))
s = bpy.context.scene
trees = sorted((o for o in s.objects if o.type == "MESH"), key=lambda o: o.name)
s.world = w = bpy.data.worlds.new("gok")
w.use_nodes = True
n = w.node_tree
bg = next(x for x in n.nodes if x.type == "BACKGROUND")
tc, sp, ramp = (n.nodes.new("ShaderNode" + k) for k in ("TexCoord", "SeparateXYZ", "ValToRGB"))
n.links.new(tc.outputs[0], sp.inputs[0])
n.links.new(sp.outputs[2], ramp.inputs[0])
n.links.new(ramp.outputs[0], bg.inputs[0])
a, b = ramp.color_ramp.elements
a.color, b.position, b.color = (.35, .35, .35, 1), .8, (1.5, 1.5, 1.5, 1)
p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "OPTIX"
p.get_devices()
for d in p.devices:
    d.use = d.type == "OPTIX"
s.render.engine, s.cycles.device, s.cycles.samples, s.cycles.use_denoising = "CYCLES", "GPU", 48, False
s.render.film_transparent, s.view_settings.view_transform = True, "Standard"
s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = W, H, 100
s.render.image_settings.file_format, s.render.image_settings.color_mode = "PNG", "RGBA"
cam = bpy.data.objects.new("kamera", bpy.data.cameras.new("kamera"))
cam.data.type = "ORTHO"
s.collection.objects.link(cam)
s.camera = cam
sheet, sizes = np.zeros((H, W * 6, 4), np.float32), []
for i, o in enumerate(trees[:3]):
    for q in trees:
        q.hide_render = q is not o
    pts = np.array([o.matrix_world @ v.co for v in o.data.vertices[:]][::50])
    lo, hi = pts.min(0), pts.max(0)
    mid, tall = (lo + hi) / 2, float(max(hi[2] - lo[2], 2 * (hi - lo)[:2].max())) * 1.02
    cam.data.ortho_scale = tall
    sizes.append(round(tall, 2))
    for k in range(2):
        t = k * math.pi / 2
        cam.location = Vector((mid[0] + 30 * math.sin(t), mid[1] - 30 * math.cos(t), lo[2] + tall / 2))
        cam.rotation_euler = (math.pi / 2, 0, t)
        s.render.filepath = str(Path(bpy.app.tempdir) / "cam.png")
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(s.render.filepath, check_existing=False)
        px = np.empty(W * H * 4, np.float32)
        img.pixels.foreach_get(px)
        sheet[:, (i * 2 + k) * W:(i * 2 + k + 1) * W] = px.reshape(H, W, 4)
    print("AGAC", o.name, sizes[-1], "en", (hi - lo)[:2], flush=True)
# Yaprak kenarında siyah iz kalmasın: saydam yerlere ortalama yeşil
al = sheet[..., 3:]
mean = (sheet[..., :3] * al).sum((0, 1)) / al.sum()
sheet[..., :3] = np.where(al > .02, sheet[..., :3], mean)
out = bpy.data.images.new("cam", W * 6, H, alpha=True)
out.pixels.foreach_set(sheet.ravel())
out.filepath_raw, out.file_format = str(ROOM / "cam.webp"), "WEBP"
out.save(quality=74)
print("AGAC BİTTİ", sizes, (ROOM / "cam.webp").stat().st_size // 1024, "KB")
