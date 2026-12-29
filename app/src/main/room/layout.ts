// Kupa odasının planı: hangi platin hangi göze konur, nerede yürünür, bir oyunun karşısında nerede durulur.
// Ölçüler metre; x sağa, y yukarı, z girişten şömineye doğru azalır. Odanın kendisi art/cabin'de kurulur.
import type { GameRow } from "../api";
import { hasRealDate } from "../profile/timeline";

export type Vec3 = [number, number, number];
/** Raftaki göz ya da şöminenin üstündeki baş köşe. `face`: gözün baktığı yön. En iyi yerler listenin başında. */
export interface Slot { kind: string; w: number; h: number; at: number[]; face: number[]; fire: number[]; calm: number[] }
export interface Plan { size: number[]; /** Eşyaların kapladığı yer: [x0, x1, z0, z1] */ solids: number[][] }
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number }
export interface Exhibit { game: GameRow; /** Kaçıncı platin; tarihi bilinmeyen varsa null. */ no: number | null }

export const EYE = 1.62;
/** Gezenin gövdesi: duvara ve eşyaya bundan fazla yaklaşılmaz. */
const BODY = 0.24;
export const ENTRANCE: Pose = { x: 0.95, y: EYE, z: 2.75, yaw: 0.2, pitch: -0.04 };

/** Yeniden eskiye platinler; gizlenen oyunlar odaya girmez. */
export function exhibits(rows: GameRow[]): Exhibit[] {
  const at = (g: GameRow) => (g.platinumAt && hasRealDate(g.platinumAt) ? new Date(g.platinumAt).getTime() : -Infinity);
  const plats = rows.filter((g) => g.isPlatinum && !g.hidden);
  const list = [...plats].sort((a, b) => { const [x, y] = [at(a), at(b)]; return x === y ? 0 : y - x; });
  const known = list.every((g) => at(g) > -Infinity);
  return list.map((game, i) => ({ game, no: known ? list.length - i : null }));
}

const blocked = (x: number, z: number, p: Plan) =>
  Math.abs(x) > p.size[0] - 0.1 - BODY || Math.abs(z) > p.size[1] - 0.1 - BODY || p.solids.some(([x0, x1, z0, z1]) => x > x0 - BODY && x < x1 + BODY && z > z0 - BODY && z < z1 + BODY);

/** Bir adım; engele çarpınca onun boyunca kayılır. */
export function step(at: { x: number; z: number }, dx: number, dz: number, plan: Plan): { x: number; z: number } {
  // Uzun adım parçalara bölünür, ince eşyanın içinden geçilmez.
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
  let { x, z } = at;
  for (let i = 0; i < n; i++) {
    if (!blocked(x + dx / n, z, plan)) x += dx / n;
    if (!blocked(x, z + dz / n, plan)) z += dz / n;
  }
  return { x, z };
}

/** En yakın boş yer: kamera bir oyuna süzülürken eşyanın içinden geçer, orada bırakılırsa yürünemez. */
export function settle(at: { x: number; z: number }, plan: Plan): { x: number; z: number } {
  if (!blocked(at.x, at.z, plan)) return { x: at.x, z: at.z };
  for (let r = 0.05; r < 3; r += 0.05) for (let i = 0; i < 32; i++) {
    const [x, z] = [at.x + Math.sin((i * Math.PI) / 16) * r, at.z + Math.cos((i * Math.PI) / 16) * r];
    if (!blocked(x, z, plan)) return { x, z };
  }
  return { x: ENTRANCE.x, z: ENTRANCE.z };
}

/** Gözün tam karşısı. */
export function facing(s: Slot): Pose {
  const far = s.kind === "hero" ? 1.35 : 0.66;
  const len = Math.hypot(s.face[0], s.face[2]);
  const [nx, nz] = [s.face[0] / len, s.face[2] / len];
  // Oyun ekranın ortasının biraz üstünde durur: altta künyesi var.
  const y = s.at[1] - (s.kind === "hero" ? 0.12 : 0.05);
  return { x: s.at[0] + nx * far, y, z: s.at[2] + nz * far, yaw: Math.atan2(nx, nz), pitch: 0 };
}

/** Açıyı en kısa yoldan döndürmek için `to`nun `from`a en yakın eşi. */
export const nearTurn = (from: number, to: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from));
