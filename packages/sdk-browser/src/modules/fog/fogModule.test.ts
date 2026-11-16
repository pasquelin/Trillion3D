// The volumetric fog and the local fog volumes are a module, on by default, a switch over the fog's
// settings and the scene's fog: a world that says nothing draws its fog as it always did, and the
// settings — as a saved scene, a quality level or the page write them — still turn the volume and
// the local volumes off while the module runs. Off, no volume is built and no local volume drawn:
// the row wants no image, so the fog's code is never asked, the stop gives back what the session
// holds of it through the retire list, destroyed at once outside a frame, and empties the light
// buffer's block of local volumes, which the programs that lay the fog walk; the height fog's
// analytic law, the scene's fog, is drawn all the same. The start draws them again. A session
// opened while the module is off is told so, and draws none.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { FOG_MODULE } from '../../../../sdk-core/src/modules/fog/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { draw, servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { FOG_PASS_SLOT } from './engine.ts'
import { createFogGate } from './world/engine.ts'
import { loadFogCode } from './kit.fixture.ts'
import { drawnUntil as drawUntil, fogSession } from './fogSession.fixture.ts'

/** A height fog that builds a volume (`volumetric`). */
const VOLUMETRIC = { baseDensity: 0.01, volumetric: true }

type Fog = ReturnType<typeof fogSession>

/** A session of a local fog volume under a volumetric height fog, `context` over its own (the fog's
 *  settings), opened under a world's gate on the fog, its modules over the fog's life
 *  (`createSlotLife`) told as a world tells its open session — on, its views drawn again; off, what
 *  it holds given back —, the family served by the test behind its gate. */
function fogWorld(t: TestContext, context: Partial<EngineContext> = {}) {
  const served = servedFamily('fog', loadFogCode)
  const gate = createFogGate()
  const released: boolean[] = []
  let fog: Fog | undefined
  const life = createSlotLife(gate, (drawn) => {
    if (drawn) fog?.session.backend.passSlotStarted()
    else if (fog) released.push(fog.session.backend.releasePassSlot('fog'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { fog: life },
  })
  t.after(async () => {
    modules.dispose()
    await fog?.session.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (fog = fogSession(true, { ...context, fogGate: gate }, VOLUMETRIC))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

test('the fog module is on by default, with no part; the fog’s settings family is no module’s', () => {
  const { name, enabledByDefault, requires, parts } = FOG_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['fog', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.volumetricFog, undefined)
})

test('off, the row wants no image whatever the scene holds', () => {
  const gate = createFogGate()
  const rt = {
    context: { fogGate: gate, sceneLocalFog: { count: 1 } },
    setup: { localFog: true },
    lights: { store: {} },
  } as unknown as WebgpuPagesRuntime
  assert.equal(FOG_PASS_SLOT.wanted(rt), true)
  gate.drawn = false
  assert.equal(FOG_PASS_SLOT.wanted(rt), false)
})

test('on, the row wants no image for local volumes the settings draw none of', () => {
  const context: Record<string, unknown> = { sceneLocalFog: { count: 1 }, localFogVolumes: false }
  const rt = {
    context,
    setup: { localFog: true },
    lights: { store: {} },
  } as unknown as WebgpuPagesRuntime
  assert.equal(FOG_PASS_SLOT.wanted(rt), false, 'the code would publish none')
  context.localFogVolumes = true
  assert.equal(FOG_PASS_SLOT.wanted(rt), true, 'drawn by the settings: wanted')
})

test('on: the volume and the local volume drawn; off: all given back, the block empty, the height fog drawn; on again: drawn', async (t) => {
  const world = fogWorld(t)
  const fog = world.open()
  world.served.open()
  await fog.session.backend.prepare()
  assert.ok(await drawUntil(fog, () => fog.heightFog() > 0 && !!fog.liveTiles()), 'drawn')
  const { rt } = fog.session
  assert.ok(rt.gpu.fogVolume?.gpu, "the volume's work made by the code")
  assert.deepEqual([fog.published(), fog.inBlock()], [1, 1], 'the local volume drawn')
  assert.ok(fog.held() > 0, 'the code holds the volume and the lists')
  world.modules.page.set('fog', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  destroyAllRetired(rt.gpu.device!)
  assert.equal(fog.held(), 0, 'all given back')
  assert.equal(fog.inBlock(), 0, 'the light buffer holds no local volume')
  const heightFog = fog.heightFog()
  await draw(fog.session.backend, 2)
  assert.ok(fog.heightFog() > heightFog, "off: the height fog's analytic law drawn all the same")
  assert.deepEqual([fog.held(), fog.inBlock(), fog.published()], [0, 0, undefined], 'off: none')
  assert.equal(rt.gpu.fogVolume?.gpu, undefined, 'off: no volume made again')
  world.modules.page.set('fog', true)
  assert.ok(await drawUntil(fog, () => fog.published() === 1), 'back on: the local volume drawn')
  assert.equal(fog.inBlock(), 1)
  assert.ok(rt.gpu.fogVolume?.gpu, 'back on: the volume made again')
})

test('a session opened after the stop is told so, asks no code and draws no fog volume, the height fog drawn', async (t) => {
  const world = fogWorld(t)
  world.modules.page.set('fog', false)
  const fog = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  world.served.open()
  await fog.session.backend.prepare()
  assert.ok(await drawUntil(fog, () => fog.heightFog() > 0), 'the height fog drawn')
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([fog.held(), fog.inBlock(), fog.published()], [0, 0, undefined])
  assert.equal(fog.session.rt.gpu.fogVolume?.gpu, undefined)
})

test('the module on, the volume and the local volumes switched off by their settings — as a saved scene or a quality level writes them: none drawn, as before the module', async (t) => {
  const world = fogWorld(t, { volumetricFogQuality: 'off', localFogVolumes: false })
  const fog = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  world.served.open()
  await fog.session.backend.prepare()
  assert.ok(await drawUntil(fog, () => fog.heightFog() > 0), 'the height fog drawn')
  // The settings draw nothing of the fog's own: its row wants no image, so its code is never asked
  // and no view's local volumes are made — none published, nothing held.
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([fog.held(), fog.inBlock(), fog.published()], [0, 0, undefined], 'none drawn')
  assert.equal(fog.session.rt.gpu.fogVolume?.gpu, undefined, 'no volume made')
})
