// The neighbourhood the temporal pass holds the occlusion's history to (`spOcclusionHood`, run in JavaScript by `shaderRun`): its texels
// weighed by the surface each stands for, so that a floor's box holds the floor's texels, not those of an object standing on it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from '../../modules/bounce/screen/temporalWgsl.ts'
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
  const { spOcclusionHood, spFillCells } = shaderRun<{
    spOcclusionHood: (pick: object, local: number[], s: Surface) => number[][]
    spFillCells: (pixel: number[], lane: number) => void
  }>(temporalShader(1, [4, 2], true, 1), ['spOcclusionHood', 'spFillCells'], {
    sp: { size: [64, 64, 16, 0], counts: [LONGEST, 0, 0, 0] },
    // The occlusion word of a cell is its amount in tenths.
    spOcclusionWord: (cell: number[]) => (onFoot(cell) ? 1 : 8),
    spOcclusionOfWord: (word: number) => [0, 1, 0, word / 10],
    spOcclusionPixel: (cell: number[]) => cell,
    spSurfaceAt: (pixel: number[]) => {
      const surface = floor(pixel[0]!, pixel[1]!)
      return onFoot(pixel) ? { ...surface, P: [surface.P[0]!, 0.5, surface.P[2]!] } : surface
    },
    hizOpaqueDepth: () => 0.5,
    spDepthOf: () => 10,
    spCellPoints: [],
    spCellNormals: [],
    spCellWords: [],
  })
  // The pixel (10, 10), its workgroup's tile filled by its 64 threads first, as the pass does.
  for (let lane = 0; lane < 64; lane++) spFillCells([10, 10], lane)
  const [mean, deviation] = spOcclusionHood(
    { cell: [10, 10], moved: [0, 0], valid: true },
    [2, 2],
    floor(10, 10),
  )
  assert.ok(Math.abs(mean![3]! - 0.8) < 1e-3, `the floor's own mean: ${mean![3]} (all nine: 0.57)`)
  assert.ok(deviation![3]! < 1e-3, `and no spread: ${deviation![3]}`)
})
