"""Üçgen evin taranmış modellerini ve dokularını Poly Haven'dan (CC0) indirir: yaklaşık 305 MB, depoya girmez.
python art/cabin/fetch.py"""
import concurrent.futures as cf
import hashlib
import json
import urllib.request
from pathlib import Path

DEST = Path.home() / ".kupalik/modeller"
MODELS = """mid_century_lounge_chair modern_arm_chair_01 Ottoman_01 sofa_02 Rockingchair_01 modern_coffee_table_01 side_table_01 wooden_picnic_table
Lantern_01 wooden_lantern_01 vintage_oil_lamp vintage_grandfather_clock_01 stone_fire_pit book_encyclopedia_set_01 throw_pillows_01 Ukulele_01
gaming_console Television_01 cassette_player chess_set tea_set_01 potted_plant_01 potted_plant_02 potted_plant_04 fern_02 wicker_basket_02
fir_sapling_medium fir_sapling tree_stump_01 boulder_01 rock_moss_set_01 wooden_axe rubber_boots hanging_picture_frame_01 fancy_picture_frame_01
wine_barrel_01 vintage_suitcase desk_lamp_arm_01 horse_statue_01""".split()
TEXTURES = """japanese_cedar_planks wood_floor_deck plank_flooring_04 black_painted_planks rustic_stone_wall_02 forest_floor brown_leather
roof_slates_02 oak_wood_planks pine_bark""".split()


def read(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "asset-browser/1.0"}), timeout=60).read()


def listing(job):
    """Bir varlığın dosyaları: (adres, yer, md5). Dosya yolları kendi klasöründen çıkamaz."""
    name, res = job
    g, root = json.loads(read(f"https://api.polyhaven.com/files/{name}"))["gltf"][res]["gltf"], (DEST / name).resolve()
    out = [(g["url"], root / f"{name}.gltf", g["md5"])]
    for path, x in g["include"].items():
        p = (root / path).resolve()
        assert root in p.parents, path
        out.append((x["url"], p, x["md5"]))
    return out


def fetch(job):
    url, path, md5 = job
    assert url.startswith("https://dl.polyhaven.org/"), url
    if path.exists() and hashlib.md5(path.read_bytes()).hexdigest() == md5:
        return 0
    data = read(url)
    assert hashlib.md5(data).hexdigest() == md5, f"bozuk indi: {url}"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    return len(data)


if __name__ == "__main__":
    with cf.ThreadPoolExecutor(8) as pool:
        files = [f for fs in pool.map(listing, [(m, "1k") for m in MODELS] + [(t, "2k") for t in TEXTURES]) for f in fs]
        print(len(files), "dosya,", round(sum(pool.map(fetch, files)) / 1e6, 1), "MB yeni indi")
