// The sorted translucency is a module, on by default, a switch over the project switch
// `sortedTranslucentPixels`: a world that says nothing draws as it always did — the switch off by default,
// the code never fetched —, and the switch, as every layer resolves it, still decides while the
// module runs. Off, no layer is sorted — the blend programs built without the stage that collects,
// the row wanting no image, so its code is never asked —; the stop gives back what the session holds
// of the sorting's code, through the retire list, destroyed at once outside a frame, and the start
// sorts again. A turn of the word is told to the world (`turned`, which a world binds to its open
// session's release and image, `slotTurned`), and a session opened while the module is off is told
// so, as a stop is, and sorts none. Turned on after the session's first image, no frame waits for any
// compile, the layers sorted once the programs, the code, the combination and the buffers landed.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { SORTED_TRANSLUCENCY_MODULE } from '../../../../sdk-core/src/modules/sortedTranslucency/descriptor.ts'
import { drawnAskingNone, drawnUntil, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { releaseSlotViews } from '../../frame/slots/run.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { loadSortedTranslucencyCode } from './kit.fixture.ts'
import { sortedSession } from './sortedSession.fixture.ts'
import {
  openedAfterStop,
  slotWorld,
  turnedOnLater,
  wordTurnsGate,
} from '../../session/world/slotWorld.fixture.ts'
import { declared } from '../../../../sdk-core/src/modules/descriptor.fixture.ts'

/** The pane's session opened with `settings` under a world's gate on its sorting (`slotWorld`),
 *  the family served by the test behind its gate. */
const sortedWorld = (t: TestContext, settings: Record<string, unknown> = {}) =>
  slotWorld(
    t,
    'sortedTranslucency',
    servedFamily('sortedTranslucency', loadSortedTranslucencyCode),
    (gate) => sortedSession({ ...settings, sortedTranslucencyGate: gate }),
  )

test('the sorted translucency module is on by default, with no part', () => {
  assert.deepEqual(declared(SORTED_TRANSLUCENCY_MODULE), ['sortedTranslucency', true, [], []])
})

test("the sorting's word turns its world's gate and tells the world; a session opened while off is told too", (t) =>
  wordTurnsGate(t, 'sortedTranslucency'))

test('on: the layers sorted; off: all it holds given back, none sorted, the programs built without the stage; on again: sorted', async (t) => {
  const world = sortedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await drawnUntil(session, () => session.collected() > 0)
  assert.ok(session.collected() > 0, 'the layers collected')
  assert.ok(session.alive() > 0, 'its buffers held')
  world.modules.page.set('sortedTranslucency', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(session.alive(), 0, 'all given back')
  const sorted = session.collected()
  await drawnUntil(session, () => !session.collects())
  assert.equal(session.collects(), false, 'built again without the stage that collects')
  assert.deepEqual(
    [session.collected(), session.alive()],
    [sorted, 0],
    'off: none sorted, none held',
  )
  world.modules.page.set('sortedTranslucency', true)
  await drawnUntil(session, () => session.collected() > sorted)
  assert.ok(session.collected() > sorted, 'back on: sorted again')
})

test('a session opened with the switch on draws its first image sorted: its code asks the combination and the first buffers at the preparation, which that image waits for', async (t) => {
  const world = sortedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await session.draw(1)
  assert.equal(session.firstImageSorted(), true, 'the first image composed sorted')
})

test('a view parked or let go gives back its sorted buffers, retired, the module running', async (t) => {
  const world = sortedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await drawnUntil(session, () => session.collected() > 0)
  assert.ok(session.alive() > 0, 'its buffers held')
  // What a parked view's passes give back (`disposeViewPasses`), the pass slots' share among them.
  releaseSlotViews(session.rt.gpu)
  assert.ok(session.alive() > 0, 'retired, not destroyed while an image may name them')
  destroyAllRetired(session.gpu.device)
  assert.equal(session.alive(), 0, 'all given back')
})

test('a session opened after the stop, its switch on, is told so, asks no code and sorts nothing from its first image', async (t) => {
  const world = sortedWorld(t)
  const session = openedAfterStop(world, 'sortedTranslucency')
  world.served.open()
  await session.backend.prepare()
  assert.equal(session.collects(), false, 'opened without the stage that collects')
  await session.draw(3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([session.collected(), session.alive()], [0, 0])
})

test('the module on, the switch off — its default, a world that says nothing: no code asked, nothing sorted nor held, as before the module', async (t) => {
  const world = sortedWorld(t, { sortedTranslucentPixels: false })
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  await drawnAskingNone(world.served, session)
  assert.deepEqual([session.collects(), session.collected(), session.alive()], [false, 0, 0])
})

test('opened with the module off, turned on after its first image: no frame held, the layers sorted once all landed', async (t) => {
  const world = sortedWorld(t)
  world.modules.page.set('sortedTranslucency', false)
  const session = world.open()
  world.served.open()
  const turn = () => world.modules.page.set('sortedTranslucency', true)
  await turnedOnLater(session, turn, () => session.collected() > 0)
  assert.ok(session.collected() > 0, 'sorted once they landed')
})
