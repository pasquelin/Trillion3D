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
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { releaseSlotViews } from '../../frame/slots/run.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { loadSortedTranslucencyCode } from './kit.fixture.ts'
import { sortedSession } from './sortedSession.fixture.ts'
import { createSortedTranslucencyGate } from './world/engine.ts'

type Session = ReturnType<typeof sortedSession>

/** The pane's session opened with `settings` under a world's gate on its sorting, its modules over
 *  the sorting's life (`createSlotLife`) told as a world tells its open session — `session`, once
 *  opened: on, its views drawn again; off, what it holds given back —, the family served by the test
 *  behind its gate. */
function sortedWorld(t: TestContext, settings: Record<string, unknown> = {}) {
  const served = servedFamily('sortedTranslucency', loadSortedTranslucencyCode)
  const gate = createSortedTranslucencyGate()
  const released: boolean[] = []
  let session: Session | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('sortedTranslucency'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { sortedTranslucency: life },
  })
  t.after(() => {
    modules.dispose()
    session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = sortedSession({ ...settings, sortedTranslucencyGate: gate }))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

/** Images of `session` drawn a millisecond apart, so what it asks lands, until `done` or fifty. */
async function until(session: Session, done: () => boolean) {
  for (let image = 0; image < 50 && !done(); image++) {
    await session.draw(1)
    await new Promise((land) => setTimeout(land, 1))
  }
}

test('the sorted translucency module is on by default, with no part', () => {
  const { name, enabledByDefault, requires, parts } = SORTED_TRANSLUCENCY_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['sortedTranslucency', true, [], []])
})

test("the sorting's word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createSortedTranslucencyGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { sortedTranslucency: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('sortedTranslucency')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('sortedTranslucency', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('sortedTranslucency', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('on: the layers sorted; off: all it holds given back, none sorted, the programs built without the stage; on again: sorted', async (t) => {
  const world = sortedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await until(session, () => session.collected() > 0)
  assert.ok(session.collected() > 0, 'the layers collected')
  assert.ok(session.alive() > 0, 'its buffers held')
  world.modules.page.set('sortedTranslucency', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(session.alive(), 0, 'all given back')
  const sorted = session.collected()
  await until(session, () => !session.collects())
  assert.equal(session.collects(), false, 'built again without the stage that collects')
  assert.deepEqual(
    [session.collected(), session.alive()],
    [sorted, 0],
    'off: none sorted, none held',
  )
  world.modules.page.set('sortedTranslucency', true)
  await until(session, () => session.collected() > sorted)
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
  await until(session, () => session.collected() > 0)
  assert.ok(session.alive() > 0, 'its buffers held')
  // What a parked view's passes give back (`disposeViewPasses`), the pass slots' share among them.
  releaseSlotViews(session.rt.gpu)
  assert.ok(session.alive() > 0, 'retired, not destroyed while an image may name them')
  destroyAllRetired(session.gpu.device)
  assert.equal(session.alive(), 0, 'all given back')
})

test('a session opened after the stop, its switch on, is told so, asks no code and sorts nothing from its first image', async (t) => {
  const world = sortedWorld(t)
  world.modules.page.set('sortedTranslucency', false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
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
  world.served.open()
  await session.backend.prepare()
  await session.draw(3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([session.collects(), session.collected(), session.alive()], [false, 0, 0])
})

test('opened with the module off, turned on after its first image: no frame held, the layers sorted once all landed', async (t) => {
  const world = sortedWorld(t)
  world.modules.page.set('sortedTranslucency', false)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await session.draw(2)
  world.modules.page.set('sortedTranslucency', true)
  const held: (string | undefined)[] = []
  for (let image = 0; image < 50 && session.collected() === 0; image++) {
    await session.draw(1)
    for (const label of session.waitedFor()) held.push(label)
    await new Promise((land) => setTimeout(land, 1))
  }
  assert.deepEqual(held, [], 'no frame waited for any compile')
  assert.ok(session.collected() > 0, 'sorted once they landed')
})
