// The traced reflections are a module, on by default, a switch over `reflectionQuality`: a world
// that says nothing traces — its code fetched as the preparation starts, the trace's kernels asked
// once the programs the first image binds landed, no image waiting for either, the first one
// included (#1677) —, and the setting, as every layer resolves it, still decides while
// the module runs. Off, the reflections' settings resolve as `reflectionQuality: 'off'` — the one
// reader folds the module's word in —, the row wants no image and the code is called by none; the
// stop gives back what the session holds of the trace, through the retire list, destroyed at once
// outside a frame, and the start traces again. A turn of the word is told to the world (`turned`,
// which a world binds to its open session's release and image, `slotTurned`), and a session opened
// while the module is off is told so, as a stop is, and traces none. Turned on after the session's
// first image, no frame waits for any compile, the kernels swapped in once they landed. A device
// that cannot make the trace's kernels no longer refuses the scene: its images are drawn untraced,
// the refusal told once. Opened running or turned on after the first image, the images are drawn as
// with the module off until the code is held and the kernels landed — never a view lit from a
// reflection no ray traced —, then traced.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, drawnAskingNone, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'
import { createReflectionSettingsReader } from '../../lighting/reflections/settings.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { runtime } from '../../frame/slots/passSlotRun.fixture.ts'
import { REFLECTIONS_SLOT } from './engine.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  pipelinesCompiling,
  programsAsked,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { held, refusingTrace, TRACE, tracedWorld, until } from './tracedWorld.fixture.ts'
import {
  openedAfterStop,
  openedRunning,
  prepared,
  wordTurnsGate,
} from '../../session/world/slotWorld.fixture.ts'

test("the trace's word turns its world's gate and tells the world; a session opened while off is told too", (t) =>
  wordTurnsGate(t, 'reflections'))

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
  // The kernels are asked swapped in (`askReflectionKernels`), which `programsAsked` never counts:
  // an ask is seen by the swaps a page's read would wait for.
  passSlot.ask?.(viewed(false), device)
  assert.equal(swapsSettled(device), undefined, 'a raw view asks no kernel')
  passSlot.ask?.(viewed(true, glass), device)
  assert.equal(swapsSettled(device), undefined, 'the see-through surfaces alone: none either')
  assert.equal(programsAsked(device), 0, 'nor any program the next image would wait for')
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

test('on: the kernels made after the preparation and the grids kept; off: all given back, nothing traced; on again: kept again', async (t) => {
  const world = tracedWorld(t)
  const session = await prepared(world, world.open())
  const waited = await until(session, () => held(session).kernels && held(session).grids > 0)
  assert.deepEqual(waited, [], 'no frame waited for the kernels')
  const on = held(session)
  assert.deepEqual([on.grids > 0, on.kernels, on.traces], [true, true, true], 'the grids kept')
  world.modules.page.set('reflections', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.equal(held(session).grids, 0, 'all given back')
  await draw(session.backend, 3)
  assert.deepEqual(
    [held(session).grids, held(session).traces],
    [0, false],
    'off: none traced, none held',
  )
  world.modules.page.set('reflections', true)
  await until(session, () => held(session).grids > 0)
  assert.deepEqual([held(session).grids > 0, held(session).traces], [true, true], 'back on')
})

test('a session opened after the stop is told so, asks no code and traces nothing from its first image', async (t) => {
  const world = tracedWorld(t)
  const session = openedAfterStop(world, 'reflections')
  await drawnAskingNone(world.served, session)
  assert.deepEqual(held(session), { grids: 0, kernels: false, traces: false })
})

test("the module on, the setting off: nothing traced, as `reflectionQuality: 'off'` always drew", async (t) => {
  const world = tracedWorld(t, { reflectionQuality: 'off' })
  const session = await prepared(world, openedRunning(world))
  await draw(session.backend, 3)
  assert.equal(held(session).traces, false)
})

test('the code is fetched as the preparation starts, and the kernels are asked once the programs the first image binds landed, none held', async (t) => {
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
  await prepared(world, session)
  assert.equal(askedAtStart, 1, 'the code asked before the first step of the preparation')
  assert.equal(madeIn, steps.at(-1), 'the kernels asked after the last step’s wait')
  assert.equal(steps.at(-1), 'programs of the first image')
  const waited = await until(session, () => held(session).kernels)
  assert.deepEqual(waited, [], 'no frame waited for them')
})

test("a device that cannot make the trace's kernels no longer refuses the scene: drawn untraced, the refusal told once", async (t) => {
  const world = tracedWorld(t)
  const session = world.open()
  refusingTrace(session)
  const told: string[] = []
  Object.assign(session.rt.diag, { diagnosticFailure: (code: string) => void told.push(code) })
  await prepared(world, session)
  await settleImages(session, 8)
  assert.deepEqual(
    [told.filter((code) => code === 'reflection-kernels-refused').length, held(session).traces],
    [1, false],
    'told once, nothing traced',
  )
})

test("opened running, the code on its way: the preparation ends without it, the images drawn as `reflectionQuality: 'off'` until the code is held and the kernels landed, no frame held, then traced", async (t) => {
  const world = tracedWorld(t)
  const session = openedRunning(world)
  const { rt, backend } = session
  // The code held back behind the test's gate: the preparation ends all the same (#1677).
  let ended = false
  void backend.prepare().then(() => (ended = true))
  await stepUntil(() => ended, 50, turn)
  assert.equal(ended, true, 'the preparation ends without the code')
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
  image()
  image()
  world.served.open()
  await stepUntil(
    () => drawn.at(-1)?.[1],
    50,
    async () => {
      await turn()
      image()
    },
  )
  // Meanwhile the view's reflections fall back to the screen's trace, as with the module off
  // (`resolveScreenSpaceMethod`): its programs are the module off's image's, none of the trace's.
  assert.deepEqual(
    waited.filter((label) => !label.startsWith('Trillion3D screen reflection')),
    [],
    'no frame waited for the code nor the kernels',
  )
  assert.ok(
    drawn.some(([ready]) => !ready),
    'images drawn before the code and the kernels landed',
  )
  const wrong = drawn.filter(([ready, traced]) => ready !== traced)
  assert.deepEqual(wrong, [], "drawn as 'off' until both landed, traced from the image after")
  assert.equal(drawn.at(-1)?.[1], true, 'then traced')
})

test("refused after the first image: the trace's program made once and told once, asked again only by the module's next start", async (t) => {
  const world = tracedWorld(t)
  const session = openedAfterStop(world, 'reflections')
  const made = refusingTrace(session)
  const told: string[] = []
  Object.assign(session.rt.diag, { diagnosticFailure: (code: string) => void told.push(code) })
  await prepared(world, session)
  await draw(session.backend, 2)
  world.modules.page.set('reflections', true)
  await settleImages(session, 8)
  const refusals = () => told.filter((code) => code === 'reflection-kernels-refused').length
  assert.deepEqual([made(), refusals(), held(session).kernels], [1, 1, false], 'kept, told once')
  world.modules.page.set('reflections', false)
  world.modules.page.set('reflections', true)
  await settleImages(session, 8)
  assert.deepEqual([made(), refusals()], [2, 2], 'the start asks them again')
})

test('opened with the module off, turned on after its first image: no frame held, the kernels swapped in once landed', async (t) => {
  const world = tracedWorld(t)
  const session = await prepared(world, openedAfterStop(world, 'reflections'))
  await draw(session.backend, 2)
  world.modules.page.set('reflections', true)
  const waited = await until(session, () => held(session).kernels && held(session).grids > 0)
  assert.deepEqual(waited, [], 'no frame waited for any compile')
  assert.deepEqual([held(session).kernels, held(session).grids > 0], [true, true])
})

test("turned on after the first image: drawn as `reflectionQuality: 'off'` until the code is held and the kernels landed, no frame held, then traced", async (t) => {
  const world = tracedWorld(t)
  const session = openedAfterStop(world, 'reflections')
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
  await stepUntil(
    () => drawn.at(-1)?.[1],
    50,
    async () => {
      await turn()
      image()
    },
  )
  assert.deepEqual(waited, [], 'no frame waited for the code nor the kernels')
  assert.ok(
    drawn.some(([ready]) => !ready),
    'images drawn before the code and the kernels landed',
  )
  const wrong = drawn.filter(([ready, traced]) => ready !== traced)
  assert.deepEqual(wrong, [], "drawn as 'off' until both landed, traced from the image after")
  assert.equal(drawn.at(-1)?.[1], true, 'then traced')
})
