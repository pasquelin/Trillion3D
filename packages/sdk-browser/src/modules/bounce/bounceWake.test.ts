// A session that wakes for the bounce's code — opened while its module was off, then started —
// draws the module off's images until all its first bounced image reads stands: the probes rigged
// and the view probes' kernels compiled (`wakeBounce`, `askViewProbes`). Never an image that
// bounces without them: the lighting would read the sky light's stand-in while every other reader
// of the bounce's word took the bounce for on. So does a session whose preparation ended without
// the code (`followBounceCode`): the host's bounce asked later is drawn as off until it arrived. A
// session opened with its module on no longer waits for the code at its preparation (#1677): its
// first images are the module off's, none held, until the code arrived and the probes stood.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { setWebgpuBounce } from '../../frame/prepare/bounce.ts'
import {
  bouncedWorld,
  held,
  type Session,
  startWaking,
  untilRigged,
} from './bouncedWorld.fixture.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

test("woken once the view probes' kernels answered: drawn as off while they compile, the probes standing", async (t) => {
  const world = bouncedWorld(t)
  const { session, land } = await startWaking(world, 'placeUniform')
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

test("opened running, its code on its way: the preparation ends without it, the images the module off's, none held, then bounced", async (t) => {
  const world = bouncedWorld(t)
  const session = world.open()
  let ended = false
  void session.backend.prepare().then(() => (ended = true))
  await stepUntil(() => ended, 50, turn)
  assert.equal(ended, true, 'the preparation ends without the code')
  const waited: (string | undefined)[] = []
  for (let image = 0; image < 2; image++) {
    session.backend.render(cameraAt(0.1 + image * 0.02, 5))
    appendAll(waited, session.waitedFor())
    assert.equal(held(session).wanted, false, 'drawn as off while the code is on its way')
  }
  world.served.open()
  const rig = await untilRigged(session)
  assert.deepEqual(rig.bouncedBare, [], 'drawn as off until the probes stood')
  // The module off's image draws the ambient occlusion where no bounce lights it: its passes are
  // that image's own, compiled as with the module off; none of the bounce's is waited for.
  assert.deepEqual(
    [...waited, ...rig.waited].filter(
      (label) => !label?.startsWith('Trillion3D ambient occlusion'),
    ),
    [],
    'no frame waited for the bounce',
  )
  await settleImages(session, 3)
  assert.equal(held(session).wanted, true, 'then bounced')
  await stepUntil(
    () => !!session.rt.gpu.deferred?.litProgram?.bounce,
    50,
    () => settleImages(session, 1),
  )
  assert.equal(session.rt.gpu.deferred?.litProgram?.bounce, true, 'lit by the bounce program')
})

/** Two images of `session` rendered at `x` and a step beside it, not flushed — a page's read waits
 *  for a code a view wants —, asserting after each that the bounce reads off: the images composed. */
function unflushedPair(session: Session, x: number) {
  const before = session.drawnImages()
  for (let image = 0; image < 2; image++) {
    session.backend.render(cameraAt(x + image * 0.02, 5))
    assert.equal(held(session).wanted, false, 'the bounce reads off')
  }
  return session.drawnImages() - before
}

test('asked by the host after a preparation that fetched no code: drawn as off, never held, until the code arrived and rigged', async (t) => {
  const world = bouncedWorld(t, { bounce: false })
  const session = world.open()
  await session.backend.prepare()
  await draw(session.backend, 1)
  // The control: a pair of images of the bounce not asked composes what any pair does unflushed.
  const control = unflushedPair(session, 0.1)
  await session.backend.flush()
  assert.equal(world.served.asked(), 0, 'no code fetched for a bounce switched off')
  setWebgpuBounce(session.rt, true)
  // The same pair, the bounce asked and its code behind the closed gate: not one image held for it.
  assert.equal(
    unflushedPair(session, 0.2),
    control,
    'drawn as the control, never held for the code',
  )
  assert.ok(world.served.asked() > 0, 'the code fetched once the host asked the bounce')
  world.served.open()
  await session.backend.flush()
  const { bouncedBare } = await untilRigged(session)
  assert.deepEqual(bouncedBare, [], 'drawn as off until the probes stood')
  await settleImages(session, 3)
  assert.equal(held(session).wanted, true, 'then bounced')
})

test('waking, the probes still rigged keep the image the off one, the kernels landed', async (t) => {
  const world = bouncedWorld(t)
  const { session, land } = await startWaking(world, 'clearWork')
  await settleImages(session, 4)
  const { bounce } = session.rt
  assert.ok(bounce.pending && !bounce.probes, `the rig under way: ${bounce.reason}`)
  assert.equal(held(session).wanted, false, 'drawn as off while the probes are rigged')
  land()
  const { bouncedBare } = await untilRigged(session)
  assert.deepEqual(bouncedBare, [], 'drawn as off until the probes stood')
  await settleImages(session, 3)
  assert.equal(held(session).wanted, true, 'then bounced')
})
