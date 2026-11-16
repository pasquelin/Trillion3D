// The sky module's word (`skyRuns`, the world's gate) and its code, the `sky` family: off, the row
// wants no image and a session fetches, follows and holds nothing of the sky; turned on after the
// first image, the session draws the image of the module off, no frame held, until the code arrived,
// then the word it was given swaps in (`giveSky`, the code's ask); the stop gives back every
// resource of the sky the session held (`releaseSky`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { draw, litSession, servedFamily, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { liveOf } from '../../frame/slots/censusFacts.fixture.ts'
import { word } from '../../frame/render/skyFollow.fixture.ts'
import { SKY_SLOT, skyAhead } from './engine.ts'
import { skyGiven } from './given.ts'
import { createSkyGate } from './world/engine.ts'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { releaseSlotViews } from '../../frame/slots/run.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { skyLightTracedViewOf } from './skyLightTraced/skyLightTracedState.ts'
import { start, traced, untilShown } from './skyLanding.fixture.ts'

/** The lighting's own stand-ins, which its lit programs bind whatever the sky says, sky or not: the
 *  sky light's empty occlusion and its read (`lighting/deferred/setup.ts`) and the clouds' shade of
 *  a scene with none (`lighting/atmosphere/cloudShadowStandIn.ts`). None of them is the sky
 *  module's. */
const LIGHTING_STAND_INS = /empty sky light occlusion|no cloud shade block/

/** The resources of the sky alive on the session's device, by their census line: the sky light's,
 *  the clouds', the sky meshes' and the backdrop's, the lighting's own stand-ins left out. */
const skyLive = (gpu: Parameters<typeof liveOf>[0]) =>
  liveOf(gpu).filter(
    (line) => /cloud|sky light|sky meshes|backdrop/i.test(line) && !LIGHTING_STAND_INS.test(line),
  )

/** The sky's family served by the test, behind its gate: the engine's own code. */
const servedSky = () => servedFamily('sky', () => import('./skyCode.ts'))

/** A runtime as the row and the preparation's fetch read it: `context`, its view's mode. */
const runtimeOf = (context: object, diagnostic = 'beauty') =>
  ({ context, run: { diagnostic } }) as unknown as WebgpuPagesRuntime

test("the row wants a lit view's image where the module runs: off by default in a world, on where no world opened the session; a raw view's never", () => {
  const gate = createSkyGate()
  assert.equal(SKY_SLOT.wanted(runtimeOf({ skyGate: gate })), false, 'a world whose sky is off')
  gate.drawn = true
  assert.equal(SKY_SLOT.wanted(runtimeOf({ skyGate: gate })), true, 'a world whose sky runs')
  assert.equal(SKY_SLOT.wanted(runtimeOf({})), true, 'no world')
  // A raw view draws none of the sky: its code is not fetched for it.
  assert.equal(SKY_SLOT.wanted(runtimeOf({ skyGate: gate }, 'clusters')), false, 'a raw view')
  assert.equal(SKY_SLOT.wanted(runtimeOf({}, 'clusters')), false, 'a raw view, no world')
})

test('the preparation fetches the code as it starts for a lit view whose module runs, never for a raw one', () => {
  const served = servedSky()
  try {
    skyAhead(runtimeOf({ skyGate: createSkyGate() }))
    skyAhead(runtimeOf({}, 'clusters'))
    assert.equal(served.asked(), 0)
    skyAhead(runtimeOf({}))
    assert.equal(served.asked(), 1)
  } finally {
    served.restore()
  }
})

test('a world whose sky is off fetches none of its code and makes nothing of the sky', async () => {
  const served = servedSky()
  served.open()
  const session = litSession({ skyGate: createSkyGate() })
  try {
    await session.backend.prepare()
    // The world's word on an off module: no part.
    session.backend.applySky(undefined)
    await draw(session.backend, 3)
    assert.equal(served.asked(), 0, 'nothing fetched')
    assert.equal(skyGiven(session.rt)?.sky, undefined, 'no word kept')
    assert.deepEqual(
      skyLive(session.gpu).filter((line) => !/no sky light/.test(line)),
      [],
      'nothing of the sky made',
    )
  } finally {
    await session.close()
    served.restore()
  }
})

test('turned on after the first image: the image of the module off until the code arrived, then the sky; the stop gives it all back', async () => {
  const served = servedSky()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    const off = skyLive(session.gpu)
    // The module started: the world's gate turned, the session told, the word given.
    gate.drawn = true
    session.backend.passSlotStarted()
    session.backend.applySky(word({ skyLight: true, clouds: true }))
    for (let image = 0; image < 2; image++) {
      session.backend.render(cameraAt(0.1 + image * 0.02, 5))
      assert.deepEqual(skyLive(session.gpu), off, 'the image of the module off, no frame held')
    }
    assert.equal(served.asked(), 1, 'the code fetched once')
    served.open()
    await served.demand.settled()
    await settleImages(session, 6)
    const on = skyLive(session.gpu)
    assert.ok(on.length > off.length, 'the sky swapped in once its code arrived')
    // The module stopped: the world's gate turned, the session gives back all it holds of the sky.
    gate.drawn = false
    assert.equal(session.backend.releasePassSlot('sky'), true, 'it held the sky')
    session.backend.applySky(undefined)
    await settleImages(session, 2)
    assert.deepEqual(
      skyLive(session.gpu).filter((line) => !off.includes(line)),
      [],
      'every resource of the sky given back',
    )
  } finally {
    await session.close()
    served.restore()
  }
})

// A view parked (a mirror that stops drawing) or let go gives back its share of every module through
// the pass slots (`releaseSlotViews`): the sky's is its clouds and its ray-traced sky light.
test("a view's release gives back the sky's share of it: its clouds and its traced sky light", async () => {
  const served = servedSky()
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    start(session, gate)
    await untilShown(session)
    await draw(session.backend, 1)
    skyLightTracedViewOf(session.rt, session.rt.gpu.device!, 8, 8, 1, 1, true)
    assert.ok(session.rt.gpu.clouds && traced(session) > 0, 'the view holds both')
    releaseSlotViews(session.rt.gpu)
    // Retired, never destroyed under an image that may name them: they go at the next submit's
    // drain, which no image runs here (`destroyRetired`).
    destroyRetired(session.rt.gpu.device!)
    assert.equal(session.rt.gpu.clouds, undefined, "the view's clouds given back")
    assert.equal(traced(session), 0, "the view's traced sky light given back")
  } finally {
    await session.close()
    served.restore()
  }
})

// The close gives back the sky through its code's release alone (`releaseSlotsHeld`, `releaseSky`),
// as the module's stop does: nothing of it is left on the device.
test('the close of a session whose sky landed gives back every resource of the sky', async () => {
  const served = servedSky()
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
  let off: string[] = []
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    off = skyLive(session.gpu)
    start(session, gate)
    await untilShown(session)
    await draw(session.backend, 2)
    assert.ok(skyLive(session.gpu).length > off.length, 'the sky made')
  } finally {
    await session.close()
    served.restore()
  }
  assert.deepEqual(
    skyLive(session.gpu).filter((line) => !off.includes(line)),
    [],
    'every resource of the sky given back',
  )
})

test("the world's gate draws only for a sky with a part its code draws: a sky of air and sun alone fetches nothing", (t) => {
  const gate = createSkyGate()
  const told: boolean[] = []
  const life = createSlotLife(gate, (drawn) => void told.push(drawn))
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, sky: life })
  t.after(() => modules.dispose())
  modules.page.set('sky', { skyLight: false, clouds: false, backdrop: false })
  assert.deepEqual([gate.drawn, told], [false, []], 'air and sun alone: nothing to fetch')
  modules.page.set('sky', { skyLight: false, clouds: true, backdrop: false })
  assert.deepEqual([gate.drawn, told], [true, [true]], 'clouds: the code drawn')
  modules.page.set('sky', { skyLight: false, clouds: false, backdrop: false })
  assert.deepEqual([gate.drawn, told], [false, [true, false]], 'its last part gone: given back')
  modules.page.set('sky', false)
  assert.deepEqual([gate.drawn, told], [false, [true, false]], 'off: nothing more to give back')
})
