// The displaced relief is a module, on by default, a switch over the `tessellation` setting and the
// scene's displaced materials: a world that says nothing tessellates its displaced surfaces as it
// always did, and the setting still turns the tessellation off while the module runs. Off, nothing
// is tessellated whatever they say — every reader of the image's tessellation follows one rule
// (`tessellationWanted`, through `displacementOn`), the displaced surfaces drawn flat —, the row
// wants no image so its code is never asked, and no raster holds an instance; the stop gives back
// what the session's views hold of it, through the retire list, destroyed at once outside a frame;
// the start tessellates again. A session opened while the module is off is told so and tessellates
// nothing from its first image.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DISPLACEMENT_MODULE } from '../../../../sdk-core/src/modules/displacement/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { draw, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { tessellationWanted } from '../../visibility/tessellation/wanted.ts'
import { DISPLACEMENT_SLOT, displacementOn } from './engine.ts'
import { loadDisplacementCode } from './kit.fixture.ts'
import { createDisplacementGate } from './world/engine.ts'
import { displacedSession } from './displacedSession.fixture.ts'

type Session = ReturnType<typeof displacedSession>

/** The displaced quad opened with `context` under a world's gate on its displaced surfaces, its
 *  modules over the displacement's life (`createSlotLife`) told as a world tells its open session —
 *  on, its views drawn again; off, what it holds given back —, the family served by the test. */
function displacementWorld(t: TestContext, context: Partial<EngineContext> = {}) {
  const served = servedFamily('displacement', loadDisplacementCode)
  served.open()
  const gate = createDisplacementGate()
  const released: boolean[] = []
  let opened: Session | undefined
  const life = createSlotLife(gate, (on) => {
    const backend = opened?.session.backend
    if (on) backend?.passSlotStarted()
    else if (backend) released.push(backend.releasePassSlot('displacement'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { displacement: life },
  })
  t.after(async () => {
    modules.dispose()
    await opened?.session.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    opened = displacedSession(true, { ...context, displacementGate: gate })
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

/** Whether the image of `session` tessellates, as every reader of it reads it. */
const tessellates = ({ session }: Session) => tessellationWanted(session.rt)

/** Two images of `opened`, the session `world` opened, drawn: the family never asked, the displaced
 *  surfaces drawn flat, no raster holding an instance and nothing made. */
async function drawnFlat(world: ReturnType<typeof displacementWorld>, opened: Session) {
  await opened.session.backend.prepare()
  await draw(opened.session.backend, 2)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.equal(tessellates(opened), false, 'drawn flat')
  assert.deepEqual([opened.held(), opened.live()], [undefined, 0])
}

test('the displacement module is on by default, with no part, and the tessellation family is its own', () => {
  const { name, enabledByDefault, requires, parts } = DISPLACEMENT_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['displacement', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.tessellation, 'displacement')
})

test('its word turns its world’s gate and tells the world; a session opened while off is told too', (t) => {
  const gate = createDisplacementGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { displacement: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('displacement')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('displacement', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('displacement', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('off, the session tessellates nothing and its row wants no image, whatever the setting says', () => {
  const gate = createDisplacementGate()
  const rt = {
    context: { displacementGate: gate },
    vis: { materialTable: { displaced: { count: 1 } } },
  } as unknown as WebgpuPagesRuntime
  assert.deepEqual([displacementOn(rt), DISPLACEMENT_SLOT.wanted(rt)], [true, true], 'on')
  gate.drawn = false
  assert.deepEqual([displacementOn(rt), DISPLACEMENT_SLOT.wanted(rt)], [false, false], 'off')
  gate.drawn = true
  Object.assign(rt.context, { tessellation: false })
  settingsWritten(rt.context)
  assert.deepEqual([displacementOn(rt), DISPLACEMENT_SLOT.wanted(rt)], [false, false], 'set off')
})

test('on: tessellated; off: all its views hold given back, nothing tessellated; on again: tessellated', async (t) => {
  const world = displacementWorld(t)
  const opened = world.open()
  const { session, held, live } = opened
  await session.backend.prepare()
  await draw(session.backend, 2)
  assert.ok(tessellates(opened) && held() && live() > 0, 'tessellated, its instance held')
  world.modules.page.set('displacement', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(live(), 0, 'all given back')
  assert.equal(held(), undefined, 'no raster holds an instance')
  await draw(session.backend, 2)
  assert.equal(tessellates(opened), false, 'off: the displaced surfaces drawn flat')
  assert.deepEqual([held(), live()], [undefined, 0], 'off: nothing made again')
  world.modules.page.set('displacement', true)
  await draw(session.backend, 2)
  assert.ok(tessellates(opened) && held() && live() > 0, 'back on: tessellated again')
})

test('a session opened after the stop is told so, asks no code and tessellates nothing from its first image', async (t) => {
  const world = displacementWorld(t)
  world.modules.page.set('displacement', false)
  const opened = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  await drawnFlat(world, opened)
})

test('the module on, the setting off: nothing asked nor tessellated', async (t) => {
  // The session's settings are what the world's registry resolved from every layer.
  const world = displacementWorld(t, { tessellation: false } as Partial<EngineContext>)
  const opened = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  await drawnFlat(world, opened)
})
