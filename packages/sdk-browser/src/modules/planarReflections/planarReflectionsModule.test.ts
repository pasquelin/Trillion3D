// The planar reflections are a module, on by default: a world that says nothing draws its scene's
// mirrors as it always did. Off, no mirrored view is drawn nor laid — the row wants no image, so
// their code is never asked, and a code that arrived draws none —, the image a scene holding no
// planar reflection draws, the scene's planar reflections kept declared; the stop gives back every
// mirrored view and what it holds, through the retire list, and the start draws them again. A turn
// of the word is told to the world (`turned`, which a world binds to its open session's release and
// image, `slotTurned`), and a session opened while the module is off is told so, as a stop is, and
// draws none.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { PLANAR_REFLECTIONS_MODULE } from '../../../../sdk-core/src/modules/planarReflections/descriptor.ts'
import { draw, drawnAskingNone, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { planarSession } from './planarSession.fixture.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'
import { createPlanarReflectionsGate } from './world/engine.ts'
import { planarMirrorInView } from './engine.ts'
import { openedAfterStop, slotWorld, wordTurnsGate } from '../../session/world/slotWorld.fixture.ts'
import { declared } from '../../../../sdk-core/src/modules/descriptor.fixture.ts'

/** The scene holding the floor mirror under a world's gate on its planar reflections
 *  (`slotWorld`), the family served by the test behind its gate. */
const planarWorld = (t: TestContext) =>
  slotWorld(
    t,
    'planarReflections',
    servedFamily('planarReflections', loadPlanarReflectionsCode),
    (gate) => planarSession(true, { planarReflectionsGate: gate }),
  )

test('the planar reflections module is on by default, with no part', () => {
  assert.deepEqual(declared(PLANAR_REFLECTIONS_MODULE), ['planarReflections', true, [], []])
})

test("the planar reflections' word turns its world's gate and tells the world; a session opened while off is told too", (t) =>
  wordTurnsGate(t, 'planarReflections'))

test('on: the mirror drawn; off: all it holds given back, none drawn, the plane kept; on again: drawn', async (t) => {
  const world = planarWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  assert.equal(session.views(), 1, 'its mirrored view held')
  assert.ok(session.alive() > 0, 'its image and blocks held')
  assert.equal(planarMirrorInView(session.rt), 'floor', 'its mirror in view')
  world.modules.page.set('planarReflections', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  assert.equal(session.views(), 0, 'the mirrored view left at once')
  await session.givenBack()
  assert.equal(session.alive(), 0, 'all it held destroyed')
  assert.equal(planarMirrorInView(session.rt), undefined, 'no mirror in view')
  const prefiltered = session.prefiltered()
  await draw(session.backend, 3)
  assert.deepEqual(
    [session.views(), session.alive(), session.prefiltered()],
    [0, 0, prefiltered],
    'off: none drawn',
  )
  assert.equal(session.store.count, 1, 'the plane kept declared')
  world.modules.page.set('planarReflections', true)
  await draw(session.backend, 2)
  assert.equal(session.views(), 1, 'back on: drawn again')
})

test('a session opened after the stop is told so, asks no code and draws no mirror', async (t) => {
  const world = planarWorld(t)
  const session = openedAfterStop(world, 'planarReflections')
  await drawnAskingNone(world.served, session)
  assert.deepEqual([session.views(), session.alive(), session.prefiltered()], [0, 0, 0])
})

test("the code arrived, the module's word off: the code's drawing gives up its mirrored view and draws none", async () => {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  served.open()
  const gate = createPlanarReflectionsGate()
  const session = planarSession(true, { planarReflectionsGate: gate })
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(session.views(), 1, 'its mirrored view held')
    // The word written alone, no release asked: what keeps the mirror from being drawn is the
    // code's own reading of the module's word, not the code's absence nor the stop.
    gate.drawn = false
    const prefiltered = session.prefiltered()
    await draw(session.backend, 2)
    assert.deepEqual([session.views(), session.prefiltered()], [0, prefiltered])
    assert.equal(planarMirrorInView(session.rt), undefined, 'no mirror in view')
  } finally {
    await session.close()
    served.restore()
  }
})
