// The single-layer water is a module, on by default, a switch over its setting `singleLayerWater`:
// a world that says nothing draws its water as it always did, and the setting, as every layer
// resolves it, still turns it off while the module runs. Off, a water surface is drawn by no pass
// of its own — the row wants no image, so its code is never asked —; the stop gives back what the
// session holds of the water's passes, through the retire list, destroyed at once outside a frame —
// the session's exclusion table alone stays, the front layer's and the object shadows' —, and the
// start draws it again. A turn of the word is told to the world (`turned`, which a world binds to
// its open session's release and image, `slotTurned`), and a session opened while the module is off
// is told so, as a stop is, and draws no water. Turned on after the session's first image — by its
// setting or by the module —, no frame waits for any compile, the water drawn once its programs
// landed.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { WATER_MODULE } from '../../../../sdk-core/src/modules/water/descriptor.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { waterSession } from './waterSession.fixture.ts'
import { createWaterGate } from './world/engine.ts'

/** Whether a resource the device made is one the water's passes hold in the session, by its label:
 *  its targets, the separated sun's stand-in, the sun's masks on the water; not the session's
 *  exclusion table, which stays. */
const heldLabel = (label: string | undefined) =>
  !!label &&
  (label.startsWith('Trillion3D water') ||
    label.endsWith('water mask') ||
    label === 'vsm.projection.water.mask') &&
  !label.includes('exclusion')

/** The grid's water scene opened with `settings` under a world's gate on its water, its modules
 *  over the water's life (`createSlotLife`) told as a world tells its open session — `session`,
 *  once opened: on, its views drawn again; off, what it holds given back —, the family served by
 *  the test behind its gate. */
function waterWorld(t: TestContext, settings: Record<string, unknown> = {}) {
  const served = servedFamily('water', loadWaterCode)
  const gate = createWaterGate()
  const released: boolean[] = []
  let session: ReturnType<typeof waterSession> | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('water'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { water: life },
  })
  t.after(async () => {
    modules.dispose()
    await session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = waterSession(settings, true, gate))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

/** The water's buffers and textures `session`'s device made and has not destroyed. */
const alive = ({ gpu }: ReturnType<typeof waterSession>) =>
  [...gpu.buffers, ...gpu.textures].filter(
    (made) => heldLabel(made.label) && !gpu.destroyed.includes(made),
  ).length

test('the water module is on by default, with no part', () => {
  const { name, enabledByDefault, requires, parts } = WATER_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['water', true, [], []])
})

test("the water's word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createWaterGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { water: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('water')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('water', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('water', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('on: the water drawn; off: all its passes held given back, nothing drawn; on again: drawn', async (t) => {
  const world = waterWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await session.draw(3)
  assert.ok(session.waterCommands() > 0, 'the water drawn')
  assert.ok(alive(session) > 0, 'its targets held')
  // The session's exclusion table as the images left it: none in this scene, which holds no
  // exclusion volume, so no pass cut a water surface by it. The stop gives it back in no case.
  const table = session.rt.blendState.waterTable
  world.modules.page.set('water', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(alive(session), 0, 'all given back')
  assert.equal(session.rt.blendState.waterTable, table, "the session's exclusion table untouched")
  const drawn = session.waterCommands()
  await session.draw(2)
  assert.equal(session.waterCommands(), drawn, 'off: nothing drawn')
  assert.equal(alive(session), 0, 'off: nothing made again')
  world.modules.page.set('water', true)
  await session.draw(3)
  assert.ok(session.waterCommands() > drawn, 'back on: drawn again')
})

// The separated sun's stand-in is made only where the programs keep no sun apart (`waterSeparates`:
// neither project switch on), the composite binding it in the sun's place (`waterGroups.ts`).
test("where the programs keep no sun apart, the stop gives back the separated sun's stand-in", async (t) => {
  const world = waterWorld(t, { singleLayerWaterShadersSupportDistanceFieldShadow: false })
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await session.draw(3)
  const { gpu } = session
  const standIns = () =>
    gpu.textures.filter(
      (made) => made.label === 'Trillion3D water stand-in' && !gpu.destroyed.includes(made),
    ).length
  assert.ok(session.waterCommands() > 0, 'the water drawn')
  assert.equal(standIns(), 1, 'the composite read the stand-in')
  world.modules.page.set('water', false)
  assert.equal(standIns(), 0, 'given back by the stop')
})

test('a session opened after the stop, its setting on, is told so, asks no code and draws no water', async (t) => {
  const world = waterWorld(t)
  world.modules.page.set('water', false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  world.served.open()
  await session.backend.prepare()
  await session.draw(3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([session.waterCommands(), alive(session)], [0, 0])
})

test("the module on, the water's setting off — as a saved scene, the page or the explorer wrote it: no water asked nor drawn, as before the module", async (t) => {
  // The session's setting is what the world's registry resolved from every layer.
  const world = waterWorld(t, { singleLayerWater: false })
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  world.served.open()
  await session.backend.prepare()
  await session.draw(3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([session.waterCommands(), alive(session)], [0, 0])
  session.switchWater(true)
  // Images a millisecond apart, so the code the setting now asks lands, until the water is drawn.
  for (let image = 0; image < 50 && session.waterCommands() === 0; image++) {
    await session.draw(1)
    await new Promise((land) => setTimeout(land, 1))
  }
  assert.ok(session.waterCommands() > 0, 'the setting on: its code asked, the water drawn')
})

/** Images of `session`, prepared and drawn twice with the water off, then turned on by `turn` and
 *  drawn a millisecond apart until the water is drawn or fifty of them: the compiles any frame waited
 *  for meanwhile, by their label, and whether the water was drawn. */
async function turnedOnLater(session: ReturnType<typeof waterSession>, turn: () => void) {
  await session.backend.prepare()
  await session.draw(2)
  turn()
  const held: (string | undefined)[] = []
  for (let image = 0; image < 50 && session.waterCommands() === 0; image++) {
    await session.draw(1)
    for (const label of session.waitedFor()) held.push(label)
    await new Promise((land) => setTimeout(land, 1))
  }
  return { held, drawn: session.waterCommands() > 0 }
}

test('opened with the water setting off, turned on after its first image: no frame held, the water drawn once its programs landed', async (t) => {
  const served = servedFamily('water', loadWaterCode)
  t.after(() => served.restore())
  served.open()
  const session = waterSession({ singleLayerWater: false })
  t.after(() => session.close())
  const { held, drawn } = await turnedOnLater(session, () => session.switchWater(true))
  assert.deepEqual(held, [], 'no frame waited for any compile')
  assert.equal(drawn, true, 'drawn once they landed')
})

test('opened with the water module off, turned on after its first image: no frame held, the water drawn once its programs landed', async (t) => {
  const world = waterWorld(t)
  world.modules.page.set('water', false)
  const session = world.open()
  world.served.open()
  const turn = () => world.modules.page.set('water', true)
  const { held, drawn } = await turnedOnLater(session, turn)
  assert.deepEqual(held, [], 'no frame waited for any compile')
  assert.equal(drawn, true, 'drawn once they landed')
})
