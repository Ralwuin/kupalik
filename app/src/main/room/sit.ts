// Oturma ve kalkma: kamera koltuğun önüne yürür, döner, öne eğilip bırakılır, minderde hafifçe gömülüp yaslanır.
import { EYE, nearTurn, type Foot, type Pose } from "./layout";

/** Hareketin durağı: `secs` saniyede varılır. */
export interface Key { p: Pose; secs: number }

const PACE = 1.5;
/** Koltuğun önünde ayakta durulan yer. */
export const before = (seat: Pose, far = 0.5): Foot => ({ x: seat.x - Math.sin(seat.yaw) * far, z: seat.z - Math.cos(seat.yaw) * far, floor: seat.floor });

/** Yol boyunca yürür. `look`: son adımda bakılan yer; verilmezse gittiği yöne bakar. */
export function stroll(from: Pose, way: { x: number; z: number }[], look?: { x: number; z: number }): Key[] {
  const keys: Key[] = [];
  let at: Pose = { ...from, y: from.floor + EYE };
  way.forEach((w, i) => {
    const far = Math.hypot(w.x - at.x, w.z - at.z);
    if (far < 0.05) return;
    const last = look && i === way.length - 1, to = last ? look : w;
    const yaw = Math.hypot(to.x - at.x, to.z - at.z) > 0.3 ? nearTurn(at.yaw, Math.atan2(at.x - to.x, at.z - to.z)) : at.yaw;
    at = { ...at, x: w.x, z: w.z, yaw, pitch: last ? -0.32 : -0.1 };
    keys.push({ p: at, secs: Math.max(0.35, far / PACE) });
  });
  return keys;
}

/** `way`: koltuğun önüne varan yol; sonuncusu önüdür. */
export function sitDown(from: Pose, seat: Pose, way: { x: number; z: number }[]): Key[] {
  const start = { ...from, floor: seat.floor }, up = seat.floor + EYE, front = way[way.length - 1], keys = stroll(start, way, seat);
  let at = keys.length ? keys[keys.length - 1].p : start;
  const go = (p: Partial<Pose>, secs: number) => { at = { ...at, ...p, yaw: nearTurn(at.yaw, p.yaw ?? at.yaw) }; keys.push({ p: at, secs }); };
  const back = (k: number) => ({ x: front.x + (seat.x - front.x) * k, z: front.z + (seat.z - front.z) * k });
  const turn = Math.abs(nearTurn(at.yaw, seat.yaw) - at.yaw);
  go({ yaw: seat.yaw, pitch: -0.1, y: up }, 0.25 + 0.17 * turn);
  // Dizler bükülür, baş öne gider
  go({ ...back(0.12), y: up - 0.16, pitch: -0.24 }, 0.32);
  go({ ...back(0.9), y: seat.y - 0.055, pitch: -0.13 }, 0.5);
  go({ ...back(1), y: seat.y + 0.018, pitch: seat.pitch * 0.4 }, 0.26);
  go({ y: seat.y, pitch: seat.pitch }, 0.5);
  return keys;
}

export function getUp(from: Pose, front: Foot): Key[] {
  const lean = { ...from, x: from.x + (front.x - from.x) * 0.35, z: from.z + (front.z - from.z) * 0.35, y: from.y - 0.05, pitch: Math.min(from.pitch, 0) - 0.2 };
  const stand = { ...front, y: front.floor + EYE, yaw: from.yaw, pitch: 0 };
  return [{ p: lean, secs: 0.36 }, { p: { ...stand, y: stand.y - 0.09, pitch: -0.12 }, secs: 0.42 }, { p: { ...stand, y: stand.y + 0.012 }, secs: 0.24 }, { p: stand, secs: 0.18 }];
}

/** Hareketin `s` saniyesindeki yeri; bitince son durak. */
export function along(from: Pose, keys: Key[], s: number): { p: Pose; done: boolean } {
  let a = from;
  for (const k of keys) {
    if (s < k.secs) {
      const t = s / k.secs, mix = (x: number, y: number) => x + (y - x) * t, b = k.p;
      return { p: { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), yaw: mix(a.yaw, b.yaw), pitch: mix(a.pitch, b.pitch), floor: b.floor }, done: false };
    }
    s -= k.secs;
    a = k.p;
  }
  return { p: a, done: true };
}
