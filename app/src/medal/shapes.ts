// Madalya biçimleri: bronz daire, gümüş kare, altın baklava, platin üçünün üst üste basılmış hali (sekiz köşeli yıldız).
// Işık tek yönden (sol üst) gelir; her kenarın düz tonu, baktığı yön ile ışık arasındaki açıdan hesaplanır.
// Bütün ölçüler 120x120'lik bir kutuda, merkez (0,0) alınarak verilir.

export type MedalKind = "bronze" | "silver" | "gold" | "platinum" | "unknown";
export type Point = [number, number];
export interface Facet { d: string; fill: string; stroke?: string; strokeWidth?: number; opacity?: number; transform?: string }

interface Metal { dark: string; base: string; light: string; face: string }

const METAL: Record<MedalKind, Metal> = {
  bronze: { dark: "#5f3219", base: "#b97448", light: "#f6cba0", face: "#96592f" },
  silver: { dark: "#4f5b62", base: "#b3bec3", light: "#fbfdfd", face: "#87949a" },
  gold: { dark: "#75500c", base: "#dca63a", light: "#ffedb5", face: "#b8841f" },
  platinum: { dark: "#557f8b", base: "#bcdae1", light: "#ffffff", face: "#8fb6c1" },
  unknown: { dark: "#2c3a33", base: "#6f8278", light: "#c3d0c7", face: "#53645b" },
};

export const polygon = (n: number, r: number, start = 0): Point[] =>
  Array.from({ length: n }, (_, i) => {
    const a = ((start + (i * 360) / n) * Math.PI) / 180;
    return [r * Math.cos(a), r * Math.sin(a)];
  });

const star = (r: number): Point[] =>
  Array.from({ length: 16 }, (_, i) => {
    const a = (i * 22.5 * Math.PI) / 180;
    const q = i % 2 ? (r * Math.SQRT1_2) / Math.cos(Math.PI / 8) : r;
    return [q * Math.cos(a), q * Math.sin(a)];
  });

/** `ap`: merkezden kenara dik uzaklık; kenar kalınlıkları buna göre her yanda eşit çıkar. */
export const SHAPE: Record<MedalKind, { points: Point[]; ap: number }> = {
  bronze: { points: polygon(64, 44), ap: 44 },
  silver: { points: polygon(4, 56.6, 45), ap: 40 },
  gold: { points: polygon(4, 54), ap: 54 * Math.SQRT1_2 },
  platinum: { points: star(54), ap: 54 * Math.SQRT1_2 },
  unknown: { points: polygon(6, 48, 30), ap: 48 * Math.cos(Math.PI / 6) },
};

const f = (x: number) => x.toFixed(2);
export const path = (p: Point[]): string => `M${p.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}Z`;
export const scale = (p: Point[], s: number): Point[] => p.map(([x, y]) => [x * s, y * s]);

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, t: number): string => {
  const x = rgb(a);
  const y = rgb(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join()})`;
};
const LIGHT: Point = [-0.5, -0.866];
const tone = (m: Metal, d: number) => (d < 0 ? mix(m.base, m.dark, Math.min(1, -d)) : mix(m.base, m.light, Math.min(1, d)));

/** Eğimli kenar. `dir` -1 ise içe çöken kenar. */
function bevel(p: Point[], outer: number, inner: number, m: Metal, dir: 1 | -1 = 1): Facet[] {
  const a = scale(p, outer);
  const b = scale(p, inner);
  return p.map((q, i) => {
    const j = (i + 1) % p.length;
    const dx = p[j][0] - q[0];
    const dy = p[j][1] - q[1];
    const len = Math.hypot(dx, dy);
    const fill = tone(m, dir * ((dy / len) * LIGHT[0] + (-dx / len) * LIGHT[1]));
    return { d: path([a[i], a[j], b[j], b[i]]), fill, stroke: fill, strokeWidth: 0.35 };
  });
}
const flat = (p: Point[], fill: string): Facet => ({ d: path(p), fill });
const plateau = (p: Point[], ap: number, m: Metal): Facet[] => [...bevel(p, 1, 1 - 2.6 / ap, m), flat(scale(p, 1 - 2.5 / ap), m.base)];

function build(kind: MedalKind, small: boolean): Facet[] {
  const m = METAL[kind];
  const { points: p, ap } = SHAPE[kind];
  const e = (w: number) => 1 - w / ap;
  const shadow: Facet = { d: path(p), fill: "#000", opacity: 0.5, transform: "translate(1.2 3)" };
  if (small) {
    // 16-24 px: tek kalın kenar, düz yüz
    const out = [shadow, ...bevel(p, 1, e(8), m), flat(scale(p, e(7.8)), m.base)];
    return kind === "platinum" ? [...out, flat(polygon(4, 25), m.dark)] : out;
  }
  const out = [shadow, ...bevel(p, 1, e(3), m), flat(scale(p, e(2.9)), m.base), ...bevel(p, e(6.5), e(8.3), m, -1), flat(scale(p, e(8.2)), m.face)];
  const round = polygon(48, 1);
  const square = polygon(4, Math.SQRT2, 45);
  if (kind === "bronze") out.push(...bevel(round, 23, 20.5, m, -1));
  if (kind === "silver") out.push(...plateau(scale(round, 21), 21, m));
  if (kind === "gold") out.push(...plateau(scale(square, 14.5), 14.5, m));
  if (kind === "platinum") out.push(...plateau(polygon(4, 34), 24, m));
  if (kind === "unknown") out.push(...plateau(polygon(6, 20, 30), 20 * Math.cos(Math.PI / 6), m));
  return out;
}

/** Vitrindeki madalya: oyunun kendi başarım simgesi iç kareye kesilmeden takılır. Değer, karenin yarı kenarı. */
export const FRAME = { bronze: 24, silver: 29, gold: 20.6 } as const;
export function framed(kind: keyof typeof FRAME): Facet[] {
  const m = METAL[kind];
  const { points: p, ap } = SHAPE[kind];
  const e = (w: number) => 1 - w / ap;
  const h = FRAME[kind];
  const square = polygon(4, Math.SQRT2, 45);
  return [
    ...build(kind, false).slice(0, 2 + 2 * p.length + 1),
    ...bevel(p, e(12.5), e(14), m, -1),
    flat(scale(p, e(13.9)), mix(m.face, m.dark, 0.28)),
    ...bevel(scale(square, h + 1.8), 1, h / (h + 1.8), m, -1),
    flat(scale(square, h), "#0b110e"),
  ];
}

const cache = new Map<string, Facet[]>();
export function medal(kind: MedalKind, small = false): Facet[] {
  const key = `${kind}${small}`;
  let v = cache.get(key);
  if (!v) cache.set(key, (v = build(kind, small)));
  return v;
}

/** Boş yuva: aynı biçim, biraz büyük; sol üst duvarı gölgede kalır. */
export function socket(kind: MedalKind): Facet[] {
  const { points: p, ap } = SHAPE[kind];
  const g = (w: number) => 1 + w / ap;
  return [
    { d: path(scale(p, g(2.2))), fill: "#070c0a", stroke: "#577065", strokeWidth: 1.6 },
    { d: path(scale(p, g(-1.6))), fill: "#101a16", transform: "translate(1.1 2.2)" },
  ];
}

/** Bildirimde sırayla yanan kenarlar (altın ve platin); en parlak yüzden başlar. */
export function edges(kind: MedalKind): { d: string; order: number }[] {
  const first = kind === "gold" ? 2 : kind === "platinum" ? 9 : null;
  if (first == null) return [];
  const { points: p, ap } = SHAPE[kind];
  const b = scale(p, 1 - 6.5 / ap);
  return p.map((q, i) => {
    const j = (i + 1) % p.length;
    return { d: path([q, p[j], b[j], b[i]]), order: (i - first + p.length) % p.length };
  });
}
