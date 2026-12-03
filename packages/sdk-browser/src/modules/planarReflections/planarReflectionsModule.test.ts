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
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { draw, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { planarSession } from './planarSession.fixture.ts'
import { loadPlanarReflectionsCode } from './kit.fixture.ts'
import { createPlanarReflectionsGate } from './world/engine.ts'
import { planarMirrorInView } from './engine.ts'

/** The scene holding the floor mirror under a world's gate on its planar reflections, its modules
 *  over their life (`createSlotLife`) told as a world tells its open session — `session`, once
 *  opened: on, its views drawn again; off, what it holds given back —, the family served by the
 *  test behind its gate. */
function planarWorld(t: TestContext) {
  const served = servedFamily('planarReflections', loadPlanarReflectionsCode)
  const gate = createPlanarReflectionsGate()
  const released: boolean[] = []
  let session: ReturnType<typeof planarSession> | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('planarReflections'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { planarReflections: life },
  })
  t.after(async () => {
    modules.dispose()
    await session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = planarSession(true, { planarReflectionsGate: gate }))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

test('the planar reflections module is on by default, with no part', () => {
  const { name, enabledByDefault, requires, parts } = PLANAR_REFLECTIONS_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['planarReflections', true, [], []])
})

test("the planar reflections' word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createPlanarReflectionsGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { planarReflections: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('planarReflections')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('planarReflections', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('planarReflections', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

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
  world.modules.page.set('planarReflections', false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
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
