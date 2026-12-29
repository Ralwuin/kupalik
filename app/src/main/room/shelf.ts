// Kitaplıktaki sırtlar: platin olmayan oyunların kutuları, aralarında ve üst raflarda eski kitaplar.
import * as T from "three";
import plan from "./assets/cabin.json";
import type { GameRow } from "../api";
import { bake, type Light } from "./cabin";
import { shelve, type Slot } from "./layout";

/** Sırt resimleri tek büyük sayfada durur. */
const CELL = { w: 48, h: 320 }, COLS = 85, ROWS = 12, SHEET = { w: COLS * CELL.w, h: ROWS * CELL.h };
const BOOKS = 30, GAMES = COLS * ROWS - BOOKS;
const FACE = '"Archivo", "Segoe UI", sans-serif';
/** Oyun kutularının renkleri: koyu, birbirine yakın tonlar; oda karnaval gibi görünmesin. */
const CASES = ["#2f434f", "#54332d", "#3a4c33", "#473a58", "#5e4828", "#2c3b36", "#454549", "#5d3039", "#334963", "#52523f", "#43362b", "#375159"];
const CLOTH = ["#4a1d17", "#23331f", "#3b2414", "#1c2a3a", "#5a4326", "#2e1a12", "#402a3a", "#1f3330", "#6a5534", "#332b22"];

export interface Shelf {
  object: T.Object3D;
  /** Işının değdiği oyunun listedeki sırası ve uzaklığı. */
  /** `up`: üst katta durulup durulmadığı. */
  hit: (ray: T.Raycaster, up: boolean) => { game: number; far: number } | null;
  /** Gösterilen kutu raftan bir parmak çıkar. */
  point: (game: number | null) => void;
  dispose: () => void;
}

function gameSpine(c: CanvasRenderingContext2D, name: string, seed: number) {
  const { w, h } = CELL;
  c.fillStyle = CASES[seed % CASES.length];
  c.fillRect(0, 0, w, h);
  c.fillStyle = "rgba(255, 240, 215, .16)";
  c.fillRect(0, 0, w, 20);
  c.fillRect(0, h - 9, w, 2);
  c.save();
  c.translate(w / 2, 32);
  c.rotate(Math.PI / 2);
  let size = 25;
  const room = h - 52;
  c.font = `600 ${size}px ${FACE}`;
  while (size > 15 && c.measureText(name).width > room) c.font = `600 ${--size}px ${FACE}`;
  let text = name;
  while (text.length > 3 && c.measureText(text).width > room) text = `${text.slice(0, -2).trimEnd()}…`;
  c.fillStyle = "#ece2cf";
  c.fillText(text, 0, size * 0.36);
  c.restore();
}

function bookSpine(c: CanvasRenderingContext2D, seed: number) {
  const { w, h } = CELL;
  const r = (k: number) => { const x = Math.sin(seed * 37.7 + k * 11.3) * 43758.5; return x - Math.floor(x); };
  c.fillStyle = CLOTH[seed % CLOTH.length];
  c.fillRect(0, 0, w, h);
  // Yıpranmış bez.
  for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(${r(i) > 0.5 ? "255,230,190" : "0,0,0"}, ${0.02 + r(i + 200) * 0.05})`; c.fillRect(r(i + 1) * w, r(i + 2) * h, 1 + r(i + 3) * 3, 4 + r(i + 4) * 40); }
  c.fillStyle = "rgba(168, 128, 66, .75)";
  const lines = seed % 3 === 0 ? [26, 30, 78, 236, 284, 288] : seed % 3 === 1 ? [40, 96, 100, 262] : [22, 296];
  for (const y of lines) c.fillRect(0, y, w, 1.6);
  if (seed % 3 === 0) { c.fillStyle = "rgba(10, 5, 3, .45)"; c.fillRect(0, 34, w, 40); }
  if (seed % 4 === 1) { c.fillStyle = "rgba(168, 128, 66, .7)"; c.beginPath(); c.moveTo(w / 2, 158); c.lineTo(w / 2 + 6, 168); c.lineTo(w / 2, 178); c.lineTo(w / 2 - 6, 168); c.fill(); }
}

/** Boyu 1 olan sırt: önü hafif bombeli, arkası ve altı yok. */
function spineShape() {
  const p: number[] = [], uv: number[] = [], n: number[] = [], index: number[] = [];
  const N = 5, bulge = (x: number) => 0.5 - 0.035 * (2 * x) ** 4;
  const quad = (at: number[][], uvs: number[][], normals: number[][]) => {
    const k = p.length / 3;
    at.forEach((v, i) => { p.push(...v); uv.push(...uvs[i]); n.push(...normals[i]); });
    index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  for (let i = 0; i < N; i++) {
    const [a, b] = [i / N - 0.5, (i + 1) / N - 0.5];
    const turn = (x: number) => { const s = 0.28 * (2 * x) ** 3; return new T.Vector3(s * 5, 0, 1).normalize().toArray(); };
    quad([[a, 0, bulge(a)], [b, 0, bulge(b)], [b, 1, bulge(b)], [a, 1, bulge(a)]], [[a + 0.5, 0], [b + 0.5, 0], [b + 0.5, 1], [a + 0.5, 1]], [turn(a), turn(b), turn(b), turn(a)]);
  }
  const z = bulge(0.5), edge = [[0.06, 0], [0.06, 0], [0.06, 1], [0.06, 1]];
  quad([[0.5, 0, z], [0.5, 0, -0.5], [0.5, 1, -0.5], [0.5, 1, z]], edge, Array(4).fill([1, 0, 0]) as number[][]);
  quad([[-0.5, 0, -0.5], [-0.5, 0, z], [-0.5, 1, z], [-0.5, 1, -0.5]], edge, Array(4).fill([-1, 0, 0]) as number[][]);
  quad([[-0.5, 1, z], [0.5, 1, z], [0.5, 1, -0.5], [-0.5, 1, -0.5]], Array(4).fill([0.06, 0.5]) as number[][], Array(4).fill([0, 1, 0]) as number[][]);
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(p, 3));
  g.setAttribute("normal", new T.Float32BufferAttribute(n, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

/** `covers`: şu an öne dönük kapak duran gözler. */
export function openShelf(games: GameRow[], covers: Slot[], light: Light, anisotropy: number): Shelf {
  const spines = shelve(plan.bays, covers, games.length, plan.floors[0][4]);
  // Raflara sığmayan oyunlar için sırt çizilmez.
  const placed = spines.filter((s) => s.game !== null).length;
  const loft = plan.floors[0][4];
  const made: { dispose: () => void }[] = [];
  const keep = <X extends { dispose: () => void }>(x: X) => (made.push(x), x);
  const object = new T.Group();
  const meshes: { im: T.InstancedMesh; of: typeof spines }[] = [];
  for (let sheet = 0; sheet === 0 || sheet * GAMES < placed; sheet++) {
    const mine = spines.filter((s) => (s.game === null ? sheet === 0 : Math.floor(s.game / GAMES) === sheet));
    const canvas = Object.assign(document.createElement("canvas"), { width: SHEET.w, height: SHEET.h });
    const c = canvas.getContext("2d")!;
    const cell = (i: number, draw: () => void) => {
      c.save();
      c.translate((i % COLS) * CELL.w, Math.floor(i / COLS) * CELL.h);
      c.beginPath();
      c.rect(0, 0, CELL.w, CELL.h);
      c.clip();
      draw();
      c.restore();
    };
    for (let i = 0; i < BOOKS; i++) cell(i, () => bookSpine(c, i));
    games.slice(sheet * GAMES, (sheet + 1) * GAMES).forEach((g, i) => cell(BOOKS + i, () => gameSpine(c, g.name, [...g.gameId].reduce((h, x) => (h * 31 + x.charCodeAt(0)) >>> 0, 7))));
    const map = keep(new T.CanvasTexture(canvas));
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = anisotropy;
    const m = keep(new T.MeshStandardMaterial({ map, roughness: 0.72 }));
    bake(m, "wall", light);
    const lit = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => {
      lit(s, r);
      s.vertexShader = s.vertexShader.replace("#include <common>", "attribute vec2 aCell;\n#include <common>")
        .replace("#include <uv_vertex>", `#include <uv_vertex>\nvMapUv = aCell + (vMapUv * 0.94 + 0.03) * vec2(${(CELL.w / SHEET.w).toFixed(6)}, ${(CELL.h / SHEET.h).toFixed(6)});`);
    };
    m.customProgramCacheKey = () => "spine";
    const geo = keep(spineShape());
    geo.setAttribute("aCell", new T.InstancedBufferAttribute(Float32Array.from(mine.flatMap((s, i) => {
      const k = s.game === null ? (i * 7 + Math.floor(s.x * 90)) % BOOKS : BOOKS + (s.game % GAMES);
      return [(k % COLS) / COLS, 1 - (Math.floor(k / COLS) + 1) / ROWS];
    })), 2));
    const im = keep(new T.InstancedMesh(geo, m, mine.length));
    const [at, turn, up] = [new T.Matrix4(), new T.Quaternion(), new T.Vector3(0, 0, 1)];
    mine.forEach((s, i) => im.setMatrixAt(i, at.compose(new T.Vector3(s.x, s.y, plan.front - 0.012 - s.d / 2), turn.setFromAxisAngle(up, s.tilt), new T.Vector3(s.w, s.h, s.d))));
    im.computeBoundingSphere();
    object.add(im);
    meshes.push({ im, of: mine });
  }
  let out: number | null = null;
  const slide = (game: number, by: number) => {
    const { im, of } = meshes[Math.floor(game / GAMES)];
    const i = of.findIndex((s) => s.game === game);
    if (i < 0) return;
    const m = new T.Matrix4();
    im.getMatrixAt(i, m);
    m.elements[14] += by;
    im.setMatrixAt(i, m);
    im.instanceMatrix.needsUpdate = true;
  };
  return {
    object,
    hit(ray, up) {
      let best: { game: number; far: number } | null = null;
      for (const { im, of } of meshes) for (const h of ray.intersectObject(im, false)) {
        const { game, y } = of[h.instanceId!];
        // Döşemenin öbür yanındaki raf görünmez.
        if (y > loft !== up) continue;
        // Öndeki bir kitapsa arkasındaki oyun gösterilmez.
        if (!best || h.distance < best.far) best = { game: game ?? -1, far: h.distance };
      }
      return best && best.game >= 0 ? best : null;
    },
    point(game) {
      if (game === out) return;
      if (out !== null) slide(out, -0.03);
      if (game !== null) slide(game, 0.03);
      out = game;
    },
    dispose() { for (const m of made) m.dispose(); },
  };
}
