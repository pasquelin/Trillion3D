// The HLOD cells above HLOD 0 found around every source's eye (`hlodBuckets.ts`): a cell by a
// page's source is met beside the camera's, a cell met from two eyes told once, and the camera's
// own eye read no more once it is no source (`StreamingSource.others`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { createStreamingSource, type SourceEyes } from '../partition/source.ts'
import { createGridBuckets } from './hlodBuckets.ts'

/** Two cells of HLOD level 1 on grid 1, 2 m wide: one at the origin, one 500 m along x. */
function bucketed() {
  const grid = (level: number) => ({
    ...{ cell: 1 + level, range: 10, priority: 0, level, blocks: false },
    ...{ files: level === 0, main: level === 0, flat: true },
  })
  const grids = [grid(0), grid(1)]
  const at = (x: number) => [x, 0, 0, x + 2, 1, 2]
  const chain = {
    level: Uint8Array.of(1, 1),
    grid: Uint16Array.of(1, 1),
    bounds: Float64Array.from([at(0), at(500)].flat()),
  } as never
  // A source whose every eye meets what lies within its grid's range: the set's own answer.
  const source = createStreamingSource(resolveWorldStreaming(), {
    scheme: 'hashSet',
    hlod: { grids },
  })
  const eyes: number[][] = []
  const meets = (bounds: ArrayLike<number>, at: number) =>
    eyes.some(([x]) => Math.abs(bounds[at] - x) <= 10)
  const buckets = createGridBuckets(chain, grids, { ...source, meets })
  return { buckets, eyes }
}

test('the cells above HLOD 0 are met around every source eye, each once', () => {
  const { buckets, eyes } = bucketed()
  const met: number[] = []
  const visit = (cell: number) => void met.push(cell)
  eyes.push([0], [500])
  // The camera at the origin alone.
  buckets.near(1, 0, 0, visit)
  assert.deepEqual(met, [0])
  // A page's source 500 m off: both, the camera's eye counting.
  met.length = 0
  const others: SourceEyes = { view: true, eyes: Float64Array.of(500, 0, 0), count: 1 }
  buckets.near(1, 0, 0, visit, others)
  assert.deepEqual(met, [0, 1])
  // The camera no source: the source's alone.
  met.length = 0
  buckets.near(1, 0, 0, visit, { ...others, view: false })
  assert.deepEqual(met, [1])
  // Two eyes on one cell: told once.
  met.length = 0
  buckets.near(1, 500, 0, visit, others)
  assert.deepEqual(met, [1])
})
