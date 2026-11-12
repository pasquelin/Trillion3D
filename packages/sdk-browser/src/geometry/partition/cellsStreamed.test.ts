// Whether a placement streamed what its sources wish (`cellsStreamed.ts`) meets each cell as the plan
// met it (`plan.ts`, `visit`): under an HLOD level forced, a file no HLOD 0 cell covers streams by its
// main grid's own range — nothing stands in its place —, so the query waits for it to be placed; a
// file an HLOD 0 cell covers is not wished, its stand-in standing for it.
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

/** A placement whose last plan wished cell 0 at the origin on its main grid, a file of no layer
 *  unless `layered`, the camera on it and HLOD level 1 forced, its file placed or not (`placed`). */
function streamedOf(layered: boolean, placed: boolean) {
  const grids = [grid(50, -1), grid(100, 0)]
  const partition = { scheme: 'hashSet' as const, flat: true, hlod: { grids } }
  const streaming = resolveWorldStreaming({ hlodForcedLevel: 1 })
  const source = createSourceSet(createStreamingSource(streaming, partition), streaming, partition)
  source.adopt(undefined)
  source.weigh()
  source.set([0, 0, 0], [0, 0, -1])
  const square = [0, 0, 0, 10, 1, 10]
  const record = {
    ...{ main: 0, url: 'cell.json', grid: [0, 0, 0], bounds: square },
    ...(layered && { hlod: [0, square, 1] }),
  } as unknown as TableCell
  const wished = new Map<number, ArrayLike<number>>([[0, square]])
  const z: StreamedState = {
    planned: {
      ...{ main: wished, alone: layered ? new Map() : wished },
      ...{ leaves: new Map(), pages: [] },
    },
    ...{ grids, pulls: [], streaming, source, index: { cell: () => record } },
    rows: { held: new Map<number, unknown>(placed ? [[0, {}]] : []), resting: new Set<number>() },
    ...{ hlod: { streamed: () => true }, frame: {}, blockedIn: undefined, instance: 0 },
    ...{ planning: { stale: () => false }, view: { stands: () => true } },
  }
  return cellsStreamed(z, source.seen, undefined, () => false, undefined, streaming)
}

test('an HLOD level forced, a file of no layer is waited for at its own range; one an HLOD 0 cell covers is not', () => {
  assert.equal(streamedOf(false, false), false, 'its file not placed: not complete')
  assert.equal(streamedOf(false, true), true, 'placed: complete')
  assert.equal(streamedOf(true, false), true, 'covered: its stand-in stands, nothing waits')
})
