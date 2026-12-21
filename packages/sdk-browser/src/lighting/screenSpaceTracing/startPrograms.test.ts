// The screen reflections' programs are started by each frame entry (`startScreenReflectionPrograms`,
// #1677): once started for the settings the view holds, a frame entry asks them no more — no reading
// of the settings, no plan made, no program looked up — until a setting is written.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice, tellingGate } from '../deferred/gatedDevice.fixture.ts'
import { settingsWritten, trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { screenReflectionsAsked, startScreenReflectionPrograms } from './stage.ts'

test('frame entries with unchanged settings start the screen reflections’ programs once, and again once a setting is written', () => {
  installGpuGlobals()
  const { device } = gatedDevice()
  const context: Record<string, unknown> = trackSettings({})
  const gate = tellingGate()
  // Each ask of the programs reads the gate their landing tells (`screenReflectionProgramsStarted`).
  let asks = 0
  const rt = {
    gpu: { device, reflection: {} },
    lights: { store: { unlit: false } },
    run: {
      diagnostic: 'beauty',
      get gate() {
        asks++
        return gate
      },
    },
    views: { main: { overrides: { lighting: true, reflections: true, specular: [1, 1, 1] } } },
    context,
  } as unknown as WebgpuPagesRuntime
  for (let frame = 0; frame < 8; frame++) startScreenReflectionPrograms(rt)
  assert.equal(asks, 1, 'asked at the first entry alone')
  context.screenReflectionTiles = true
  settingsWritten(context)
  startScreenReflectionPrograms(rt)
  startScreenReflectionPrograms(rt)
  assert.equal(asks, 2, 'asked again once, for the settings written')
})

test('the main view’s camera context starts the programs of its own settings, once, whichever context each entry runs in', () => {
  installGpuGlobals()
  const { device } = gatedDevice()
  const base = trackSettings({})
  // A camera's post-process over the session's settings (`cameraPost.ts`): one revision for both.
  const camera = trackSettings({ screenReflectionTiles: true }, base)
  let asks = 0
  const gate = tellingGate()
  const main: { overrides: object; postContext?: object } = {
    overrides: { lighting: true, reflections: true, specular: [1, 1, 1] },
  }
  const rt = {
    gpu: { device, reflection: {} },
    lights: { store: { unlit: false } },
    run: {
      diagnostic: 'beauty',
      get gate() {
        asks++
        return gate
      },
    },
    views: { main },
    context: base,
  } as unknown as WebgpuPagesRuntime
  startScreenReflectionPrograms(rt)
  // The main view drawn from its camera: its settings are the camera's, the revision unchanged.
  main.postContext = camera
  startScreenReflectionPrograms(rt)
  assert.equal(asks, 2, 'the camera’s settings asked')
  // The entries run in the camera's context (the session's frame) or the session's (the loop's
  // entry, a view drawn beside): the programs serve the main view, asked no more.
  for (let frame = 0; frame < 8; frame++) {
    rt.context = (frame % 2 ? camera : base) as WebgpuPagesRuntime['context']
    startScreenReflectionPrograms(rt)
  }
  assert.equal(asks, 2, 'alternating contexts ask nothing more')
})

test('an image whose settings stand, the screen reflections’ programs landed, looks up none of them, and again once a setting is written', async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  const context: Record<string, unknown> = trackSettings({})
  const gate = tellingGate()
  let asks = 0
  const rt = {
    gpu: { device, reflection: { lit: { held: { valid: true } } }, surfaces: {} },
    vis: { gpuHiz: { depth: () => ({}) } },
    lights: { store: { unlit: false } },
    run: {
      diagnostic: 'beauty',
      get gate() {
        asks++
        return gate
      },
    },
    context,
  } as unknown as WebgpuPagesRuntime
  assert.equal(screenReflectionsAsked(rt, true, false), false, 'started, not landed')
  for (let round = 0; round < 4 && !screenReflectionsAsked(rt, true, false); round++) await land()
  assert.equal(screenReflectionsAsked(rt, true, false), true, 'landed')
  const landedAsks = asks
  for (let frame = 0; frame < 8; frame++)
    assert.equal(screenReflectionsAsked(rt, true, false), true)
  assert.equal(asks, landedAsks, 'no program looked up once landed')
  context.screenReflectionTiles = true
  settingsWritten(context)
  screenReflectionsAsked(rt, true, false)
  assert.ok(asks > landedAsks, 'looked up again for the settings written')
})

test('two contexts drawn in turn, their settings standing, read none of them and look up no program once each landed', async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  // The main view and a camera drawn beside it (`cameraPost.ts`): each read of a context's
  // settings reads this one, and the reflections' plan is made again only of a reading.
  let reads = 0
  const counted = () =>
    trackSettings(
      Object.defineProperty({}, 'screenReflectionTiles', {
        enumerable: true,
        get: () => (reads++, true),
      }),
    )
  const [main, camera] = [counted(), counted()]
  const gate = tellingGate()
  let asks = 0
  const rt = {
    gpu: { device, reflection: { lit: { held: { valid: true } } }, surfaces: {} },
    vis: { gpuHiz: { depth: () => ({}) } },
    lights: { store: { unlit: false } },
    run: {
      diagnostic: 'beauty',
      get gate() {
        asks++
        return gate
      },
    },
    context: main,
  } as unknown as WebgpuPagesRuntime
  const asked = (context: object) => {
    rt.context = context as WebgpuPagesRuntime['context']
    return screenReflectionsAsked(rt, true, false)
  }
  for (let round = 0; round < 8 && !(asked(main) && asked(camera)); round++) await land()
  assert.ok(asked(main) && asked(camera), 'both landed')
  const landed = { asks, reads }
  for (let frame = 0; frame < 8; frame++) assert.equal(asked(frame % 2 ? camera : main), true)
  assert.deepEqual({ asks, reads }, landed, 'no setting read, no plan made, no program looked up')
})

test('a camera tracked over the session, sharing its revision, looks up its programs once and the session once after a setting written in the session', async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  // A real camera's post-process over the session's settings (`cameraPost.ts`): one revision for both.
  const session: Record<string, unknown> = trackSettings({})
  const camera = trackSettings({ screenReflectionTiles: true }, session)
  const gate = tellingGate()
  let asks = 0
  const rt = {
    gpu: { device, reflection: { lit: { held: { valid: true } } }, surfaces: {} },
    vis: { gpuHiz: { depth: () => ({}) } },
    lights: { store: { unlit: false } },
    run: {
      diagnostic: 'beauty',
      get gate() {
        asks++
        return gate
      },
    },
    context: session,
  } as unknown as WebgpuPagesRuntime
  const asked = (context: object) => {
    rt.context = context as WebgpuPagesRuntime['context']
    return screenReflectionsAsked(rt, true, false)
  }
  for (let round = 0; round < 8 && !(asked(session) && asked(camera)); round++) await land()
  assert.ok(asked(session) && asked(camera), 'both landed')
  // The session takes the camera's tiles: its programs are the camera's, landed already.
  session.screenReflectionTiles = true
  settingsWritten(session)
  const before = asks
  assert.equal(asked(session), true, 'the session’s programs, landed')
  const sessionAsks = asks - before
  assert.equal(sessionAsks, 1, 'the session looked its programs up again, once')
  assert.equal(asked(camera), true, 'the camera’s programs, landed')
  const cameraAsks = asks - before - sessionAsks
  assert.equal(
    cameraAsks,
    1,
    'the camera looked its programs up again, once, its revision the session’s',
  )
  const looked = asks
  for (let frame = 0; frame < 8; frame++) assert.equal(asked(frame % 2 ? camera : session), true)
  assert.equal(asks, looked, 'once each: contexts drawn in turn look up nothing more')
})
