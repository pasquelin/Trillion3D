// The neighbourhood the temporal pass holds the occlusion's history to (`spOcclusionHood`, run in JavaScript by `shaderRun`): its texels
// weighed by the surface each stands for, so that a floor's box holds the floor's texels, not those of an object standing on it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from './screen/temporalWgsl.ts'
import { LONGEST } from './temporalPixel.fixture.ts'

type Surface = {
  lit: boolean
  P: number[]
  N: number[]
  z: number
  hair: boolean
  foliage: boolean
  backface: boolean
}
const floor = (x: number, y: number): Surface => ({
  lit: true,
  P: [x * 0.01, 0, y * 0.01],
  N: [0, 1, 0],
  z: 0.5,
  hair: false,
  foliage: false,
  backface: false,
})

test('the occlusion’s neighbourhood weighs its texels by the surface they stand for: the foot’s dark texels leave the floor’s box', () => {
  // The texel (10, 10) and five round it on the floor, open at 0.8; the three of its upper row on a foot half a metre up, open at 0.1.
  const onFoot = (cell: number[]) => cell[1] === 9
  const { spOcclusionHood } = shaderRun<{
    spOcclusionHood: (pick: object, local: number[], s: Surface) => number[][]
  }>(temporalShader(1, [4, 2], true, 1), ['spOcclusionHood'], {
    sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0] },
    spOcclusionTexel: (cell: number[]) => [0, 1, 0, onFoot(cell) ? 0.1 : 0.8],
    spOcclusionPixel: (cell: number[]) => cell,
    spSurfaceAt: (pixel: number[]) => {
      const surface = floor(pixel[0]!, pixel[1]!)
      return onFoot(pixel) ? { ...surface, P: [surface.P[0]!, 0.5, surface.P[2]!] } : surface
    },
    spDepthOf: () => 10,
  })
  const [mean, deviation] = spOcclusionHood(
    { cell: [10, 10], moved: [0, 0], valid: true },
    [1, 1],
    floor(10, 10),
  )
  assert.ok(Math.abs(mean![3]! - 0.8) < 1e-3, `the floor's own mean: ${mean![3]} (all nine: 0.57)`)
  assert.ok(deviation![3]! < 1e-3, `and no spread: ${deviation![3]}`)
})
