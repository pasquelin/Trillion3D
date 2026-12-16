// A terrain's heights by blocks (`groundBlocks.ts`): the least and the most over a rectangle of
// samples, its whole blocks read once each, are the words a scan of every sample answers, to the
// bit — zeros of both signs, NaNs and infinities among them —; a write seen by the components it
// reached alone; nothing allocated once the blocks are made.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lcgRandom } from '../../../../../../math/src/sequence/random.ts'
import { terrainGrid } from '../../grid.ts'
import { terrainSamples, type TerrainSamples } from '../../samples.ts'
import { groundRangeOfBlocks, groundRangeOfSamples } from './groundBlocks.ts'

const SPECIALS = [0, -0, Number.NaN, Infinity, -Infinity, 1e-30, -1e-30]

/** A terrain of 3 × 2 components of 16 quads, its heights drawn by `rand`, specials among them
 *  where `hostile`. */
function terrain(rand: () => number, hostile: boolean) {
  const grid = terrainGrid([3, 2], 16, 0.25)
  const heights = Array.from({ length: grid.samplesX * grid.samplesZ }, () =>
    hostile && rand() < 0.3
      ? SPECIALS[Math.floor(rand() * SPECIALS.length)]!
      : Math.round((rand() - 0.5) * 8) / 4,
  )
  return terrainSamples(grid, heights)
}

/** Both answers over `n` random rectangles of `data`, compared word for word. */
function compare(data: TerrainSamples, rand: () => number, n: number, what: string) {
  const ours = new Float64Array(2),
    scan = new Float64Array(2)
  const { samplesX, samplesZ } = data.grid
  for (let k = 0; k < n; k++) {
    const pick = (m: number) => Math.floor(rand() * m)
    const a = pick(samplesX),
      b = pick(samplesX),
      c = pick(samplesZ),
      d = pick(samplesZ)
    const [i0, i1, j0, j1] = [Math.min(a, b), Math.max(a, b), Math.min(c, d), Math.max(c, d)]
    groundRangeOfBlocks(data, i0, i1, j0, j1, ours)
    groundRangeOfSamples(data, i0, i1, j0, j1, scan)
    for (const w of [0, 1])
      assert.ok(
        Object.is(ours[w], scan[w]),
        `${what} [${i0}, ${i1}] × [${j0}, ${j1}] ${w}: ${ours[w]} for ${scan[w]}`,
      )
  }
}

test('the least and the most over a rectangle by blocks are those of every sample, to the bit', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const rand = lcgRandom(seed)
    compare(terrain(rand, seed % 2 === 0), rand, 400, `seed ${seed}`)
  }
  // Flat at 0, at -0, and both: the first zero of the scan.
  const rand = lcgRandom(99)
  const flat = terrain(rand, false)
  flat.heights.fill(0)
  compare(flat, rand, 100, '+0')
  const negative = terrain(rand, false)
  negative.heights.fill(-0)
  compare(negative, rand, 100, '-0')
  const both = terrain(rand, false)
  both.heights.forEach((_, k) => (both.heights[k] = k % 3 ? 0 : -0))
  compare(both, rand, 100, '±0')
})

test('a write is seen by the blocks of the components it reached, the others kept', () => {
  const rand = lcgRandom(7)
  const data = terrain(rand, false)
  compare(data, rand, 50, 'before')
  // A write in the second component, its revision raised, as the terrain's writes raise it.
  const { samplesX } = data.grid
  for (let j = 3; j <= 12; j++) for (let i = 20; i <= 30; i++) data.heights[j * samplesX + i] = 50
  data.revisions[1]!++
  data.revision++
  compare(data, rand, 200, 'after a write')
  // An edge sample two components share, both raised.
  data.heights[5 * samplesX + 32] = -40
  data.revisions[1]!++
  data.revisions[2]!++
  data.revision++
  compare(data, rand, 200, 'after an edge')
})
