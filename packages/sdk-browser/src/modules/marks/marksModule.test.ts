// The tyre marks are a module, on by default: a world that says nothing sees its vehicles mark the
// ground, their code fetched by the first image of a session whose world holds a mark, never by
// one whose vehicles laid none. Off, nothing is laid nor drawn and nothing fetched; the stop gives
// back all the session's marks hold on the GPU, destroyed at once where no open image may name it,
// and the world's ring with it. A session closed — a device lost and the world opened again — keeps
// the world's ring, which the next session's first image sends whole. Their row stands after the
// decals', where the surfaces are written.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { writeNode } from '../../../../sdk-core/src/modules/marks/ring/markStore.ts'
import {
  MARK_NODE_WORDS,
  NO_PREVIOUS,
} from '../../../../sdk-core/src/modules/marks/ring/markLayout.ts'
import { drawnUntil, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import {
  emptyAsksNothing,
  moduleSession,
  stopGivesBack,
} from '../../frame/slots/slotModule.fixture.ts'
import { PASS_SLOTS } from '../../frame/slots/table.ts'
import { DECALS_SLOT } from '../decals/engine.ts'
import { createMarksGate } from './world/gate.ts'
import { MARKS_SLOT } from './engine.ts'
import { loadMarkCode } from './kit.fixture.ts'
import { wordTurnsGate } from '../../session/world/slotWorld.fixture.ts'

/** The marks' buffers, by their label: the view's uniform, the nodes' and the heads' copies. */
const BUFFER = /^Trillion3D tyre marks (view|nodes|heads)$/

/** A world's marks holding one strip of two nodes across the lit quad, born now. */
function withStrip(store = createMarksGate()) {
  store.clock ??= Float64Array.of(1)
  // Point, normal, half width, rubber, print, tread's phase (`TRACK_SAMPLE`).
  const sample = Float64Array.of(-0.5, 0, 0, 0, 0, 1, 0.1, 1, 0, 0)
  const first = writeNode(store, sample, 0, NO_PREVIOUS)
  sample[0] = 0.5
  sample[9] = 25
  writeNode(store, sample, 0, first)
  return store
}

/** The images a test draws at most while the marks' program compiles. */
const MOST_IMAGES = 200

/** The marks' passes `session`'s device recorded. */
const markPasses = (session: { passes(label: string): number }) =>
  session.passes('render Trillion3D tyre marks')

/** A session of the lit quad over the world's marks `marks`, their code served at once. */
function markSession(t: TestContext, marks = createMarksGate()) {
  return { ...moduleSession(t, 'marks', loadMarkCode, { marksGate: marks }), marks }
}

test('the marks’ row stands after the decals’, where the surfaces are written', () => {
  assert.equal(PASS_SLOTS.indexOf(MARKS_SLOT), PASS_SLOTS.indexOf(DECALS_SLOT) + 1)
  assert.deepEqual(MARKS_SLOT.points, ['writtenSurfaces'])
})

test("the marks' word turns their world's gate and tells the world; a session opened while off is told too", (t) =>
  wordTurnsGate(t, 'marks'))

test('no word: a strip is laid over the surfaces in one draw, its code fetched by the first image that holds a mark', async (t) => {
  const { session, served } = markSession(t, withStrip())
  await session.backend.prepare()
  assert.ok(served.asked() > 0, 'its code asked')
  await drawnUntil(session, () => markPasses(session) > 0, MOST_IMAGES)
  assert.ok(markPasses(session) > 0, 'laid over the surfaces')
})

test('a world whose vehicles laid no mark asks nothing of them and holds nothing, the module on or off', async (t) => {
  const { session, served, marks } = markSession(t)
  await emptyAsksNothing(session, served, marks, MARKS_SLOT, () => markPasses(session))
})

test('off: no mark drawn, all they held given back at once — the world’s ring too —; on again, drawn once a mark is laid', async (t) => {
  const { session, marks } = markSession(t, withStrip())
  await session.backend.prepare()
  await drawnUntil(session, () => markPasses(session) > 0, MOST_IMAGES)
  const buffers = session.gpu.buffers.filter((buffer) => BUFFER.test(buffer.label ?? ''))
  assert.equal(buffers.length, 3, 'the view’s uniform, the nodes’ and the heads’ copies')
  const before = await stopGivesBack(session, marks, MARKS_SLOT, buffers, () => markPasses(session))
  assert.deepEqual([marks.count, marks.nodes], [0, undefined], 'the world’s ring let go')
  marks.drawn = true
  withStrip(marks)
  await drawnUntil(session, () => markPasses(session) > before, MOST_IMAGES)
  assert.ok(markPasses(session) > before, 'laid again')
})

test('a session closed keeps the world’s ring: the next one’s first image sends it whole', async (t) => {
  const marks = withStrip()
  const served = servedFamily('marks', loadMarkCode)
  served.open()
  t.after(() => served.restore())
  const first = litSession({ marksGate: marks })
  await first.backend.prepare()
  await drawnUntil(first, () => markPasses(first) > 0, MOST_IMAGES)
  // The close a device's loss runs (`disposeSession`): every row's code gives back what it holds.
  first.close()
  assert.deepEqual([marks.count, marks.laid], [2, 2], 'the ring the world’s, whole')
  const session = litSession({ marksGate: marks })
  t.after(() => session.close())
  await session.backend.prepare()
  await drawnUntil(session, () => markPasses(session) > 0, MOST_IMAGES)
  assert.ok(markPasses(session) > 0, 'laid again by the next session')
  const copy = session.gpu.buffers.find((made) => made.label === 'Trillion3D tyre marks nodes')!
  const sent = new Float32Array((copy as unknown as { data: Uint8Array }).data.slice().buffer)
  assert.deepEqual(
    [...sent.subarray(0, 2 * MARK_NODE_WORDS)],
    [...marks.nodes!.subarray(0, 2 * MARK_NODE_WORDS)],
    'both nodes sent to the new copy',
  )
})
