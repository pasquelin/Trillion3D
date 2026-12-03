// Whether a placement streamed what its sources wish (`cellsStreamed.ts`) meets each cell file as the
// plan met it (`plan.ts`, `visit`): under an HLOD level forced, a file no HLOD 0 cell covers streams
// by its main grid's own range — nothing stands in its place —, so the query waits for it to be
// placed and shown; a file an HLOD 0 cell covers is not wished, its stand-in standing for it. A file
// whose read is refused for good waits for nothing — a layered one's HLOD 0 cell waits until its
// frame found it lost.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorldStreaming } from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { TableCell } from '../../../../sdk-core/src/scene/core/tablePartition.ts'
import { cellsStreamed, type StreamedState } from './cellsStreamed.ts'
import { createStreamingSource } from './source.ts'
import { createSourceSet } from './sourceSet.ts'

/** A flat grid of loading range `range` at HLOD level `level` (-1: the main grid). */
const grid = (range: number, level: number) => ({
  ...{ cell: 10, range, priority: 0, level, blocks: false },
  ...{ files: level < 0, main: level < 0, flat: true },
})

/** What a case's file is: in an HLOD layer (`layered`), its HLOD 0 cell found lost by the frame
 *  (`lost`), placed, resting — placed and drawing nothing —, refused for good, under HLOD level
 *  `forced` (-1 none). */
type Case = {
  layered?: boolean
  lost?: boolean
  placed?: boolean
  resting?: boolean
  refused?: boolean
  forced?: number
}

/** Whether a placement whose last plan wished cell 0 at the origin on its main grid, the camera on
 *  it asking the cells activated, streamed what it wishes, its file as `c` says. */
function streamedOf(c: Case) {
  const grids = [grid(50, -1), grid(100, 0)]
  const partition = { scheme: 'hashSet' as const, flat: true, hlod: { grids } }
  const streaming = resolveWorldStreaming({ hlodForcedLevel: c.forced ?? -1 })
  const source = createSourceSet(createStreamingSource(streaming, partition), streaming, partition)
  source.adopt(undefined)
  source.weigh()
  source.set([0, 0, 0], [0, 0, -1])
  const square = [0, 0, 0, 10, 1, 10]
  const record = {
    ...{ main: 0, url: 'cell.json', grid: [0, 0, 0], bounds: square },
    ...(c.layered && { hlod: [0, square, 1] }),
  } as unknown as TableCell
  const leaf = { wished: true, activated: true, placed: false, lost: !!c.lost }
  const met = { ...leaf, bounds: square, grid: 1, cells: [0] }
  const leaves = new Map<number, typeof met>(c.layered ? [[0, met]] : [])
  const z: StreamedState = {
    planned: { main: new Map<number, ArrayLike<number>>([[0, square]]), leaves, pages: [] },
    ...{ grids, pulls: [], streaming, source, index: { cell: () => record } },
    rows: {
      held: new Map<number, unknown>(c.placed ? [[0, {}]] : []),
      resting: new Set<number>(c.resting ? [0] : []),
    },
    ...{ hlod: { streamed: () => true }, frame: {}, blockedIn: undefined, instance: 0 },
    ...{ planning: { stale: () => false }, view: { stands: () => true } },
  }
  return cellsStreamed(z, source.seen, undefined, () => !!c.refused, undefined, streaming)
}

test('an HLOD level forced, a file of no layer is waited for at its own range, placed and shown; one an HLOD 0 cell covers is not', () => {
  const forced = 1
  assert.equal(streamedOf({ forced }), false, 'not placed: not complete')
  assert.equal(streamedOf({ forced, placed: true, resting: true }), false, 'placed, not shown')
  assert.equal(streamedOf({ forced, placed: true }), true, 'placed and shown: complete')
  assert.equal(streamedOf({ forced, layered: true }), true, 'covered: its stand-in stands')
})

test('a file refused for good waits for nothing; a layered one waits for its HLOD 0 cell until its frame found it lost', () => {
  assert.equal(streamedOf({}), false, 'not placed, not refused: not complete')
  assert.equal(streamedOf({ refused: true }), true, 'of no layer, refused: complete')
  assert.equal(streamedOf({ layered: true, refused: true }), false, 'its HLOD 0 cell not lost')
  assert.equal(streamedOf({ layered: true, refused: true, lost: true }), true, 'found lost')
})
