// A session that wakes for the bounce's code while the irradiance field or the reservoirs gather its
// pixels draws the module off's images until what that gather reads stands — the field's own probes
// made, the reservoirs' kernels compiled (`askGatherAhead`) —, beside the probes' rig and the
// short-range occlusion's kernel: then one swap to the bounced image, never one bounced image left
// the sky light's while the gather is made.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { IMAGE_ENTRIES } from './reservoirGather/imageWgsl.ts'
import { bouncedWorld, held, holdCompile, untilRigged } from './bouncedWorld.fixture.ts'

test("the reservoirs gathering: drawn as off while their kernels compile, the probes standing, then bounced", async (t) => {
  const world = bouncedWorld(t, {
    finalGatherMethod: 'reservoirs',
    screenProbeSceneTraces: true,
    screenProbeHardwareRayTracing: true,
  })
  world.modules.page.set('bounce', false)
  const session = world.open()
  const land = holdCompile(session, IMAGE_ENTRIES.upsample)
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  world.modules.page.set('bounce', true)
  const { bouncedBare } = await untilRigged(session)
  assert.deepEqual(bouncedBare, [], 'drawn as off until the probes stood')
  await settleImages(session, 3)
  const waiting = held(session)
  assert.deepEqual(
    [waiting.rigged, waiting.wanted],
    [true, false],
    "the probes stand, the reservoirs' kernels compile: still the off image",
  )
  land()
  await settleImages(session, 3)
  assert.equal(held(session).wanted, true, 'then bounced')
})

test("the irradiance field gathering: woken once the field's own probes stand, never an image bounced before", async (t) => {
  const world = bouncedWorld(t, { finalGatherMethod: 'irradianceField' })
  world.modules.page.set('bounce', false)
  const session = world.open()
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  world.modules.page.set('bounce', true)
  // Read as each image is encoded, before its flush: a making the image itself started stands not yet.
  const bare: number[] = []
  for (let image = 0; image < 50 && !held(session).wanted; image++) {
    session.backend.render(cameraAt(0.1 + image * 0.02, 5))
    const { bounce } = session.rt
    if (bounce.wanted && !bounce.irradianceField?.probes) bare.push(image)
    await session.backend.flush()
    await turn()
  }
  assert.equal(held(session).wanted, true, 'woken')
  assert.ok(session.rt.bounce.irradianceField?.probes, "the field's probes made")
  assert.deepEqual(bare, [], "no image bounced before the field's probes stood")
})
