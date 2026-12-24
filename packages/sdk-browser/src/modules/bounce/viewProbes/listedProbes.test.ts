// The kernels over the probes run over the probes on a lit surface alone (#1598, `placeWgsl.ts`, run in JavaScript by `shaderRun`): the
// placement lists each probe it writes on a lit surface, and `probeArgs` dispatches the kernels over the probes in use over the rows that
// list holds, not over every uniform probe of the grid. A view of nothing lights no probe: its kernels over the probes dispatch none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { placeShader } from './placeWgsl.ts'
import { screenDataShader } from './screenDataWgsl.ts'

/** Two levels of a gather of eight texels a side: the finest twelve texels a side with its border, the next six. */
const LEVELS = 2
const PLACE = placeShader([4, 2], LEVELS)
/** A grid of four tiles by two, three rows of atlas, four adaptive probes at most; a gather of eight texels a side. */
const sp = { size: [64, 32, 16, 0], grid: [4, 2, 3, 4], counts: [0, 8, 0, 8], mode: [0, 0, 0, 0] }

/** The arguments `probeArgs` writes from the counts `counts` (the adaptive probes placed, then the probes listed). */
function argsOf(counts: number[]) {
  const args = new Array<number>(6 + 3 * LEVELS).fill(-1)
  const { probeArgs } = shaderRun<{ probeArgs: () => void }>(PLACE, ['probeArgs'], {
    sp,
    counts: [...counts, ...new Array<number>(12).fill(0)],
    args,
  })
  probeArgs()
  return args
}

test('in a view with no probe on a lit surface the kernels over the probes dispatch no row', () => {
  // The eight uniform probes are written, none on a lit surface, no adaptive one placed.
  const args = argsOf([0, 0])
  assert.deepEqual(
    [args[1], args[4], args[7], args[10]],
    [0, 0, 0, 0],
    `the rows of the probes, of their texels and of each level: ${args}`,
  )
})

test('three probes on a lit surface over a grid of four take one row, its texels and those of each level', () => {
  const args = argsOf([0, 3])
  assert.deepEqual(args.slice(0, 6), [4, 1, 1, 4, 1, 1])
  // The finest level twelve texels a side, the next six, both in groups of eight.
  assert.deepEqual(args.slice(6), [6, 2, 1, 3, 1, 1])
})

test('the placement lists each probe it writes on a lit surface, and none on no lit surface', () => {
  const counts = [0, 0, 0, 0, 0, 0]
  const store = () => {}
  const { spWriteProbe } = shaderRun<{ spWriteProbe: (index: number, pix: number[]) => void }>(
    PLACE,
    ['spWriteProbe'],
    {
      sp,
      counts,
      pixels: new Array<number>(12).fill(0),
      info: { store },
      normal: { store },
      spSurfaceAt: (pix: number[]) => ({
        lit: pix[0]! < 8,
        P: [0, 0, 5],
        N: [0, 0, 1],
        z: 0.2,
        hair: false,
        foliage: false,
        backface: false,
      }),
      spDepthOf: () => 5,
      spMotionOf: () => ({ speed: 0 }),
    },
  )
  spWriteProbe(2, [3, 0])
  spWriteProbe(5, [20, 0])
  spWriteProbe(9, [4, 16])
  assert.deepEqual(counts.slice(1, 4), [2, 2, 9])
})

test('a kernel over the probes reads the probe its place in the list names, none past the list', () => {
  const { spListed, spListedAtlas } = shaderRun<{
    spListed: (place: number[]) => boolean
    spListedAtlas: (place: number[]) => number[]
  }>(screenDataShader([4, 2]), ['spListed', 'spListedAtlas'], {
    sp,
    probeCounts: [0, 3, 5, 9, 2],
  })
  assert.deepEqual(spListedAtlas([1, 0]), [1, 2])
  assert.deepEqual(spListedAtlas([2, 0]), [2, 0])
  assert.deepEqual(
    [spListed([0, 0]), spListed([2, 0]), spListed([3, 0]), spListed([0, 1])],
    [true, true, false, false],
  )
})
