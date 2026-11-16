// The traced reflections are a module, on by default, a switch over `reflectionQuality`: a world
// that says nothing traces as it always did — the trace's kernels asked at the preparation and the
// first image waiting for them —, and the setting, as every layer resolves it, still decides while
// the module runs. Off, the reflections' settings resolve as `reflectionQuality: 'off'` — the one
// reader folds the module's word in —, the row wants no image and the code is called by none; the
// stop gives back what the session holds of the trace, through the retire list, destroyed at once
// outside a frame, and the start traces again. A turn of the word is told to the world (`turned`,
// which a world binds to its open session's release and image, `slotTurned`), and a session opened
// while the module is off is told so, as a stop is, and traces none. Turned on after the session's
// first image, no frame waits for any compile, the kernels swapped in once they landed. A device
// that cannot make the trace's kernels refuses the scene at its preparation, as it always did; the
// code is fetched as the preparation starts, and the kernels compile beside the visibility programs.
// Turned on after the first image, the images are drawn as with the module off until the code is
// held and the kernels landed — never a view lit from a reflection no ray traced —, then traced.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { REFLECTIONS_MODULE } from '../../../../sdk-core/src/modules/reflections/descriptor.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { draw, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { createReflectionSettingsReader } from '../../lighting/reflections/settings.ts'
import { createReflectionsGate } from './world/engine.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { runtime } from '../../frame/slots/passSlotRun.fixture.ts'
import { REFLECTIONS_SLOT } from './engine.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'

type Session = ReturnType<typeof litSession>

/** The grids of the opaque surface's trace, by their label (`traceState.ts`). */
const GRID = 'Trillion3D reflection grid'

/** The program of the trace's kernels, by its label (`reflectionStages.ts`). */
const TRACE = 'Trillion3D reflection trace (subgroups'

/** The lit quad's session opened with `settings` under a world's gate on its reflections, its
 *  modules over the trace's life (`createSlotLife`) told as a world tells its open session —
 *  `session`, once opened: on, its views drawn again; off, what it holds given back —, the family
 *  served by the test behind its gate. */
function tracedWorld(t: TestContext, settings: Record<string, unknown> = {}) {
  const served = servedFamily('reflections', () => import('./reflectionsCode.ts'))
  const gate = createReflectionsGate()
  const released: boolean[] = []
  let session: Session | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('reflections'))
  })
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, reflections: life })
  t.after(() => {
    modules.dispose()
    session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = litSession({ ...settings, reflectionsGate: gate }))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

/** What `session` holds of the trace: the grids of its view's opaque surface not destroyed, whether
 *  its kernels are made, and whether its reflections' settings trace. */
function held({ rt, gpu }: Session) {
  const grids = gpu.textures.filter(
    (texture) => texture.label === GRID && !gpu.destroyed.includes(texture),
  ).length
  const traces = !!rt.gpu.reflection?.settings(rt.context).enabled
  return { grids, kernels: !!rt.vis.reflectionPipelines, traces }
}

/** Images of `session` drawn, a turn of the event loop after each, so what it asks lands, until
 *  `done` or fifty; the compiles its frames waited for meanwhile. */
async function until(session: Session, done: () => boolean) {
  const waited: string[] = []
  for (let image = 0; image < 50 && !done(); image++) {
    await draw(session.backend, 1)
    for (const label of session.waitedFor()) waited.push(label)
    await turn()
  }
  return waited
}

test('the traced reflections module is on by default, with no part', () => {
  const { name, enabledByDefault, requires, parts } = REFLECTIONS_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['reflections', true, [], []])
})

test("the trace's word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createReflectionsGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, reflections: life })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('reflections')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('reflections', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('reflections', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('an image wants the code only where it would trace: the module on, a lit view holding its reflection, the settings tracing; the kernels are asked for none other', async () => {
  /** The pass slots' stand-in runtime, its view lit or raw, holding a reflection, over `context`. */
  const viewed = (lit: boolean, context: Record<string, unknown> = {}) =>
    Object.assign(runtime(lit, context), { gpu: { deferred: {}, reflection: {} } })
  const wanted = REFLECTIONS_SLOT.wanted
  assert.equal(wanted(viewed(true)), true, 'a lit view at the default level')
  assert.equal(wanted(viewed(false)), false, 'a raw view traces nothing')
  assert.equal(wanted(runtime()), false, 'a view with no reflection made')
  assert.equal(wanted(viewed(true, { reflectionsGate: { drawn: false } })), false, 'the module off')
  assert.equal(wanted(viewed(true, { reflectionQuality: 'off' })), false, 'the setting off')
  const glass = { reflectionQuality: 'off', rayTracedTranslucency: 'on' }
  assert.equal(wanted(viewed(true, glass)), true, 'the see-through surfaces traced')
  const glassOff = { ...glass, reflectionsGate: { drawn: false } }
  assert.equal(wanted(viewed(true, glassOff)), false, 'the module off: none traced, glass or not')
  const { passSlot } = await import('./reflectionsCode.ts')
  const { device } = fakeDevice()
  passSlot.ask?.(viewed(false), device)
  assert.equal(pipelinesCompiling(device), false, 'a raw view asks no kernel')
  passSlot.ask?.(viewed(true, glass), device)
  assert.equal(pipelinesCompiling(device), false, 'the see-through surfaces alone: none either')
})

test("the module off resolves the reflections' settings as `reflectionQuality: 'off'`, whatever the setting says; on, the setting decides", () => {
  const off = { drawn: false }
  const moduleOff = createReflectionSettingsReader()({ reflectionsGate: off })
  const settingOff = createReflectionSettingsReader()({ reflectionQuality: 'off' })
  assert.equal(moduleOff.enabled, false, 'the module off traces nothing')
  assert.deepEqual(moduleOff, settingOff, "the settings of `reflectionQuality: 'off'`, each value")
  const read = createReflectionSettingsReader()
  const options = { reflectionsGate: off, reflectionQuality: 'high' as const }
  assert.equal(read(options).enabled, false)
  off.drawn = true
  assert.deepEqual([read(options).enabled, read(options).level], [true, 'high'], 'read live')
})

test('on: the kernels made for the first image and the grids kept; off: all given back, nothing traced; on again: kept again', async (t) => {
  const world = tracedWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  assert.equal(held(session).kernels, true, 'the kernels asked at the preparation, awaited')
  await until(session, () => held(session).grids > 0)
  const on = held(session)
  assert.deepEqual([on.grids > 0, on.kernels, on.traces], [true, true, true], 'the grids kept')
  world.modules.page.set('reflections', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(held(session).grids, 0, 'all given back')
  await draw(session.backend, 3)
  assert.deepEqual([held(session).grids, held(session).traces], [0, false], 'off: none traced, none held')
  world.modules.page.set('reflections', true)
  await until(session, () => held(session).grids > 0)
  assert.deepEqual([held(session).grids > 0, held(session).traces], [true, true], 'back on')
})

test('a session opened after the stop is told so, asks no code and traces nothing from its first image', async (t) => {
  const world = tracedWorld(t)
  world.modules.page.set('reflections', false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual(held(session), { grids: 0, kernels: false, traces: false })
})

test("the module on, the setting off: nothing traced, as `reflectionQuality: 'off'` always drew", async (t) => {
  const world = tracedWorld(t, { reflectionQuality: 'off' })
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 3)
  assert.equal(held(session).traces, false)
})

test('the code is fetched as the preparation starts, and the kernels compile in the step of the visibility programs, as before the trace was a module', async (t) => {
  const steps: string[] = []
  let askedAtStart = -1
  const world = tracedWorld(t, {
    preparationStep: (step: string) => {
      if (!steps.length) askedAtStart = world.served.asked()
      steps.push(step)
    },
  })
  const session = world.open()
  const { device } = session.gpu
  const make = device.createShaderModule.bind(device)
  let madeIn: string | undefined
  device.createShaderModule = (descriptor) => {
    if (descriptor.label?.includes(TRACE)) madeIn ??= steps.at(-1)
    return make(descriptor)
  }
  world.served.open()
  await session.backend.prepare()
  assert.equal(askedAtStart, 1, 'the code asked before the first step of the preparation')
  assert.equal(madeIn, 'visibility programs', 'the kernels compiled with the depth pyramid')
  assert.equal(held(session).kernels, true)
})

test("a device that cannot make the trace's kernels refuses the scene at its preparation, as it always did", async (t) => {
  const world = tracedWorld(t)
  const session = world.open()
  const { device } = session.gpu
  const make = device.createShaderModule.bind(device)
  // The device's compiler refuses the trace's program alone.
  device.createShaderModule = (descriptor) => {
    const made = make(descriptor)
    if (!descriptor.label?.includes(TRACE)) return made
    const refused = [{ type: 'error', message: 'refused' }] as unknown as GPUCompilationMessage[]
    return Object.assign(made, { getCompilationInfo: async () => ({ messages: refused }) })
  }
  world.served.open()
  await assert.rejects(session.backend.prepare(), /WEBGPU_REFLECTIONS_UNAVAILABLE/)
})

test('opened with the module off, turned on after its first image: no frame held, the kernels swapped in once landed', async (t) => {
  const world = tracedWorld(t)
  world.modules.page.set('reflections', false)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  world.modules.page.set('reflections', true)
  const waited = await until(session, () => held(session).kernels && held(session).grids > 0)
  assert.deepEqual(waited, [], 'no frame waited for any compile')
  assert.deepEqual([held(session).kernels, held(session).grids > 0], [true, true])
})

test("turned on after the first image: drawn as `reflectionQuality: 'off'` until the code is held and the kernels landed, no frame held, then traced", async (t) => {
  const world = tracedWorld(t)
  world.modules.page.set('reflections', false)
  const session = world.open()
  const { rt, backend } = session
  await backend.prepare()
  await draw(backend, 2)
  world.modules.page.set('reflections', true)
  // Each image staged, unflushed (a page's read waits for the code and the kernels): whether the
  // session held the code and the kernels as it was drawn, and whether its view was staged traced.
  const drawn: [ready: boolean, traced: boolean][] = []
  const waited: string[] = []
  const image = () => {
    const ready = !!world.served.demand.held() && !!rt.vis.reflectionPipelines
    const staged = rt.gpu.reflection?.stagedFrame
    backend.render(cameraAt(0.1 + drawn.length * 0.02, 5))
    for (const label of session.waitedFor()) waited.push(label)
    const reflection = rt.gpu.reflection
    if (reflection && reflection.stagedFrame !== staged)
      drawn.push([ready, !!reflection.frame.settings?.enabled])
  }
  // The code on its way behind the test's gate: the images drawn without it.
  image()
  image()
  world.served.open()
  for (let at = 0; at < 50 && !drawn.at(-1)?.[1]; at++) {
    await turn()
    image()
  }
  assert.deepEqual(waited, [], 'no frame waited for the code nor the kernels')
  assert.ok(drawn.some(([ready]) => !ready), 'images drawn before the code and the kernels landed')
  const wrong = drawn.filter(([ready, traced]) => ready !== traced)
  assert.deepEqual(wrong, [], "drawn as 'off' until both landed, traced from the image after")
  assert.equal(drawn.at(-1)?.[1], true, 'then traced')
})
