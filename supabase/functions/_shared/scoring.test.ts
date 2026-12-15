import { tierFor, pointsFor, platinumPoints, pointsToNextLevel, levelFor, FORMULA_VERSION } from './scoring.ts';

test('tier boundaries', () => {
  expect(tierFor(25)).toBe('bronze');
  expect(tierFor(24.99)).toBe('silver');
  expect(tierFor(5)).toBe('silver');
  expect(tierFor(4.99)).toBe('gold');
  expect(tierFor(null)).toBe('bronze');
});

test('points follow 15*sqrt(100/p), clamped 15..500', () => {
  expect(pointsFor(100)).toBe(15);
  expect(pointsFor(60)).toBe(19);
  expect(pointsFor(10)).toBe(47);
  expect(pointsFor(1)).toBe(150);
  expect(pointsFor(0.5)).toBe(212);
  expect(pointsFor(0.1)).toBe(474);
  expect(pointsFor(0.05)).toBe(500);
  expect(pointsFor(0)).toBe(500);
  expect(pointsFor(null)).toBe(15);
});

test('platinum = 300 + points(p_min)', () => {
  expect(platinumPoints(4.1)).toBe(300 + pointsFor(4.1));
  expect(platinumPoints(4.1)).toBe(374);
});

test('level curve', () => {
  expect(pointsToNextLevel(1)).toBe(100);
  expect(pointsToNextLevel(10)).toBe(460);
  expect(pointsToNextLevel(50)).toBe(2060);
  expect(levelFor(0)).toEqual({ level: 1, intoLevel: 0, neededForNext: 100 });
  expect(levelFor(99)).toEqual({ level: 1, intoLevel: 99, neededForNext: 100 });
  expect(levelFor(100)).toEqual({ level: 2, intoLevel: 0, neededForNext: 140 });
  expect(levelFor(240)).toEqual({ level: 3, intoLevel: 0, neededForNext: 180 });
});

test('formula version', () => {
  expect(FORMULA_VERSION).toBe(1);
});
