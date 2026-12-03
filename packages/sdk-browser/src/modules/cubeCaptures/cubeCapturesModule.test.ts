// The cube captures are a module, on by default, a switch over their setting
// `cubeCaptures`: a world that says nothing makes its scene's captures as it always did, and
// the setting, as every layer resolves it, still turns them off while the module runs. Off, no
// capture is made — the row wants no image, so their code is never asked, and a code that arrived
// makes none —; the stop gives back what the session holds of the captures, through the retire
// list, destroyed at once outside a frame, and the start makes them again; their setting turned off,
// the look at an image gives them back through the retire list too; a page's ask to capture
// again draws nothing. A turn of the word is told to the world (`turned`, which a world binds to its
// open session's release and image, `slotTurned`), and a session opened while the module is off is
// told so, as a stop is, and makes none. Turned on after the session's first image, no frame waits
// for any compile, the capture made once its programs landed.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { CUBE_CAPTURES_MODULE } from '../../../../sdk-core/src/modules/cubeCaptures/descriptor.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { drawnQuad } from '../../frame/backend/drawnQuad.fixture.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { capturesSession, drawnUntil, HALL } from './capturesSession.fixture.ts'
import { createSceneCubeCaptureStore } from '../../../../sdk-core/src/scene/cubeCapture/store.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { heldCubeCaptures } from '../../frame/render/cubeCaptureState.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createCubeCaptures } from './capture.ts'
import { cubeCapturesSubmitted } from './encodeCubeCapture.ts'
import { recaptureReflections } from './engine.ts'
import { loadCubeCapturesCode } from './kit.fixture.ts'
import { createCubeCapturesGate } from './world/engine.ts'

/** The scene holding one capture opened with `settings` under a world's gate on its captures, its
 *  modules over the captures' life (`createSlotLife`) told as a world tells its open session —
 *  `session`, once opened: on, its views drawn again; off, what it holds given back —, the family
 *  served by the test behind its gate. */
function capturesWorld(t: TestContext, settings: Record<string, unknown> = {}) {
  const served = servedFamily('cubeCaptures', loadCubeCapturesCode)
  const gate = createCubeCapturesGate()
  const released: boolean[] = []
  let session: ReturnType<typeof capturesSession> | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('cubeCaptures'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { cubeCaptures: life },
  })
  t.after(async () => {
    modules.dispose()
    await session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = capturesSession(settings, true, { cubeCapturesGate: gate }))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

type CapturesWorld = ReturnType<typeof capturesWorld>

/** `session` of `world` prepared, its family served, and three images drawn: its family never
 *  asked, no capture made nor held. */
async function drawnAskingNone(world: CapturesWorld, session: ReturnType<CapturesWorld['open']>) {
  world.served.open()
  await session.backend.prepare()
  await session.draw(3)
  assert.equal(world.served.asked(), 0, 'its family never asked')
  assert.deepEqual([session.made(), session.alive()], [0, 0])
}

test('the cube captures module is on by default, with no part', () => {
  const { name, enabledByDefault, requires, parts } = CUBE_CAPTURES_MODULE
  assert.deepEqual([name, enabledByDefault, requires, parts], ['cubeCaptures', true, [], []])
})

test("the captures' word turns its world's gate and tells the world; a session opened while off is told too", (t) => {
  const gate = createCubeCapturesGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { cubeCaptures: life },
  })
  t.after(() => modules.dispose())
  const { enabled, by } = modules.page.state('cubeCaptures')
  assert.deepEqual([enabled, by, gate.drawn, told], [true, 'default', true, []])
  modules.opened()
  modules.page.set('cubeCaptures', false)
  modules.opened()
  assert.deepEqual([gate.drawn, told], [false, [false, false]])
  modules.page.set('cubeCaptures', true)
  assert.deepEqual([gate.drawn, told], [true, [false, false, true]])
})

test('on: the capture made; off: all it holds given back, none made; on again: made', async (t) => {
  const world = capturesWorld(t)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await drawnUntil(session, () => session.made() > 0)
  assert.equal(session.made(), 1, 'the capture made and read')
  assert.ok(session.alive() > 0, 'its cubes held')
  world.modules.page.set('cubeCaptures', false)
  assert.deepEqual(world.released, [true], 'given back once, through the open session')
  // Retired, and destroyed at once by the runner outside any frame (`releasePassSlot`).
  assert.deepEqual([session.made(), session.alive()], [0, 0], 'all given back, none read')
  await session.draw(3)
  assert.deepEqual([session.made(), session.alive()], [0, 0], 'off: none made')
  world.modules.page.set('cubeCaptures', true)
  await drawnUntil(session, () => session.made() > 0)
  assert.equal(session.made(), 1, 'back on: made again')
})

test('a session opened after the stop, its setting on, is told so, asks no code and makes no capture', async (t) => {
  const world = capturesWorld(t)
  world.modules.page.set('cubeCaptures', false)
  const session = world.open()
  assert.deepEqual(world.released, [false], 'told as it opened, holding nothing yet')
  await drawnAskingNone(world, session)
})

test("the module on, the captures' setting off — as a saved scene, the page or the explorer wrote it: no capture asked nor made, as before the module", async (t) => {
  // The session's setting is what the world's registry resolved from every layer.
  const world = capturesWorld(t, { cubeCaptures: false })
  const session = world.open()
  assert.equal(world.gate.drawn, true, 'the module runs')
  await drawnAskingNone(world, session)
})

test('the code arrived, the module off: its look at an image makes none', async (t) => {
  const world = capturesWorld(t)
  // The code is here before the session opens: what keeps the captures from being made is the
  // look's own reading of the module's word, not the code's absence.
  await loadCubeCapturesCode()
  world.modules.page.set('cubeCaptures', false)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await session.draw(3)
  assert.deepEqual([session.made(), session.alive()], [0, 0])
})

test('opened with the module off, turned on after its first image: no frame held, the capture made once its programs landed', async (t) => {
  const world = capturesWorld(t)
  world.modules.page.set('cubeCaptures', false)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await session.draw(2)
  world.modules.page.set('cubeCaptures', true)
  const held: (string | undefined)[] = []
  for (let image = 0; image < 50 && session.made() === 0; image++) {
    await session.draw(1)
    for (const label of session.waitedFor()) held.push(label)
    await new Promise((land) => setTimeout(land, 1))
  }
  assert.deepEqual(held, [], 'no frame waited for any compile')
  assert.equal(session.made(), 1, 'made once they landed')
})

test("off, a page's ask to capture again draws nothing; on, the main view once", async () => {
  const { rt } = await drawnQuad()
  const broken: number[] = []
  const { gate } = rt.run
  const breakView = gate.breakView.bind(gate)
  Object.assign(gate, {
    breakView: (cause: number, hold?: Parameters<typeof gate.breakView>[1]) => (
      broken.push(cause),
      breakView(cause, hold)
    ),
  })
  const word = createCubeCapturesGate()
  Object.assign(rt.context, { cubeCapturesGate: word })
  word.drawn = false
  recaptureReflections(rt)
  assert.deepEqual(broken, [], 'off: no image asked')
  word.drawn = true
  recaptureReflections(rt)
  assert.deepEqual(broken, [CAUSE.reflectionRecapture], 'on: the main view drawn once')
})

test('their setting turned off, the look at an image gives the captures back through the retire list, never destroyed under an image', () => {
  installGpuGlobals()
  const { device, destroyed } = fakeDevice()
  const store = createSceneCubeCaptureStore()
  store.add(HALL)
  const rt = {
    context: { sceneCubeCapture: store, cubeCaptures: false },
    gpu: { device },
  } as unknown as WebgpuPagesRuntime
  const quiet = () => {}
  const hearers = { failed: quiet, landed: quiet, captured: quiet, due: quiet }
  heldCubeCaptures.set(rt, createCubeCaptures(device, hearers))
  const theirs = () =>
    destroyed.filter(({ label }) => label?.startsWith('Trillion3D cube capture')).length
  assert.equal(cubeCapturesSubmitted(rt), false, 'none due')
  assert.equal(heldCubeCaptures.has(rt), false, 'let go')
  assert.equal(theirs(), 0, 'retired: an image still being encoded may name them')
  destroyRetired(device)
  assert.ok(theirs() > 0, 'destroyed once no image may name them')
})
