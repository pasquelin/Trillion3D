// A main readback is read at the ranks its readout held when it was copied (#1618, I4): the tables
// grow beside the ones the frames cut on and go in place at a frame's entry while readbacks copied
// from the old readout are still in flight (`queueGrowth.ts`, `commitGrownTables`); one of those
// lands on the old layout's words — its drawn list, its priorities, its counts at their own
// offsets —, never read at the offsets of the readout made since.
import test from 'node:test'
import assert from 'node:assert/strict'
import { landMain, type MainCopy } from './dispatchRead.ts'
import { createDagRuntimeState } from './runtime/runtimeState.ts'
import { createDagOutputScratch } from './uniforms.ts'
import { stagedOutputBytes, OUT_COUNT } from './layout.ts'
import { countWord, listWords, PEAK_VISIBLE, priorityWord } from './readoutWords.ts'
import type { MainCut } from './dispatch.ts'
import type { DagResources } from './resources.ts'
import type { SelectionUniforms } from '../../gpu/core/selection.ts'

/** The ranks of the readout a readback was copied from, and of the one made since. */
const OLD = 8,
  NEW = 64
/** The caps of its lists then and now. */
const OLD_CAPS = { nodes: 4, candidates: 8, visible: 16 },
  NEW_CAPS = { nodes: 64, candidates: 128, visible: 256 }

/** A readback copied from a readout of `listCap` ranks: one request of 3 pages from page 40, a
 *  drawn list of pages 5 and 9, the most clusters a pass drew. */
function copiedAt(listCap: number) {
  const ints = new Uint32Array(stagedOutputBytes(listCap) / 4)
  ints[OUT_COUNT] = 1
  ints[listWords(0)] = 40
  ints[priorityWord(listCap)] = 7
  ints[countWord(listCap)] = 3
  const drawn = listWords(listCap)
  ints[drawn] = 2
  ints[drawn + PEAK_VISIBLE] = 11
  ints.set([5, 9], drawn + listWords(0))
  return ints.buffer
}

test('a readback copied from the readout before a growth is read at its own ranks, not the new ones', () => {
  const judged: unknown[] = []
  const state = createDagRuntimeState()
  // Released: its landing asks no growth of the lists, which this test does not hold.
  state.disposed = true
  const resources = {
    listCap: NEW,
    readbackBytes: stagedOutputBytes(NEW),
    outputBytes: listWords(NEW) * 4,
    listFeedback: (_: unknown, caps: unknown) => void judged.push(caps),
    listCaps: NEW_CAPS,
  } as unknown as DagResources
  const cut = { resources, state, scratch: [createDagOutputScratch()], reads: 0 } as MainCut
  const tag: MainCopy = {
    cut,
    captured: {} as SelectionUniforms,
    serial: 1,
    listCap: OLD,
    listCaps: OLD_CAPS,
    world: 0,
    withdrawn: 0,
    asked: -1,
  }
  landMain(copiedAt(OLD), {} as GPUBuffer, tag)
  const result = state.last?.result
  assert.ok(result, 'adopted')
  assert.deepEqual([...result.drawablePageIds!], [5, 9], 'its drawn list, at its own offset')
  assert.equal(result.peaks?.visible, 11, 'what its passes asked')
  assert.deepEqual(Array.from(result.pageIds).slice(0, 3), [40, 41, 42], 'its request, its count')
  assert.deepEqual(judged, [OLD_CAPS], 'its peaks against the caps its lists held, not the new')
  // The roots changed since: never adopted, but what it was made over is read (#1745).
  assert.equal(state.readRevision, 0)
  state.withdrawnRevision = 3
  state.last = null
  landMain(copiedAt(OLD), {} as GPUBuffer, Object.assign(tag, { withdrawn: 2 }))
  assert.deepEqual([state.last, state.readRevision], [null, 2])
})
