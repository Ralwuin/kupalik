// Kupa odasının planı: hangi platin hangi göze konur, nerede yürünür, bir oyunun karşısında nerede durulur.
// Ölçüler metre; x sağa, y yukarı, z girişten şömineye doğru azalır. Odanın kendisi art/cabin'de kurulur.
import type { GameRow } from "../api";
import { hasRealDate } from "../profile/timeline";

export type Vec3 = [number, number, number];
/** Raftaki göz ya da şöminenin üstündeki baş köşe. `face`: gözün baktığı yön. En iyi yerler listenin başında. */
export interface Slot { kind: string; w: number; h: number; at: number[]; face: number[]; fire: number[]; calm: number[] }
export interface Plan {
  size: number[];
  /** Eşyaların kapladığı yer: [x0, x1, z0, z1, y0, y1] */
  solids: number[][];
  /** Zeminin üstündeki katlar: [x0, x1, z0, z1, y] */
  floors: number[][];
  /** +x yönünde çıkan merdiven: [x0, x1, z0, z1, boy] */
  stair: number[];
}
/** `floor`: ayağın bastığı yükseklik; `y` gözün yüksekliği. */
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; floor: number }
export interface Foot { x: number; z: number; floor: number }
/** Oturulan, çalınan, bakılan şeyler. `eye`, `to`: oturunca gözün yeri ve baktığı nokta. */
export interface Spot { id: string; at: number[]; size: number[]; eye?: number[]; to?: number[] }
export interface Exhibit { game: GameRow; /** Kaçıncı platin; tarihi bilinmeyen varsa null. */ no: number | null }

/** Kupa odasına özel kayıtlar: baş köşedeki oyun ve kitapların içindeki notlar (oyun → not). */
export interface RoomData { hero: string | null; notes: Record<string, string> }
export const EYE = 1.62;
/** Gezenin gövdesi: duvara ve eşyaya bundan fazla yaklaşılmaz. */
const BODY = 0.24;
export const ENTRANCE: Pose = { x: 0.15, y: EYE, z: 3.3, yaw: 0.06, pitch: 0.02, floor: 0 };

/** Yeniden eskiye platinler; baş köşeye seçilen oyun en önde. Gizlenen oyunlar odaya girmez. */
export function exhibits(rows: GameRow[], hero: string | null = null): Exhibit[] {
  const at = (g: GameRow) => (g.platinumAt && hasRealDate(g.platinumAt) ? new Date(g.platinumAt).getTime() : -Infinity);
  const plats = rows.filter((g) => g.isPlatinum && !g.hidden);
  const list = [...plats].sort((a, b) => { const [x, y] = [at(a), at(b)]; return x === y ? 0 : y - x; });
  const known = list.every((g) => at(g) > -Infinity);
  const all = list.map((game, i) => ({ game, no: known ? list.length - i : null }));
  const first = all.find((e) => e.game.gameId === hero);
  return first ? [first, ...all.filter((e) => e !== first)] : all;
}

/** Baş köşe hep durur, öbür gözler sayfa sayfa değişir. */
export const pageCount = (n: number, places: number) => Math.max(1, Math.ceil((n - 1) / (places - 1)));
export const onPage = <X>(list: X[], page: number, places: number): X[] => [...list.slice(0, 1), ...list.slice(1 + page * (places - 1), 1 + (page + 1) * (places - 1))];
/** Listedeki sıranın sayfası ve gözü; baş köşedeki her sayfadadır. */
export const placeOf = (i: number, page: number, places: number) => (i === 0 ? { page, slot: 0 } : { page: Math.floor((i - 1) / (places - 1)), slot: ((i - 1) % (places - 1)) + 1 });
/** Sayfadaki gözün listedeki sırası. */
export const indexOf = (slot: number, page: number, places: number) => (slot === 0 ? 0 : page * (places - 1) + slot);

/** Bir adımda çıkılan ve inilen en çok yükseklik. */
const UP = 0.3, DOWN = 0.45;
/** Buraya basınca ayağın duracağı yükseklik; boşluksa null. */
function ground(x: number, z: number, floor: number, p: Plan): number | null {
  const on = [0];
  for (const [x0, x1, z0, z1, y] of p.floors) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) on.push(y);
  const [x0, x1, z0, z1, rise] = p.stair;
  if (x >= x0 && x <= x1 && z >= z0 && z <= z1) on.push((rise * (x - x0)) / (x1 - x0));
  const y = Math.max(...on.filter((v) => v <= floor + UP));
  return y < floor - DOWN ? null : y;
}

const blocked = (x: number, z: number, floor: number, p: Plan) =>
  Math.abs(x) > p.size[0] - 0.1 - BODY || Math.abs(z) > p.size[1] - 0.1 - BODY || ground(x, z, floor, p) === null ||
  p.solids.some(([x0, x1, z0, z1, y0, y1]) => x > x0 - BODY && x < x1 + BODY && z > z0 - BODY && z < z1 + BODY && y1 > floor + UP && y0 < floor + 1.7);

/** Bir adım; engele çarpınca onun boyunca kayılır, merdivende yükselinir. */
export function step(at: Foot, dx: number, dz: number, plan: Plan): Foot {
  // Uzun adım parçalara bölünür, ince eşyanın içinden geçilmez.
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
  let { x, z, floor } = at;
  for (let i = 0; i < n; i++) {
    if (!blocked(x + dx / n, z, floor, plan)) x += dx / n;
    floor = ground(x, z, floor, plan) ?? floor;
    if (!blocked(x, z + dz / n, floor, plan)) z += dz / n;
    floor = ground(x, z, floor, plan) ?? floor;
  }
  return { x, z, floor };
}

/** Aynı kattaki en yakın boş yer: kamera bir oyuna süzülürken eşyanın içinden geçer, orada bırakılırsa yürünemez. */
export function settle({ x, z, floor }: Foot, plan: Plan): Foot {
  for (let r = 0; r < 3; r += 0.05) for (let i = 0; i < 32; i++) {
    const [a, b] = [x + Math.sin((i * Math.PI) / 16) * r, z + Math.cos((i * Math.PI) / 16) * r];
    if (!blocked(a, b, floor, plan)) return { x: a, z: b, floor: ground(a, b, floor, plan) ?? floor };
  }
  return { x: ENTRANCE.x, z: ENTRANCE.z, floor: 0 };
}

/** Oturunca gözün yeri ve yönü. */
export function seated(s: Spot, floor: number): Pose {
  const [e, to] = [s.eye!, s.to!];
  const [dx, dy, dz] = [to[0] - e[0], to[1] - e[1], to[2] - e[2]];
  return { x: e[0], y: e[1], z: e[2], yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)), floor };
}

/** Gözün tam karşısı. */
export function facing(s: Slot): Pose {
  const far = s.kind === "hero" ? 1.35 : 0.86;
  const len = Math.hypot(s.face[0], s.face[2]);
  const [nx, nz] = [s.face[0] / len, s.face[2] / len];
  // Oyun ekranın ortasının biraz üstünde durur: altta künyesi var.
  const y = s.at[1] - (s.kind === "hero" ? 0.12 : 0.05);
  return { x: s.at[0] + nx * far, y, z: s.at[2] + nz * far, yaw: Math.atan2(nx, nz), pitch: 0, floor: 0 };
}

/** Açıyı en kısa yoldan döndürmek için `to`nun `from`a en yakın eşi. */
export const nearTurn = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
