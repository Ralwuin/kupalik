"""Uygulamanın dokuları: Poly Haven'dan (CC0) indirilen taramaları küçültür. Pişirmeden sonra: python art/cabin/textures.py
<ad>.webp renk; <ad>_n.webp yüzey: kırmızı ve yeşil kabartma, mavi pürüz."""
import json
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image

ROOM = Path(__file__).parents[2] / "src/main/room/assets"
OUT, FROM = ROOM / "doku", Path.home() / ".kupalik/modeller"
# Yakından görülen büyük eşyalar; öbürleri yarı boyda yeter.
LARGE = {"sofa_02", "mid_century_lounge_chair", "modern_arm_chair_01_pillow", "modern_coffee_table_01", "vintage_grandfather_clock_01", "Rockingchair_01", "Ukulele_01", "wooden_picnic_table_top", "chess_set_board"}


def find(key, *kinds):
    return next((p for k in kinds for p in FROM.glob(f"*/textures/{key}_{k}_?k.jpg")), None)


def one(key, model):
    n = 512 if model and key not in LARGE else 1024
    size = lambda p, mode="RGB": Image.open(p).convert(mode).resize((n, n), Image.LANCZOS)  # noqa: E731
    size(find(key, "diff", "albedo")).save(OUT / f"{key}.webp", quality=82, method=6)
    nor, rough = find(key, "nor_gl"), find(key, "rough", "arm")
    a = np.array(size(nor)) if nor else np.full((n, n, 3), 128, np.uint8)
    a[..., 2] = np.array(size(rough))[..., 1] if rough else 200
    Image.fromarray(a).save(OUT / f"{key}_n.webp", quality=84, method=6)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    looks = json.loads((ROOM / "cabin.json").read_text(encoding="utf-8"))["looks"]
    want = {v["key"]: v.get("model", False) for v in looks.values() if "key" in v}
    for p in OUT.glob("*.webp"):
        if p.stem.removesuffix("_n") not in want:
            p.unlink()
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(lambda kv: one(*kv), want.items()))
    print(len(want), "malzeme,", sum(p.stat().st_size for p in OUT.iterdir()) // 1024, "KB")
