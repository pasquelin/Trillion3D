// A session that wakes for the bounce's code — opened while its module was off, then started —
// draws the module off's images until all its first bounced image reads stands: the probes rigged
// and the screen probes' kernels compiled (`wakeBounce`, `askScreenProbes`). Never an image that
// bounces without them: the lighting would read the sky light's stand-in while every other reader
// of the bounce's word took the bounce for on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { bouncedWorld, held, holdCompile, untilRigged } from './bouncedWorld.fixture.ts'

test("woken once the screen probes' kernels answered: drawn as off while they compile, the probes standing", async (t) => {
  const world = bouncedWorld(t)
  world.modules.page.set('bounce', false)
  const session = world.open()
  const land = holdCompile(session, 'placeUniform')
  world.served.open()
  await session.backend.prepare()
  await draw(session.backend, 2)
  world.modules.page.set('bounce', true)
  const { bouncedBare } = await untilRigged(session)
  assert.deepEqual(bouncedBare, [], 'drawn as off until the probes stood')
  await settleImages(session, 3)
  const waiting = held(session)
  assert.deepEqual(
    [waiting.rigged, waiting.wanted, waiting.screen],
    [true, false, false],
    'the probes stand, the screen kernels compile: still the off image',
  )
  land()
  await settleImages(session, 3)
  const woken = held(session)
  assert.deepEqual([woken.wanted, woken.screen], [true, true], 'then bounced, the probes cast')
})
