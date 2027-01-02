// The triangle, plane and ray declarations of the maths library
// (`packages/math/src/wgsl/geometry.ts`), their shipped text run in JavaScript, and the seeded draws
// their tests feed it (`libraryGeometry.test.ts`, `libraryRays.test.ts`).
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  fastAcos,
  fastAtan,
  fastAtan2,
  boxBehindPlane,
  faceNormal,
  rayBoxFrom,
  rayInverseDirection,
  raySegmentDistance,
  rayHitWeights,
  rayTriangleHit,
  triangleRay,
  sinFromCosUnclamped,
  sphereBehindPlane,
  vectorRejection,
} from '../../../../math/src/wgsl/geometry.ts'
export type V = number[]
/** `n` draws of the seeded sequence, in [-1, 1). */
export const take = (rand: () => number, n: number) =>
  Array.from({ length: n }, () => 2 * rand() - 1)

export const run = shaderRun<Record<string, (...args: never[]) => never>>(
  wgslModule(
    faceNormal,
    vectorRejection,
    sinFromCosUnclamped,
    fastAcos,
    fastAtan,
    fastAtan2,
    boxBehindPlane,
    sphereBehindPlane,
    rayInverseDirection,
    rayBoxFrom,
    triangleRay,
    rayTriangleHit,
    rayHitWeights,
    raySegmentDistance,
  ),
  [
    'faceNormal',
    'vectorRejection',
    'sinFromCosUnclamped',
    'fastAcos',
    'fastAtan',
    'fastAtan2',
    'planeDistance',
    'boxPositiveVertex',
    'boxPlaneDistance',
    'boxBehindPlane',
    'sphereBehindPlane',
    'rayInverseDirection',
    'rayBoxFrom',
    'triangleRayTurn',
    'triangleRay',
    'rayEdgeSide',
    'rayTriangleHit',
    'rayHitWeights',
    'raySegmentDistance',
  ],
  {},
) as unknown as Record<string, (...args: unknown[]) => unknown>
