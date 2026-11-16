// A session that wakes for the bounce's code — opened while its module was off, then started —
// draws the module off's images until all its first bounced image reads stands: the probes rigged
// and the screen probes' kernels compiled (`wakeBounce`, `askScreenProbes`). Never an image that
// bounces without them: the lighting would read the sky light's stand-in while every other reader
// of the bounce's word took the bounce for on. So does a session whose preparation ended without
// the code (`followBounceCode`): the host's bounce asked later is drawn as off until it arrived.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, settleImages } from '../../frame/slots/passSlot.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { setWebgpuBounce } from '../../frame/prepare/bounce.ts'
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

test('asked by the host after a preparation that fetched no code: drawn as off, never held, until the code arrived and rigged', async (t) => {
  const world = bouncedWorld(t, { bounce: false })
  const session = world.open()
  await session.backend.prepare()
  assert.equal(world.served.asked(), 0, 'no code fetched for a bounce switched off')
  setWebgpuBounce(session.rt, true)
  // Rendered, not flushed: a page's read waits for the code a view wants, the gate still closed.
  // The first image after the host's word is drawn, not held for the code; the next ones read the
  // bounce off as it did.
  const drawn = session.drawnImages()
  for (let image = 0; image < 2; image++) {
    session.backend.render(cameraAt(0.1 + image * 0.02, 5))
    if (image === 0) assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held for the code')
    assert.equal(held(session).wanted, false, "the module off's image while the code is on its way")
  }
  assert.ok(world.served.asked() > 0, 'the code fetched once the host asked the bounce')
  world.served.open()
  await session.backend.flush()
  const { bouncedBare } = await untilRigged(session)
  assert.deepEqual(bouncedBare, [], 'drawn as off until the probes stood')
  await settleImages(session, 3)
  assert.equal(held(session).wanted, true, 'then bounced')
})
