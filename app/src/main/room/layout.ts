// Kupa odasının planı: hangi platin hangi göze konur, nerede yürünür, bir oyunun karşısında nerede durulur.
// Ölçüler metre; x sağa, y yukarı, z cam cepheden kitaplığa doğru azalır. Odanın kendisi art/cabin'de kurulur.
import type { GameRow } from "../api";
import { hasRealDate } from "../profile/timeline";
import house from "./assets/cabin.json";

export type Vec3 = [number, number, number];
/** Raftaki göz ya da şöminenin üstündeki baş köşe. `face`: gözün baktığı yön. En iyi yerler listenin başında. */
export interface Slot { kind: string; w: number; h: number; at: number[]; face: number[]; /** Önünde durulan katın yüksekliği. */ floor: number }
export interface Plan {
  /** Üçgen gövde: tabanda yarı en, tepe yüksekliği. */
  wall: number[];
  /** Çatının ön ucu verandanın üstüne taşar: [yarı en, tepe, z]. */
  slope: number[];
  /** Verandanın yarı eni ve ön kenarı. */
  deck: number[];
  /** Verandanın bir basamak altındaki açıklık: orta x, z, yarı enler, yükseklik. Köşeleri yuvarlaktır (house.py cleared). */
  yard?: number[];
  /** Kitaplığın yüzü. */
  front: number;
  /** Eşyaların kapladığı yer: [x0, x1, z0, z1, y0, y1] */
  solids: number[][];
  /** Zeminin üstündeki katlar: [x0, x1, z0, z1, y] */
  floors: number[][];
  /** Kitaplığa doğru (-z) çıkan merdiven: [x0, x1, z0, z1, boy] */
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
const BODY = 0.24, HEAD = 1.6;
export const ENTRANCE: Pose = { x: -0.1, y: EYE, z: 6.7, yaw: 0, pitch: 0.04, floor: 0 };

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

/** Platin olmayan oyunlar, ada göre; kitaplıkta sırtları görünür. */
export const shelved = (rows: GameRow[]) => rows.filter((g) => !g.isPlatinum && !g.hidden).sort((a, b) => a.name.localeCompare(b.name));

/** Baş köşe hep durur, öbür gözler sayfa sayfa değişir. */
export const pageCount = (n: number, places: number) => Math.max(1, Math.ceil((n - 1) / (places - 1)));
export const onPage = <X>(list: X[], page: number, places: number): X[] => [...list.slice(0, 1), ...list.slice(1 + page * (places - 1), 1 + (page + 1) * (places - 1))];
/** Listedeki sıranın sayfası ve gözü; baş köşedeki her sayfadadır. */
export const placeOf = (i: number, page: number, places: number) => (i === 0 ? { page, slot: 0 } : { page: Math.floor((i - 1) / (places - 1)), slot: ((i - 1) % (places - 1)) + 1 });
/** Sayfadaki gözün listedeki sırası. */
export const indexOf = (slot: number, page: number, places: number) => (slot === 0 ? 0 : page * (places - 1) + slot);

/** Bir adımda çıkılan ve inilen en çok yükseklik. */
const UP = 0.3, DOWN = 0.45;
/** Kat olmayan yerde zeminin yüksekliği: ev ve veranda 0, önündeki toprak bir basamak aşağıda. */
const base = (z: number, p: Plan) => (p.yard && z > p.deck[1] ? p.yard[4] : 0);
/** Buraya basınca ayağın duracağı yükseklik; boşluksa null. */
function ground(x: number, z: number, floor: number, p: Plan): number | null {
  const on = [base(z, p)];
  for (const [x0, x1, z0, z1, y] of p.floors) if (x >= x0 && x <= x1 && z >= z0 && z <= z1) on.push(y);
  const [x0, x1, z0, z1, rise] = p.stair;
  if (x >= x0 && x <= x1 && z >= z0 && z <= z1) on.push((rise * (z1 - z)) / (z1 - z0));
  const y = Math.max(...on.filter((v) => v <= floor + UP));
  return y < floor - DOWN ? null : y;
}

/** Eğik duvarın altında başın sığdığı en geniş yer; çatının önündeki verandada korkuluk. */
const reach = (z: number, head: number, p: Plan) => (z > p.slope[2] ? p.deck[0] : p.wall[0] * (1 - head / p.wall[1]) - 0.06);
const outside = (x: number, z: number, body: number, p: Plan) =>
  z > p.deck[1] - body ? !p.yard || ((x - p.yard[0]) / (p.yard[2] - body)) ** 4 + ((z - p.yard[1]) / (p.yard[3] - body)) ** 4 > 1 : false;
/** Buraya sığılmaz mı. `body` ve `head`: gövdenin yarı eni ve başın yüksekliği (kedininki küçüktür). */
export const blocked = (x: number, z: number, floor: number, p: Plan, body = BODY, head = HEAD, up = UP) =>
  (z > p.deck[1] - body ? outside(x, z, body, p) : Math.abs(x) > reach(z, floor + head, p) - body) || z < p.front + body || ground(x, z, floor, p) === null ||
  p.solids.some(([x0, x1, z0, z1, y0, y1]) => x > x0 - body && x < x1 + body && z > z0 - body && z < z1 + body && y1 > floor + up && y0 < floor + head + 0.1);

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
export function seated(s: Spot, plan: Plan): Pose {
  const floor = Math.max(base(s.at[2], plan), ...plan.floors.map((f) => f[4]).filter((y) => y < s.at[1]));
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
  return { x: s.at[0] + nx * far, y, z: s.at[2] + nz * far, yaw: Math.atan2(nx, nz), pitch: 0, floor: s.floor };
}

/** Açıyı en kısa yoldan döndürmek için `to`nun `from`a en yakın eşi. */
export const nearTurn = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Raftaki sırt: oyunun kutusu ya da (game null) eski bir kitap. `y` altı, `x` ortası. */
export interface Spine { x: number; y: number; w: number; h: number; d: number; tilt: number; game: number | null }
const chance = (a: number, b: number) => { const v = Math.sin(a * 127.1 + b * 311.7 + 1.3) * 43758.5453; return v - Math.floor(v); };
/** Öne dönük kapağın rafta kapladığı yarı en. */
const COVER = 0.113;

/** Kapakların arasını sırtlarla doldurur: oyunlar göz hizasındaki gözlere alfabetik dizilir, kalan gözlerde kitaplar durur. */
export function shelve(bays: number[][], covers: Slot[], games: number, loft: number): Spine[] {
  const fill = (n: number, isGame: boolean): Spine[] => {
    const [x0, x1, y] = bays[n];
    const mine = covers.filter((s) => s.kind !== "hero" && Math.abs(s.at[1] - y - 0.157) < 0.02 && s.at[0] > x0 && s.at[0] < x1).map((s) => s.at[0]).sort((a, b) => a - b);
    const out: Spine[] = [];
    [...mine, Infinity].forEach((c, k) => {
      let x = k ? mine[k - 1] + COVER : x0;
      const end = Math.min(c - COVER, x1), loose = !isGame && chance(n, k + 50) < 0.4 && end - x > 0.3;
      for (let i = 0; ; i++) {
        const [a, b, e] = [chance(n * 7 + k, i), chance(n * 7 + k + 0.5, i), chance(n * 7 + k + 0.7, i)];
        const w = isGame ? 0.033 + a * 0.008 : 0.02 + a * 0.03, h = isGame ? 0.268 + b * 0.014 : 0.2 + b * 0.085;
        if (x + w > end - (loose ? 0.11 : 0)) {
          // Sıranın sonundaki kitap yanındakine yaslanır.
          if (loose && i) out.push({ x: x + w / 2 + h * 0.13, y, w, h, d: 0.17, tilt: 0.26, game: null });
          break;
        }
        out.push({ x: x + w / 2, y, w, h, d: isGame ? 0.178 + e * 0.01 : 0.14 + e * 0.045, tilt: 0, game: isGame ? 0 : null });
        x += w + 0.0012;
      }
    });
    return out;
  };
  const up = (n: number) => (bays[n][2] > loft ? loft : 0);
  const far = (n: number) => Math.abs(bays[n][2] + 0.14 - up(n) - 1.35) + Math.abs(bays[n][0] + bays[n][1]) * 0.09 + (up(n) ? 0.5 : 0);
  const order = bays.map((_, i) => i).sort((a, b) => far(a) - far(b));
  const chosen: number[] = [];
  for (let room = 0; room < games && order.length; ) { const n = order.shift()!; chosen.push(n); room += fill(n, true).length; }
  let next = 0;
  chosen.sort((a, b) => up(a) - up(b) || bays[b][2] - bays[a][2] || bays[a][0] - bays[b][0]);
  return [...chosen.flatMap((n) => fill(n, true).map((s) => ({ ...s, game: next < games ? next++ : null }))), ...order.flatMap((n) => fill(n, false))];
}

/** Odada kullanılan her şey: evin eşyaları ve (yeri durmadan değişen) kedi. Kedi hep sonuncudur. */
export const THINGS: Spot[] = [...(house.spots as Spot[]), { id: "cat", at: [0, 0.2, 0], size: [0.45, 0.4, 0.45] }];
