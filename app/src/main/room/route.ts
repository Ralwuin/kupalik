// Eşyaların çevresinden dolaşan yol: kedi gezerken, insan bir koltuğa giderken kullanılır. Yalnız zemin katta.
import { blocked, type Plan } from "./layout";

const CELL = 0.15, X0 = -6.3, Z0 = -7.4, NX = 85, NZ = 204;
const X = (i: number) => X0 + (i % NX) * CELL, Z = (i: number) => Z0 + Math.floor(i / NX) * CELL;
// Aralar da bakılsın diye iki kat sık ızgara: gözlerin ortası çift sayılarda, geçişler tek sayılarda.
const FX = NX * 2, FZ = NZ * 2;

export interface Walker { body: number; head: number; /** Üstünden geçilen en çok yükseklik. */ up: number }
export type Route = (from: { x: number; z: number }, to: { x: number; z: number }) => { x: number; z: number }[] | null;

/** Yol bulucu: gidilecek noktaları sırayla verir, yol yoksa null. */
export function router(plan: Plan, w: Walker): Route {
  const [sx0, sx1, sz0, sz1] = plan.stair;
  const shut = (x: number, z: number) => blocked(x, z, plan.yard && z > plan.deck[1] ? plan.yard[4] : 0, plan, w.body, w.head, w.up) ||
    // Merdivenin üstünden de altından da geçilmez.
    (x > sx0 - w.body && x < sx1 + w.body && z > sz0 - w.body && z < sz1 + w.body);
  const fine = Uint8Array.from({ length: FX * FZ }, (_, i) => (shut(X0 + ((i % FX) * CELL) / 2, Z0 + (Math.floor(i / FX) * CELL) / 2) ? 0 : 1));
  const free = Uint8Array.from({ length: NX * NZ }, (_, i) => fine[(i % NX) * 2 + Math.floor(i / NX) * 2 * FX]);
  const clear = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.07);
    for (let i = 1; i < n; i++) if (shut(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false;
    return true;
  };
  const near = (p: { x: number; z: number }) => {
    let best = -1, far = 0.8;
    const [cx, cz] = [Math.round((p.x - X0) / CELL), Math.round((p.z - Z0) / CELL)];
    for (let z = Math.max(0, cz - 6); z <= Math.min(NZ - 1, cz + 6); z++) for (let x = Math.max(0, cx - 6); x <= Math.min(NX - 1, cx + 6); x++) {
      const i = x + z * NX, d = Math.hypot(X(i) - p.x, Z(i) - p.z);
      if (free[i] && d < far) { far = d; best = i; }
    }
    return best;
  };
  return (from, to) => {
    const [a, b] = [near(from), near(to)];
    if (a < 0 || b < 0) return null;
    // Hedeften geriye doğru uzaklık; en yakını sırayla açılır.
    const cost = new Float32Array(NX * NZ).fill(Infinity), next = new Int32Array(NX * NZ).fill(-1);
    const rings: number[][] = [[b]];
    cost[b] = 0;
    for (let r = 0; r < rings.length && cost[a] > r - 1; r++) for (const i of rings[r] ?? []) {
      if (cost[i] < r) continue;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const cx = i % NX + dx, j = i + dx + dz * NX;
        if ((!dx && !dz) || cx < 0 || cx >= NX || j < 0 || j >= NX * NZ || !free[j]) continue;
        if (dx && dz && !(free[i + dx] && free[i + dz * NX])) continue;
        if (!fine[(i % NX) * 2 + dx + (Math.floor(i / NX) * 2 + dz) * FX]) continue;
        const c = cost[i] + (dx && dz ? 1.4142 : 1);
        if (c < cost[j] - 1e-4) { cost[j] = c; next[j] = i; (rings[Math.floor(c)] ??= []).push(j); }
      }
    }
    if (cost[a] === Infinity) return null;
    const line = [{ x: from.x, z: from.z }];
    for (let i = a; i >= 0; i = next[i]) line.push({ x: X(i), z: Z(i) });
    line.push({ x: to.x, z: to.z });
    // Araya bir şey girmeyen noktalar atlanır; yol basamaklı görünmez.
    const out: { x: number; z: number }[] = [];
    for (let i = 0; i < line.length - 1; ) {
      let k = line.length - 1;
      while (k > i + 1 && !clear(line[i], line[k])) k--;
      out.push(line[k]);
      i = k;
    }
    return out;
  };
}
