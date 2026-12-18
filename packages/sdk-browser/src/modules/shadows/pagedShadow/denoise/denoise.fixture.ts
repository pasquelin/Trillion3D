import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowDenoiseWgsl } from './denoiseWgsl.ts'
import { IDENTITY_MATRIX4 } from '../../../../../../math/src/matrix/matrix4.ts'

// A view for the denoise's tests: a 12 × 12 target seen by a perspective camera, reverse-Z, near plane 0.1.
export const SHADOW_MAP_DEFAULTS_FOR_TEST = {
  view: {
    view: Array.from(IDENTITY_MATRIX4),
    projection: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0.1, 0],
    width: 12,
    height: 12,
    depth: {} as GPUTextureView,
    normals: {} as GPUTextureView,
    gate: { resourcesChanged() {} },
  },
}

// A flat wall facing a perspective camera 10 units away, 12 × 12 pixels, reverse-Z with the near plane 0.1.
export const SIZE = 12
export const NEAR = 0.1
export const depthAt = (distance: number) => NEAR / distance
/** The denoise's parameters (`DenoiseParams`) over a `size` × `size` target of that wall seen by a
 *  camera of a quarter turn, reverse-Z with the near plane `NEAR`, for the pass `phase`. */
export const wallParams = (size: number, phase: number[]) => ({
  rect: [0, 0, size, size],
  depthMap: [0, NEAR, -1, 0],
  scale: [1, 1, 2 / size, 2 / size],
  row0: [1, 0, 0, 0],
  row1: [0, 1, 0, 0],
  row2: [0, 0, 1, 0],
  phase,
})
/** The scalar filter of mask `kind` over `mask`, its texels at `distanceAt`, pass `phase`, run in JavaScript. */
export const filterOf = (
  mask: (x: number, y: number) => number,
  distanceAt: (x: number, y: number) => number = () => 10,
  phase = [1, 0, 0, 0],
  kind: 'sun' | 'light' = 'sun',
) => {
  const dn = wallParams(SIZE, phase)
  // A sun's value in red; a per-light layer's in every channel, as the projection writes it.
  const scalar = (value: (x: number, y: number) => number) => ({
    load: ([x, y]: number[]) =>
      kind === 'light' ? Array(4).fill(value(x, y)) : [value(x, y), 0, 0, 1],
  })
  const run = shaderRun<{
    dnSmooth: (p: number[], layer: number) => number[]
    dnGeometryWeight: (d: number, z: number, n: number[], q: number[]) => number
    dnPlaneOffset: (z: number, n: number[], p: number[]) => number
    dnViewZ: (d: number) => number
  }>(pagedShadowDenoiseWgsl(kind), ['dnSmooth', 'dnGeometryWeight', 'dnPlaneOffset', 'dnViewZ'], {
    dn,
    dnDepth: { load: ([x, y]: number[]) => depthAt(distanceAt(x, y)) },
    dnNormals: { load: () => [0, 0, 1, 0] },
    dnSrc: scalar(mask),
  })
  return run
}
