// The list of rows the camera's cut asks for and never draws (`asking.ts`): a row enters once, at
// a revision of the list, written into `work` as it enters; one holding more pages resident than as
// it was last asked for is asked again, at a new revision, and the next cut is another; one past the
// room waits its turn; a row leaves as it is shown or once no hand-over asked for it over
// `ASK_IDLE_CUTS` cuts, the last row moved to its place; a readback says the revision it was cut on.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { GpuCut } from '../../gpu/core/selection.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { askRoot, type DagRun } from './runtime/runtimeOps.ts'
import {
  ASK_IDLE_CUTS,
  askedUnder,
  askRow,
  createAskingRows,
  dropIdle,
  dropRow,
  stampAsked,
} from './asking.ts'
import { ASK_ROWS } from './shader/floorWgsl.ts'

/** A list from word 10 of a `work` whose writes are noted: the word written and its two values. */
function listOf() {
  const writes: number[][] = []
  const device = {
    queue: {
      writeBuffer: (_buffer: unknown, at: number, data: ArrayBuffer, offset: number) => {
        const words = new Uint32Array(data, offset, 2)
        writes.push([at / 4, words[0], words[1]])
      },
    },
  } as unknown as GPUDevice
  return { rows: createAskingRows(device, {} as GPUBuffer, 10), writes }
}

test('a row enters once, at a revision of the list, written into work as it enters', () => {
  const { rows, writes } = listOf()
  assert.equal(askRow(rows, 7, 300, 1), 1)
  assert.equal(askRow(rows, 9, 400, 1), 2)
  assert.equal(askRow(rows, 7, 300, 2), 1, 'asked again, it stays at its revision')
  assert.equal(rows.count, 2)
  assert.deepEqual(writes, [
    [10, 7, 300],
    [12, 9, 400],
  ])
})

test('a listed row holding more pages resident than as it was last asked for is asked again, at a new revision; holding as many or fewer, it keeps its own', () => {
  const { rows, writes } = listOf()
  assert.equal(askRow(rows, 7, 300, 1, 1), 1)
  assert.equal(askRow(rows, 9, 400, 1, 1), 2)
  assert.equal(askRow(rows, 7, 300, 2, 1), 1, 'as many: its own revision')
  assert.equal(
    askRow(rows, 7, 300, 3, 3),
    3,
    'two pages landed: a readback cut on them asks past them',
  )
  assert.equal(
    askRow(rows, 7, 300, 4, 2),
    3,
    'a page left: a readback cut since asks no more of it',
  )
  assert.equal(askRow(rows, 7, 300, 5, 3), 4, 'it landed again')
  assert.equal(writes.length, 2, 'the rows the cut walks are the same: nothing written')
  assert.ok(dropRow(rows, 7))
  assert.equal(
    askRow(rows, 9, 400, 6, 2),
    5,
    'moved into its place, it keeps what it held: one more landed',
  )
})

test('a row asked again as its pages landed makes the next cut another, its readback taken; as it stood, the cut in hand stands', () => {
  const { rows } = listOf()
  const state = { residencyRevision: 0, withdrawnRevision: 0, last: null }
  const packed = { rootNodes: Uint32Array.of(NO_INDEX), rootBases: Uint32Array.of(300) }
  const run = { resources: { asking: rows, packed, owner: { serial: 1 } }, state }
  askRoot(run as unknown as DagRun, 0, true, 1)
  assert.equal(state.residencyRevision, 1, 'it entered')
  askRoot(run as unknown as DagRun, 0, true, 1)
  assert.equal(state.residencyRevision, 1, 'asked again as it stood')
  askRoot(run as unknown as DagRun, 0, true, 2)
  assert.equal(state.residencyRevision, 2, 'a page of it landed')
})

test('a row its mover lets go leaves the list and makes the next cut another; taken again, it enters anew', () => {
  const { rows } = listOf()
  const state = { residencyRevision: 0, withdrawnRevision: 0, last: null }
  const packed = { rootNodes: Uint32Array.of(NO_INDEX), rootBases: Uint32Array.of(300) }
  const run = {
    resources: { asking: rows, packed, owner: { serial: 1 } },
    state,
  } as unknown as DagRun
  assert.equal(askRoot(run, 0, true, 2), 1)
  assert.equal(askRoot(run, 0, false), undefined)
  assert.deepEqual(
    [rows.count, state.residencyRevision],
    [0, 2],
    'it left: the next cut is another',
  )
  askRoot(run, 0, false)
  assert.equal(state.residencyRevision, 2, 'let go again, listed no more: nothing')
  assert.equal(askRoot(run, 0, true, 2), 2, 'taken again: at a new revision, whatever it holds')
})

test('one past the room waits its turn, and takes the place a row leaves', () => {
  const { rows } = listOf()
  for (let w = 0; w < ASK_ROWS; w++) askRow(rows, w, 1000 + w, 1)
  assert.equal(askRow(rows, ASK_ROWS, 5, 1), undefined, 'the list is full')
  assert.ok(dropRow(rows, 3), 'a row shown leaves')
  assert.equal(askRow(rows, ASK_ROWS, 5, 1), ASK_ROWS + 1)
})

test('a row leaves as it is shown or idle, the last moved to its place and written there', () => {
  const { rows, writes } = listOf()
  for (const w of [1, 2, 3]) askRow(rows, w, 100 * w, 0)
  writes.length = 0
  assert.ok(dropRow(rows, 1))
  assert.deepEqual([...rows.pairs.slice(0, 4)], [3, 300, 2, 200])
  assert.deepEqual(writes, [[10, 3, 300]])
  assert.equal(dropRow(rows, 1), false, 'not listed any more')
  askRow(rows, 2, 200, ASK_IDLE_CUTS + 1)
  assert.equal(dropIdle(rows, ASK_IDLE_CUTS), false, 'none idle yet')
  assert.ok(dropIdle(rows, ASK_IDLE_CUTS + 1), 'the row no hand-over asked for since leaves')
  assert.deepEqual([rows.count, rows.pairs[0]], [1, 2])
})

test('a readback says the revision of the list it was cut on, none before', () => {
  const cut = {} as GpuCut
  assert.equal(askedUnder(cut), -1)
  assert.equal(askedUnder(undefined), -1)
  stampAsked(cut, 0)
  assert.equal(askedUnder(cut), 0)
})
