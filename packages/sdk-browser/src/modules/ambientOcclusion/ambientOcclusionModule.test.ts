// The ambient occlusion is a module, on by default, a switch over its settings: a world that says
// nothing draws its occlusion as it always did, and the settings — as a saved scene, a quality
// level, the page or the editor write them — still turn it off while the module runs. Off, no view
// draws it, its ray-traced method's included: the row wants no image, so its code is never asked,
// the lighting is told none (mode 0, its stand-in bound) and keeps no scene trace for its rays; the
// stop gives back what the session's views hold of it, through the retire list, destroyed at once
// outside a frame, and the start draws it again. A turn of the word is told to the world (`turned`,
// which a world binds to its open session's release and image, `slotTurned`), and a session opened
// while the module is off is told so, as a stop is, and draws none.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { AMBIENT_OCCLUSION_MODULE } from '../../../../sdk-core/src/modules/ambientOcclusion/descriptor.ts'
import { MODULE_SETTING_FAMILIES } from '../../../../sdk-core/src/modules/settingFamilies.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { draw, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { releaseSlotViews } from '../../frame/slots/run.ts'
import { encodeAmbientOcclusion, occlusions } from './frame.ts'
import { occlusionRuntime } from './occlusion.fixture.ts'
import { AMBIENT_OCCLUSION_SLOT, rayTracedAoTraced } from './engine.ts'
import { createAmbientOcclusionGate } from './world/engine.ts'

/** The occlusion's code, as its family loads it. */
const loadCode = () => import('./aoCode.ts')

/** Whether a resource the device made is one a view's occlusion holds, by its label: its textures
 *  and its passes' uniforms (`Trillion3D ambient occlusion <name>`), its ray-traced method's
 *  uniforms (`Trillion3D ray traced ambient occlusion params`), its denoiser's rejection texture
 *  (`Trillion3D occlusion denoise rejection`) and the strands' sky occlusion its code lays
 *  (`… sky occlusion`); not the programs' stand-ins, made once on the session's handle of the
 *  device, nor the lighting's own stand-in (`Trillion3D empty ambient occlusion`), which stay. */
const heldLabel = (label: string | undefined) =>
  !!label &&
  (label.startsWith('Trillion3D ambient occlusion ') ||
    label.startsWith('Trillion3D ray traced ambient occlusion params') ||
    label === 'Trillion3D occlusion denoise rejection' ||
    label.includes('sky occlusion')) &&
  !/empty|no history|no vectors/.test(label)

type Session = ReturnType<typeof litSession>

/** The occlusion's buffers and textures `session`'s device made and has not destroyed. */
const alive = ({ gpu }: Session) =>
  [...gpu.buffers, ...gpu.textures].filter(
    (made) => heldLabel(made.label) && !gpu.destroyed.includes(made),
  ).length

/** The commands of the occlusion's passes `session` recorded. */
const occlusionPasses = (session: Session) => session.passes('ambient occlusion')

/** What the lighting was last told of the occlusion (`setAmbientOcclusion`): its mode and share, 0
 *  and 0 for none; recorded from the call on, the session prepared. */
function toldOf({ rt }: { rt: WebgpuPagesRuntime }) {
  const deferred = rt.gpu.deferred!
  const tell = deferred.setAmbientOcclusion
  const told = { mode: -1, amount: -1 }
  deferred.setAmbientOcclusion = (mode: number, amount: number) => {
    told.mode = mode
    told.amount = amount
    tell(mode, amount)
  }
  return told
}

/** The lit quad opened with `context` under a world's gate on its occlusion, its modules over the
 *  occlusion's life (`createSlotLife`) told as a world tells its open session — `session`, once
 *  opened: on, its views drawn again; off, what it holds given back —, the family served by the
 *  test behind its gate. */
function occlusionWorld(t: TestContext, context: Partial<EngineContext> = {}) {
  const served = servedFamily('ambientOcclusion', loadCode)
  const gate = createAmbientOcclusionGate()
  const released: boolean[] = []
  let session: Session | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('ambientOcclusion'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { ambientOcclusion: life },
  })
  t.after(async () => {
    modules.dispose()
    await session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = litSession({ ...context, ambientOcclusionGate: gate }))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

/** A runtime as the row reads it — the settings `context`, the bounce off, a lit store and view —
 *  under the world's word `gate`. */
const rowRuntime = (gate: { drawn: boolean }, context: Record<string, unknown> = {}) =>
  ({
    context: { ...context, ambientOcclusionGate: gate },
    bounce: { wanted: false },
    run: { diagnostic: 'beauty' },
    lights: { store: { unlit: false } },
    views: { active: { overrides: { lighting: true } } },
  }) as unknown as WebgpuPagesRuntime

test('the ambient occlusion module is on by default, with no part; its settings are its own', () => {
  const { name, enabledByDefault, requires, parts } = AMBIENT_OCCLUSION_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['ambientOcclusion', true, [], []])
  assert.equal(MODULE_SETTING_FAMILIES.ambientOcclusion, 'ambientOcclusion')
})

test("the occlusion's word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createAmbientOcclusionGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { ambientOcclusion: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('ambientOcclusion')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('ambientOcclusion', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('ambientOcclusion', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('off, the row wants no image and the lighting keeps no scene trace for the ray-traced occlusion', () => {
  const gate = createAmbientOcclusionGate()
  const rt = rowRuntime(gate, { rayTracedAmbientOcclusion: 'on' })
  assert.deepEqual([AMBIENT_OCCLUSION_SLOT.wanted(rt), rayTracedAoTraced(rt)], [true, true])
  gate.drawn = false
  assert.deepEqual([AMBIENT_OCCLUSION_SLOT.wanted(rt), rayTracedAoTraced(rt)], [false, false])
  // The search alone, the ray-traced method not asked: the same word.
  assert.equal(AMBIENT_OCCLUSION_SLOT.wanted(rowRuntime(gate)), false)
})

test("off, the code asks nothing of the ray-traced method's stage and tells the lighting none", async () => {
  const gate = createAmbientOcclusionGate()
  gate.drawn = false
  installGpuGlobals()
  const run = await occlusionRuntime({
    rayTracedAmbientOcclusion: 'on',
    ambientOcclusionGate: gate,
  })
  const told = toldOf(run)
  // The scene trace the stage would cast through, read where the stage is asked (`sceneRaysOf`).
  let asked = 0
  const surfaceCache = {
    get lighting() {
      asked++
      return undefined
    },
  }
  Object.assign(run.rt, { surfaceCache })
  const draws = run.h.draws.length
  encodeAmbientOcclusion(run.rt, run.h.encoder, run.camera)
  assert.deepEqual([asked, run.h.draws.length - draws], [0, 0], 'no stage asked, nothing drawn')
  assert.deepEqual([told.mode, told.amount], [0, 0], 'the lighting told none')
  gate.drawn = true
  encodeAmbientOcclusion(run.rt, run.h.encoder, run.camera)
  assert.ok(asked > 0, 'on: the stage asked of the scene trace')
})

test('on: the occlusion drawn; off: all its views held given back, none drawn nor applied; on again: drawn', async (t) => {
  const world = occlusionWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  const told = toldOf(session)
  await draw(session.backend, 3)
  assert.ok(occlusionPasses(session) > 0, 'the occlusion drawn')
  assert.ok(alive(session) > 0, 'its targets held')
  assert.ok(told.mode > 0, 'the lighting applies it')
  world.modules.page.set('ambientOcclusion', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(alive(session), 0, 'all given back')
  const drawn = occlusionPasses(session)
  await draw(session.backend, 2)
  assert.equal(occlusionPasses(session), drawn, 'off: nothing drawn')
  assert.equal(alive(session), 0, 'off: nothing made again')
  assert.deepEqual([told.mode, told.amount], [0, 0], 'off: the lighting applies none')
  world.modules.page.set('ambientOcclusion', true)
  await draw(session.backend, 3)
  assert.ok(occlusionPasses(session) > drawn, 'back on: drawn again')
  assert.ok(told.mode > 0, 'back on: applied again')
})

test('a view parked or let go gives back its occlusion: its state, made again by its next image', async (t) => {
  const world = occlusionWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.ok(occlusions.get(session.rt.gpu)?.view, 'the view holds its textures')
  releaseSlotViews(session.rt.gpu)
  assert.equal(occlusions.get(session.rt.gpu), undefined, 'given back (releaseView)')
  await draw(session.backend, 2)
  assert.ok(occlusions.get(session.rt.gpu)?.view, 'made again by the next image')
})

test('a session opened after the stop is told so, asks no code and draws no occlusion', async (t) => {
  const world = occlusionWorld(t)
  world.modules.page.set('ambientOcclusion', false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([occlusionPasses(session), alive(session)], [0, 0])
})

test('the module on, the occlusion switched off by its settings — as a scene or a quality level writes them: none asked nor drawn, as before the module', async (t) => {
  // The session's settings are what the world's registry resolved from every layer.
  const world = occlusionWorld(t, { ambientOcclusion: false } as Partial<EngineContext>)
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([occlusionPasses(session), alive(session)], [0, 0])
  // The setting written on, as the world's registry writes a session's context.
  Object.assign(session.rt.context, { ambientOcclusion: true })
  settingsWritten(session.rt.context)
  // Images a turn apart, so the code the settings now ask lands, until the occlusion is drawn.
  for (let image = 0; image < 50 && occlusionPasses(session) === 0; image++) {
    await draw(session.backend, 1)
    await turn()
  }
  assert.ok(occlusionPasses(session) > 0, 'the settings on: its code asked, the occlusion drawn')
})
