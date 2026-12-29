// Kupa odasının planı: platinler koridorun iki yanında, yeniden eskiye. Ölçüler piksel, kamera -z yönüne yürür.
import type { GameRow } from "../api";
import { hasRealDate } from "../profile/timeline";

/** Göz ile ekran arası; CSS'teki `perspective` ile aynı. */
export const EYE = 760;
/** Karşılıklı iki platin arasındaki yol. */
export const STEP = 440;
/** Sergilerin orta çizgiden uzaklığı ve yürüyene dönüklüğü (derece). */
const ASIDE = 285;
export const TURN = 48;
const NEAR = 600;

export interface Exhibit { game: GameRow; /** Kaçıncı platin; tarihi bilinmeyen varsa null. */ no: number | null; row: number; x: number; z: number; turn: number }
export interface Camera { x: number; z: number; yaw: number }

export function exhibits(rows: GameRow[]): Exhibit[] {
  const at = (g: GameRow) => (g.platinumAt && hasRealDate(g.platinumAt) ? new Date(g.platinumAt).getTime() : -Infinity);
  const plats = rows.filter((g) => g.isPlatinum && !g.hidden);
  const list = [...plats].sort((a, b) => { const [x, y] = [at(a), at(b)]; return x === y ? 0 : y - x; });
  const known = list.every((g) => at(g) > -Infinity);
  return list.map((game, i) => {
    const side = i % 2 ? 1 : -1;
    const row = Math.floor(i / 2);
    // Sağdaki yarım adım geride durur; ikisi üst üste gelmez.
    return { game, no: known ? list.length - i : null, row, x: side * ASIDE, z: -row * STEP - (side > 0 ? STEP / 2 : 0), turn: -side * TURN };
  });
}

/** Koridorda yürürken durulabilecek en ön ve en arka yer. */
export const walk = (list: Exhibit[]) => ({ from: 700, to: list.length ? list[list.length - 1].z + 640 : 700 });

/** Serginin tam karşısı. */
export function facing(e: Exhibit): Camera {
  const a = (e.turn * Math.PI) / 180;
  return { x: e.x + Math.sin(a) * NEAR, z: e.z + Math.cos(a) * NEAR, yaw: -e.turn };
}
