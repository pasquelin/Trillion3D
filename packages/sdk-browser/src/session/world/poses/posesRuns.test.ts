// A frame sends the rows written and no other: a batch's far-apart movers never name the rows between
// them, each of which the engine would follow and upload (`placement/update.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { createPlacementRows, growPlacementRows } from '../../../placement/rows/rows.ts'
import { noModels } from '../models/models.fixture.ts'
import { createWorldPoses } from './poses.ts'
import { eachRun } from './rowRuns.fixture.ts'

type Sent = [rows: unknown, from: number, to: number]

/** What `poses` sends at a frame. */
function sent(poses: ReturnType<typeof createWorldPoses>) {
  const calls: Sent[] = []
  poses.apply(
    object.group(),
    new Map(),
    noModels(),
    eachRun((rows, from, to) => void calls.push([rows, from, to])),
  )
  return calls
}

test('rows far apart are sent alone, in increasing order, and rows that touch as one run', () => {
  const poses = createWorldPoses()
  const batch = { rows: createPlacementRows(10000) } as never
  for (const row of [9000, 5, 6, 7, 700, 6]) poses.touch(batch, row)
  assert.deepEqual(
    sent(poses).map(([, from, to]) => [from, to]),
    [
      [5, 7],
      [700, 700],
      [9000, 9000],
    ],
  )
})

test('a range names each of its rows, and nothing is sent twice', () => {
  const poses = createWorldPoses()
  const batch = { rows: createPlacementRows(100) } as never
  poses.touchRange(batch, 10, 12)
  poses.touchRange(batch, 12, 14)
  assert.deepEqual(
    sent(poses).map(([, from, to]) => [from, to]),
    [[10, 14]],
  )
  assert.deepEqual(sent(poses), [])
})

test('each batch sends its own rows; what a frame sent is not sent at the next', () => {
  const poses = createWorldPoses()
  const a = { rows: createPlacementRows(100) } as never as { rows: unknown }
  const b = { rows: createPlacementRows(100) } as never as { rows: unknown }
  poses.touch(a as never, 1)
  poses.touch(b as never, 2)
  assert.deepEqual(sent(poses), [
    [a.rows, 1, 1],
    [b.rows, 2, 2],
  ])
  poses.touch(a as never, 50)
  assert.deepEqual(sent(poses), [[a.rows, 50, 50]])
})

test('rows settled are not sent, and leave no mark behind for the next frame', () => {
  const poses = createWorldPoses()
  const batch = { rows: createPlacementRows(100) } as never
  poses.touch(batch, 1)
  poses.settle()
  assert.deepEqual(sent(poses), [])
  poses.touch(batch, 2)
  assert.deepEqual(
    sent(poses).map(([, from, to]) => [from, to]),
    [[2, 2]],
  )
})

test('a batch whose rows were replaced sends only what the new rows took', () => {
  const poses = createWorldPoses()
  const batch = { rows: createPlacementRows(10) }
  poses.touch(batch as never, 1)
  batch.rows = growPlacementRows(batch.rows, 20)
  poses.touch(batch as never, 15)
  assert.deepEqual(sent(poses), [[batch.rows, 15, 15]])
})

test('rows replaced after the last write are not sent: the session reads the new ones whole', () => {
  const poses = createWorldPoses()
  const batch = { rows: createPlacementRows(10) }
  poses.touch(batch as never, 1)
  batch.rows = growPlacementRows(batch.rows, 20)
  assert.deepEqual(sent(poses), [])
})

test('every row touched at once is one run, whatever was touched before or after it', () => {
  const poses = createWorldPoses()
  const batch = { rows: createPlacementRows(100) } as never
  poses.touch(batch, 7)
  poses.touchRange(batch, 0, 99)
  poses.touch(batch, 8)
  assert.deepEqual(
    sent(poses).map(([, from, to]) => [from, to]),
    [[0, 99]],
  )
  poses.touch(batch, 3)
  assert.deepEqual(
    sent(poses).map(([, from, to]) => [from, to]),
    [[3, 3]],
  )
})

test('a batch hands all its runs in one call: the engine follows them before it links their cells', () => {
  const poses = createWorldPoses()
  const batch = { rows: createPlacementRows(100) } as never
  for (const row of [40, 2, 90]) poses.touch(batch, row)
  const calls: number[][] = []
  poses.apply(object.group(), new Map(), noModels(), (_, pairs, runs) => {
    calls.push(Array.from(pairs).slice(0, runs * 2))
  })
  assert.deepEqual(calls, [[2, 2, 40, 40, 90, 90]])
})
