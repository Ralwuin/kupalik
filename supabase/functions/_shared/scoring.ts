// Kupa, puan ve seviye kuralları (spec bölüm 6). Bu kurallar değişirse FORMULA_VERSION artırılır.

export type Tier = 'bronze' | 'silver' | 'gold';

export const FORMULA_VERSION = 1;

const MIN_POINTS = 15;
const MAX_POINTS = 500;
const PLATINUM_BASE = 300;

/** p = başarımı açan oyuncuların yüzdesi. Yüzde bilinmiyorsa bronz. */
export function tierFor(percent: number | null): Tier {
  if (percent === null || percent >= 25) return 'bronze';
  if (percent >= 5) return 'silver';
  return 'gold';
}

/** min(500, max(15, round(15 × √(100 / p)))). Yüzde bilinmiyorsa 15, sıfır ya da altıysa 500. */
export function pointsFor(percent: number | null): number {
  if (percent === null) return MIN_POINTS;
  if (percent <= 0) return MAX_POINTS;
  const raw = Math.round(15 * Math.sqrt(100 / percent));
  return Math.min(MAX_POINTS, Math.max(MIN_POINTS, raw));
}

/** Platin: 300 + oyundaki en nadir başarımın puanı. */
export function platinumPoints(minPercent: number | null): number {
  return PLATINUM_BASE + pointsFor(minPercent);
}

/** k seviyesinden k+1'e geçmek için gereken puan. */
export function pointsToNextLevel(level: number): number {
  return 100 + 40 * (level - 1);
}

export function levelFor(totalPoints: number): { level: number; intoLevel: number; neededForNext: number } {
  let level = 1;
  let remaining = Math.max(0, totalPoints);
  while (remaining >= pointsToNextLevel(level)) {
    remaining -= pointsToNextLevel(level);
    level++;
  }
  return { level, intoLevel: remaining, neededForNext: pointsToNextLevel(level) };
}
