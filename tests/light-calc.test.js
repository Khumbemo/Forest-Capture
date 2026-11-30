/**
 * Unit tests for calcPercentLight() — the under-canopy/open-reference
 * lux ratio that gives %Light, the standard relative-illuminance method
 * for estimating canopy light transmittance in the field. The whole
 * point of the paired reading is that the ratio cancels out ambient
 * light changes (passing clouds) that a single absolute reading can't —
 * these tests lock in the ratio math and the cases where no meaningful
 * ratio can be computed at all.
 */

import { calcPercentLight } from '../src/modules/light.js';

describe('calcPercentLight', () => {
  test('computes the standard ratio, as a percentage to 1 decimal place', () => {
    expect(calcPercentLight(850, 42000)).toBe(2);
    expect(calcPercentLight(1, 3)).toBe(33.3);
  });

  test('under-canopy lux equal to open reference is 100% light (full sun gap)', () => {
    expect(calcPercentLight(50000, 50000)).toBe(100);
  });

  test('under-canopy lux of 0 is 0% light, not null', () => {
    expect(calcPercentLight(0, 40000)).toBe(0);
  });

  test('a reading can exceed 100% (e.g. a sunfleck under a moving cloud) and is reported as-is', () => {
    expect(calcPercentLight(45000, 40000)).toBe(112.5);
  });

  test('returns null when either reading is missing', () => {
    expect(calcPercentLight(null, 40000)).toBeNull();
    expect(calcPercentLight(800, null)).toBeNull();
    expect(calcPercentLight('', 40000)).toBeNull();
  });

  test('returns null for a non-numeric reading', () => {
    expect(calcPercentLight('abc', 40000)).toBeNull();
  });

  test('returns null for a negative under-canopy reading', () => {
    expect(calcPercentLight(-5, 40000)).toBeNull();
  });

  test('returns null for an open-reference reading of 0 or negative, rather than dividing by zero', () => {
    expect(calcPercentLight(800, 0)).toBeNull();
    expect(calcPercentLight(800, -100)).toBeNull();
    expect(Number.isFinite(calcPercentLight(800, 0))).toBe(false);
  });

  test('accepts numeric strings, as real form inputs provide', () => {
    expect(calcPercentLight('850', '42000')).toBe(2);
  });
});
