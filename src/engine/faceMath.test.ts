import assert from 'node:assert/strict';
import { computeFaceMetrics, estimateGenderFromLandmarks } from './faceMath.ts';
import type { Point3D } from '../types.ts';

function makeSyntheticFace(overrides: Record<number, Partial<Point3D>> = {}): Point3D[] {
  const pts: Point3D[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));

  const defaults: Record<number, Point3D> = {
    10: { x: 0.5, y: 0.14, z: 0 },
    152: { x: 0.5, y: 0.86, z: 0 },
    9: { x: 0.5, y: 0.34, z: -0.02 },
    168: { x: 0.5, y: 0.37, z: -0.02 },
    6: { x: 0.5, y: 0.42, z: -0.03 },
    1: { x: 0.5, y: 0.56, z: -0.08 },
    2: { x: 0.5, y: 0.60, z: -0.04 },
    129: { x: 0.43, y: 0.57, z: -0.03 },
    358: { x: 0.57, y: 0.57, z: -0.03 },
    54: { x: 0.28, y: 0.24, z: 0.03 },
    284: { x: 0.72, y: 0.24, z: 0.03 },
    234: { x: 0.24, y: 0.50, z: 0.05 },
    454: { x: 0.76, y: 0.50, z: 0.05 },
    118: { x: 0.36, y: 0.52, z: -0.02 },
    347: { x: 0.64, y: 0.52, z: -0.02 },
    172: { x: 0.29, y: 0.71, z: 0.04 },
    397: { x: 0.71, y: 0.71, z: 0.04 },
    149: { x: 0.39, y: 0.82, z: 0.01 },
    378: { x: 0.61, y: 0.82, z: 0.01 },
    33: { x: 0.32, y: 0.415, z: -0.01 },
    133: { x: 0.43, y: 0.43, z: -0.02 },
    159: { x: 0.375, y: 0.405, z: -0.02 },
    145: { x: 0.375, y: 0.443, z: -0.02 },
    105: { x: 0.375, y: 0.365, z: -0.02 },
    362: { x: 0.57, y: 0.43, z: -0.02 },
    263: { x: 0.68, y: 0.415, z: -0.01 },
    386: { x: 0.625, y: 0.405, z: -0.02 },
    374: { x: 0.625, y: 0.443, z: -0.02 },
    334: { x: 0.625, y: 0.365, z: -0.02 },
    61: { x: 0.41, y: 0.71, z: -0.02 },
    291: { x: 0.59, y: 0.71, z: -0.02 },
  };

  for (const [k, v] of Object.entries(defaults)) {
    pts[Number(k)] = v;
  }
  for (const [k, v] of Object.entries(overrides)) {
    pts[Number(k)] = { ...pts[Number(k)], ...v };
  }
  return pts;
}

// 1. Balanced male face baseline + auto-detect male (pure 0..100 math, zero offset)
const maleFace = makeSyntheticFace();
assert.equal(estimateGenderFromLandmarks(maleFace), 'male');
const base = computeFaceMetrics(maleFace, { skinScore: 72, brightness: 130 }, 'male', 'id');
assert.equal(base.analysis.canthalTilt, 'Positive');
assert.ok(base.scores.overall >= 60 && base.scores.overall <= 100, `Unexpected overall: ${base.scores.overall}`);
assert.ok(base.scores.potential >= base.scores.overall);
assert.equal(base.recommendations.length, 4);

// 2. Determinism check
const repeat = computeFaceMetrics(maleFace, { skinScore: 72, brightness: 130 }, 'male', 'id');
assert.deepEqual(base.scores, repeat.scores);

// 3. Raw honest lower-score check: severe asymmetry + rough skin drops naturally below 50 with zero artificial floor
const weakFace = makeSyntheticFace({
  172: { x: 0.39, y: 0.74 },
  397: { x: 0.65, y: 0.68 },
  33: { x: 0.30, y: 0.45 },
  263: { x: 0.71, y: 0.39 },
  61: { x: 0.38, y: 0.75 },
  291: { x: 0.63, y: 0.68 },
});
const weakRes = computeFaceMetrics(weakFace, { skinScore: 22, brightness: 120 }, 'male', 'id');
assert.ok(weakRes.scores.overall < 50, `Weak face should score honestly below 50, got ${weakRes.scores.overall}`);
assert.equal(weakRes.scores.skinQuality, 22, 'Skin quality must be passed raw with zero artificial floor/boost');

// 4. Roll invariance
const theta = (10 * Math.PI) / 180;
const rotated = maleFace.map((p) => {
  const dx = p.x - 0.5;
  const dy = p.y - 0.5;
  return {
    x: 0.5 + dx * Math.cos(theta) - dy * Math.sin(theta),
    y: 0.5 + dx * Math.sin(theta) + dy * Math.cos(theta),
    z: p.z,
  };
});
const rotRes = computeFaceMetrics(rotated, { skinScore: 72, brightness: 130 }, 'male', 'id');
assert.equal(rotRes.analysis.canthalTilt, base.analysis.canthalTilt);
assert.equal(rotRes.analysis.faceShape, base.analysis.faceShape);
assert.ok(Math.abs(rotRes.scores.overall - base.scores.overall) <= 1);

// 5. Female baseline auto-detect (softer jaw, higher brow, rounder eye aspect) + Heart face
const femaleFace = makeSyntheticFace({
  54: { x: 0.25, y: 0.24 },
  284: { x: 0.75, y: 0.24 },
  172: { x: 0.34, y: 0.71 },
  397: { x: 0.66, y: 0.71 },
  149: { x: 0.43, y: 0.82 },
  378: { x: 0.57, y: 0.82 },
  105: { x: 0.375, y: 0.345 },
  334: { x: 0.625, y: 0.345 },
  159: { x: 0.375, y: 0.400 },
  145: { x: 0.375, y: 0.450 },
  386: { x: 0.625, y: 0.400 },
  374: { x: 0.625, y: 0.450 },
});
assert.equal(estimateGenderFromLandmarks(femaleFace), 'female');
const femRes = computeFaceMetrics(femaleFace, { skinScore: 68, brightness: 120 }, 'female', 'en');
assert.equal(femRes.analysis.faceShape, 'Heart');
assert.ok(femRes.recommendations[0].title.includes('Heart'));

// 6. Rejects incomplete landmark arrays
assert.throws(() => computeFaceMetrics([], { skinScore: 80, brightness: 120 }, 'male', 'id'));

console.log('faceMath self-check passed (7/7 assertions including honest low-score spread & auto-detect gender).');
