import assert from 'node:assert/strict';
import { computeFaceMetrics } from './faceMath.ts';
import type { Point3D } from '../types.ts';

function makeSyntheticFace(overrides: Record<number, Partial<Point3D>> = {}): Point3D[] {
  const pts: Point3D[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));

  const defaults: Record<number, Point3D> = {
    10: { x: 0.5, y: 0.14, z: 0 },     // forehead top
    152: { x: 0.5, y: 0.86, z: 0 },    // chin
    9: { x: 0.5, y: 0.34, z: -0.02 },  // glabella
    168: { x: 0.5, y: 0.37, z: -0.02 },
    6: { x: 0.5, y: 0.42, z: -0.03 },  // nose bridge
    1: { x: 0.5, y: 0.56, z: -0.08 },  // nose tip
    2: { x: 0.5, y: 0.60, z: -0.04 },  // subnasale
    129: { x: 0.43, y: 0.57, z: -0.03 },
    358: { x: 0.57, y: 0.57, z: -0.03 },
    54: { x: 0.28, y: 0.24, z: 0.03 }, // forehead L/R
    284: { x: 0.72, y: 0.24, z: 0.03 },
    234: { x: 0.24, y: 0.50, z: 0.05 }, // cheek L/R
    454: { x: 0.76, y: 0.50, z: 0.05 },
    118: { x: 0.36, y: 0.52, z: -0.02 },
    347: { x: 0.64, y: 0.52, z: -0.02 },
    172: { x: 0.29, y: 0.71, z: 0.04 }, // jaw L/R
    397: { x: 0.71, y: 0.71, z: 0.04 },
    149: { x: 0.39, y: 0.82, z: 0.01 }, // chin L/R
    378: { x: 0.61, y: 0.82, z: 0.01 },
    // Left eye (positive canthal tilt: outer y=0.415 < inner y=0.43)
    33: { x: 0.32, y: 0.415, z: -0.01 },
    133: { x: 0.43, y: 0.43, z: -0.02 },
    159: { x: 0.375, y: 0.405, z: -0.02 },
    145: { x: 0.375, y: 0.443, z: -0.02 },
    105: { x: 0.375, y: 0.365, z: -0.02 },
    // Right eye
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

// 1. Balanced male face should produce positive tilt, high symmetry, valid bounds, and 4 recs
const base = computeFaceMetrics(makeSyntheticFace(), { skinScore: 82, brightness: 130 }, 'male', 'id');
assert.equal(base.analysis.canthalTilt, 'Positive');
assert.ok(base.scores.overall >= 70 && base.scores.overall <= 94, `Unexpected overall: ${base.scores.overall}`);
assert.ok(base.scores.potential > base.scores.overall, 'Potential should exceed overall');
assert.equal(base.recommendations.length, 4);

// 2. Determinism check: identical landmarks yield identical scores
const repeat = computeFaceMetrics(makeSyntheticFace(), { skinScore: 82, brightness: 130 }, 'male', 'id');
assert.deepEqual(base.scores, repeat.scores);
assert.deepEqual(base.analysis, repeat.analysis);

// 3. Roll invariance: rotating all points 10 degrees should not flip canthal tilt or face shape
const theta = (10 * Math.PI) / 180;
const rotated = makeSyntheticFace().map((p) => {
  const dx = p.x - 0.5;
  const dy = p.y - 0.5;
  return {
    x: 0.5 + dx * Math.cos(theta) - dy * Math.sin(theta),
    y: 0.5 + dx * Math.sin(theta) + dy * Math.cos(theta),
    z: p.z,
  };
});
const rotRes = computeFaceMetrics(rotated, { skinScore: 82, brightness: 130 }, 'male', 'id');
assert.equal(rotRes.analysis.canthalTilt, base.analysis.canthalTilt);
assert.equal(rotRes.analysis.faceShape, base.analysis.faceShape);
assert.ok(Math.abs(rotRes.scores.overall - base.scores.overall) <= 1, 'Head tilt should not alter overall score');

// 4. Female mode & Heart face classification
const heartFace = makeSyntheticFace({
  54: { x: 0.25, y: 0.24 },
  284: { x: 0.75, y: 0.24 },
  172: { x: 0.34, y: 0.71 },
  397: { x: 0.66, y: 0.71 },
});
const femRes = computeFaceMetrics(heartFace, { skinScore: 76, brightness: 120 }, 'female', 'en');
assert.equal(femRes.analysis.faceShape, 'Heart');
assert.ok(femRes.recommendations[0].title.includes('Heart'));

// 5. Rejects incomplete landmark arrays
assert.throws(() => computeFaceMetrics([], { skinScore: 80, brightness: 120 }, 'male', 'id'));

console.log('faceMath self-check passed (5/5 assertions).');
