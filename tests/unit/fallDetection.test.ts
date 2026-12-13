import { describe, expect, it } from 'vitest';
import { createFallDetector } from '../../src/lib/fallDetection';

const G = 9.81;

describe('fall detection (same algorithm as FallDetector.java)', () => {
  it('ignores a phone at rest', () => {
    const d = createFallDetector();
    for (let t = 0; t < 5000; t += 20) expect(d.onSample(0, 0, G, t)).toBe(-1);
  });

  it('detects free fall followed by an impact', () => {
    const d = createFallDetector();
    d.onSample(0, 0, 1, 100);
    expect(d.onSample(5, 5, 26, 500)).toBeGreaterThan(0);
  });

  it('ignores an impact long after free fall', () => {
    const d = createFallDetector();
    d.onSample(0, 0, 1, 0);
    expect(d.onSample(0, 0, 30, 2000)).toBe(-1);
  });

  it('ignores a moderate shake without free fall', () => {
    expect(createFallDetector().onSample(0, 0, 30, 0)).toBe(-1);
  });

  it('detects a very hard impact on its own and applies a cooldown', () => {
    const d = createFallDetector();
    expect(d.onSample(0, 0, 45, 20_000)).toBeGreaterThan(0);
    expect(d.onSample(0, 0, 45, 25_000)).toBe(-1);
    expect(d.onSample(0, 0, 45, 31_000)).toBeGreaterThan(0);
  });
});
