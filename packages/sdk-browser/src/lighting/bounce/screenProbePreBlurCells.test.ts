// The pre-blur's taps read from the workgroup's tile of occlusion cells (`preBlurWgsl.ts`, `spPreTap`; `occlusionCellsWgsl.ts`; #1598):
// a tap the tile holds takes its occlusion word from it at any reduction, and at the image's size its surface too — its point, normal,
// whether it is lit and its kind —, where each tap read three textures, unprojected its point and read its occlusion texel. The pre-blur
// is the one it was, bit for bit, on a field where surfaces, kinds, the sky and the occlusion change from pixel to pixel.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { temporalShader } from '../../modules/bounce/screen/temporalWgsl.ts'

type Surface = { lit: boolean; P: number[]; N: number[]; z: number; foliage: boolean }

/** No surface where the sky shows. */
const sky = (p: number[]) => (3 * p[0]! + p[1]!) % 11 === 0
/** A field whose numbers a 32-bit float holds exactly: the floor at y = 0, a step of a 256th at one pixel in four, a tilted normal at one in
 *  six, no lit surface at one in seven and the sky, backface diffuse light at one in five. */
const surfaceAt = (p: number[]): Surface => ({
  lit: !sky(p) && (p[0]! + 2 * p[1]!) % 7 !== 0,
  P: [p[0]! / 64, (p[0]! + p[1]!) % 4 === 0 ? 1 / 256 : 0, p[1]! / 64],
  N: (p[0]! * p[1]!) % 6 === 1 ? [0.125, 0.9921875, 0] : [0, 1, 0],
  z: sky(p) ? 0 : 0.5,
  foliage: (p[0]! * 3 + p[1]!) % 5 === 0,
})

/** The pre-blur and the tile's fill of a 64 by 64 image whose occlusion is searched at `downsample`, its reads of surfaces and occlusion
 *  words counted. */
function preBlurOf(downsample: number) {
  const reads = { surfaces: 0, words: 0 }
  const run = shaderRun<{
    spPreBlur: (...args: unknown[]) => Record<string, unknown>
    spFillCells: (pixel: number[], lane: number) => void
  }>(temporalShader(downsample, [4, 2], false, 1), ['spPreBlur', 'spFillCells'], {
    sp: { size: [64, 64, 16, 0] },
    spOcclusionLast: () => [63 / downsample, 63 / downsample].map(Math.trunc),
    spOcclusionPixel: (cell: number[]) => [cell[0]! * downsample, cell[1]! * downsample],
    spOcclusionWord: (cell: number[]) => {
      reads.words++
      return 3 + ((cell[0]! * 7 + cell[1]! * 3) % 9)
    },
    spOcclusionOfWord: (word: number) => [0, 0, 1, word / 16],
    spSurfaceAt: (p: number[]) => {
      reads.surfaces++
      return surfaceAt(p)
    },
    hizOpaqueDepth: (p: number[]) => (sky(p) ? 0 : 0.5),
    spDepthOf: () => 10,
    spFreshOf: (q: number[]) => ({
      light: [0.25 + (q[0]! % 9) / 32, 0.5, 0.25 + (q[1]! % 5) / 32, 1],
      rough: [(q[0]! % 3) / 16, 0, 0],
      back: [0, (q[1]! % 4) / 16, 0],
      noise: 0,
    }),
    spCellPoints: [],
    spCellNormals: [],
    spCellWords: [],
  })
  return { reads, ...run }
}

test('a tap the workgroup’s tile holds is read from it: the pre-blur bit for bit, its surfaces read from the tile at the image’s size', () => {
  for (const downsample of [1, 2]) {
    const { reads, spPreBlur, spFillCells } = preBlurOf(downsample)
    /** The reads of the box's pre-blur (a quarter of the tile of 16) and of the wide one (the tile), each read whole and from the tile. */
    const count = () => ({ 4: { surfaces: 0, words: 0 }, 16: { surfaces: 0, words: 0 } })
    const direct = count()
    const tiled = count()
    let blurs = 0
    for (const at of [
      [10, 10],
      [3, 5],
      [60, 62],
      [27, 44],
      [8, 15],
    ]) {
      for (let lane = 0; lane < 64; lane++) spFillCells(at, lane)
      const s = { ...surfaceAt(at), lit: true, foliage: false }
      const own = { light: [0.5, 0.5, 0.5, 1], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }
      for (const [radius, taps] of [
        [4, 8],
        [16, 16],
      ] as const)
        for (const turn of [0.125, 0.625]) {
          const asked = (cells: boolean, into: ReturnType<typeof count>) => {
            reads.surfaces = reads.words = 0
            const blurred = spPreBlur(
              at,
              s,
              own,
              [0, 0, 1, 0.5],
              true,
              [0.5, 0.25],
              radius,
              taps,
              turn,
              cells,
            )
            into[radius].surfaces += reads.surfaces
            into[radius].words += reads.words
            return blurred
          }
          const where = `${downsample}: ${at} over ${radius} at ${turn}`
          assert.deepEqual(asked(true, tiled), asked(false, direct), where)
          blurs++
        }
    }
    assert.equal(blurs, 20)
    for (const radius of [4, 16] as const) {
      const [read, whole] = [tiled[radius], direct[radius]]
      assert.ok(
        read.words < whole.words,
        `${downsample}, ${radius}: occlusion words ${read.words} of ${whole.words}`,
      )
      if (downsample === 1)
        assert.ok(
          read.surfaces < whole.surfaces,
          `${radius}: ${read.surfaces} of ${whole.surfaces}`,
        )
      else assert.equal(read.surfaces, whole.surfaces, 'downsampled, each tap’s own surface')
    }
    // The box's taps, a quarter of a tile round the pixel, lie mostly in the tile: at the image's size most read no texture.
    if (downsample === 1)
      assert.ok(
        tiled[4].surfaces < direct[4].surfaces / 2 && tiled[4].words < direct[4].words / 2,
        `the box's: ${tiled[4].surfaces} surfaces and ${tiled[4].words} words read of ${direct[4].surfaces}`,
      )
  }
})

test('a tile not filled is never read: the taps read whole', () => {
  const { reads, spPreBlur } = preBlurOf(1)
  const s = { ...surfaceAt([10, 10]), lit: true, foliage: false }
  const own = { light: [0.5, 0.5, 0.5, 1], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }
  const blurred = spPreBlur([10, 10], s, own, [0, 0, 1, 0.5], true, [0.5, 0.25], 4, 8, 0.125, false)
  assert.ok((blurred.support as number) > 1, 'neighbours weighed')
  assert.ok(reads.surfaces > 0 && reads.words > 0, 'each tap read its own surface and occlusion')
})
