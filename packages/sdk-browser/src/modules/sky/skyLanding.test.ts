// A sky turned on after the session's first image is shown whole or not at all (`skyShown`): while
// its parts' programs compile, the images are those of no sky — no cloud, the sky light's stand-in,
// no cloud shadow, no held sky light —, its sources set and its capture and programs warming, no
// frame held; once every part is ready the code lands it, told once, and every part shows in the
// same image. Its stop takes it back, and a start again lands it again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { cloudShadowStateOf } from '../../frame/render/encodeCloudShadow.ts'
import { barrierAnswer } from '../../frame/render/barrierAnswer.ts'
import type { CubeBarrier } from './engine.ts'
import { skyCaptureOwed, skyLightReady, skyLightStateOf } from '../../frame/render/skyLightState.ts'
import { draw, settleImages, turn } from '../../frame/slots/passSlot.fixture.ts'
import { heard } from '../shadows/kit.fixture.ts'
import { skyShown } from './shown.ts'
import { skyBackdropPending } from './frame/skyBackdrop.ts'
import { skyLightTracedViewOf } from './skyLightTraced/skyLightTracedState.ts'
import {
  NO_LABEL,
  backdropDrawn,
  picture,
  programsHeld,
  shownParts,
  skySession,
  start,
  startedShown,
  traced,
  untilShown,
} from './session/kit.fixture.ts'

test('turned on after the first image: no part of the sky while its programs compile, then every part in one image, told once', async () => {
  const { served, gate, session } = skySession()
  const { hold, land } = programsHeld(session)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    hold()
    start(session, gate)
    session.backend.render(cameraAt(0.1, 5))
    for (let waited = 0; waited < 2000 && !served.demand.arrived; waited++) await turn()
    assert.equal(served.demand.arrived, true, 'the code fetched once the module started')
    // The word taken in at the entry of the image after the code arrived.
    session.backend.render(cameraAt(0.11, 5))
    await turn()
    const causes = heard(session)
    for (let image = 0; image < 3; image++) {
      const drawn = session.drawnImages()
      session.backend.render(cameraAt(0.12 + image * 0.02, 5))
      await turn()
      assert.equal(session.drawnImages(), drawn + 1, 'drawn, never held on the programs')
      assert.equal(skyShown(session.rt), false, 'not shown while its programs compile')
      assert.equal(session.rt.gpu.clouds, undefined, 'no cloud drawn, none of the view made')
      assert.deepEqual(shownParts(session), {
        clouds: false,
        light: false,
        held: false,
        shade: false,
      })
    }
    assert.notEqual(cloudShadowStateOf(session.rt).source, undefined, 'its sources set meanwhile')
    land()
    await untilShown(session)
    assert.equal(skyShown(session.rt), true, 'landed once every part is ready')
    const told = causes.filter((cause) => cause === CAUSE.skyModule).length
    assert.equal(told, 1, 'told once, however many images found it not ready')
    // The image the landing came in at its entry, read as it was drawn: every part in it.
    const parts = shownParts(session)
    assert.equal(parts.clouds && parts.light && parts.held, true, 'every part in the landing image')
    assert.equal(
      parts.shade,
      cloudShadowStateOf(session.rt).set !== undefined,
      'the shade it built',
    )
  } finally {
    land()
    await session.close()
    served.restore()
  }
})

test('stopped, the sky is not shown; started again, it lands again', async () => {
  const { served, gate, session } = skySession()
  try {
    await startedShown(session, gate)
    assert.equal(skyShown(session.rt), true, 'landed')
    // The view's ray-traced sky light, as an image that traces it makes it.
    skyLightTracedViewOf(session.rt, session.rt.gpu.device!, 8, 8, 1, 1, true)
    assert.ok(traced(session) > 0, 'the traced sky light held')
    gate.drawn = false
    session.backend.releasePassSlot('sky')
    session.backend.applySky(undefined)
    await settleImages(session, 2)
    assert.equal(skyShown(session.rt), false, 'the stop takes the landing back')
    assert.equal(traced(session), 0, "the traced sky light's view given back")
    start(session, gate)
    assert.equal(skyShown(session.rt), false, 'a start after the first image waits for its parts')
    await untilShown(session)
    assert.equal(skyShown(session.rt), true, 'landed again')
  } finally {
    await session.close()
    served.restore()
  }
})

test('a program of the sky refused keeps it hidden no longer: the sky lands without that part, the rest drawn', async () => {
  const { served, gate, session } = skySession()
  const { hold, land } = programsHeld(session, NO_LABEL, /cloud view tracing/)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    hold()
    start(session, gate)
    await untilShown(session)
    assert.equal(skyShown(session.rt), true, "landed though the clouds' tracing is refused")
    await draw(session.backend, 1)
    const parts = shownParts(session)
    assert.equal(parts.clouds, false, 'no cloud drawn without its tracing')
    assert.equal(parts.light && parts.held, true, 'the rest of the sky drawn')
  } finally {
    land()
    await session.close()
    served.restore()
  }
})

test("hidden, the sky's readers show nothing of a part already ready: the sky light's cube, the clouds' shade and the backdrop wait for the clouds", async () => {
  // The sun casting the clouds' shade: a map asked, which the maps build while the sky is hidden.
  const { served, gate, session } = skySession(true)
  // The clouds' tracing alone held: the capture makes its cube, the maps their shade and the
  // backdrop its picture meanwhile.
  const { hold, land } = programsHeld(session, /cloud view tracing/)
  const { rt } = session
  const ready = () =>
    !!skyLightReady(skyLightStateOf(rt)) && !!cloudShadowStateOf(rt).set && !skyBackdropPending(rt)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    hold()
    start(session, gate, { skyLight: true, clouds: true, backdrop: { map: picture() } })
    for (let image = 0; image < 200 && !ready(); image++) {
      session.backend.render(cameraAt(0.2 + image * 0.01, 5))
      await turn()
    }
    assert.equal(ready(), true, "the sky light's cube whole and the clouds' shade built")
    assert.equal(skyShown(rt), false, 'hidden while the clouds compile')
    assert.deepEqual(shownParts(session), {
      clouds: false,
      light: false,
      held: false,
      shade: false,
    })
    assert.equal(backdropDrawn(session), false, 'no backdrop drawn, its picture built')
    land()
    await untilShown(session)
    await draw(session.backend, 1)
    assert.deepEqual(shownParts(session), { clouds: true, light: true, held: true, shade: true })
    assert.equal(backdropDrawn(session), true, 'the backdrop drawn with the rest')
  } finally {
    land()
    await session.close()
    served.restore()
  }
})

test("a barrier over clouds that drift across a backdrop ends: the sky light's capture, owed again at every image, draws it the cubes of one debt at most", async () => {
  const { served, gate, session } = skySession()
  const { rt } = session
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    start(session, gate, { skyLight: true, clouds: true, backdrop: { map: picture() } })
    await untilShown(session)
    assert.equal(skyShown(rt), true, 'landed')
    // More images than two cubes take: what the capture was started without landed and its cubes
    // made whole, the debt left is the one the clouds' drift renews at each image (`captureLook.ts`).
    for (let image = 0; image < 40; image++) {
      session.backend.render(cameraAt(0.5 + image * 0.01, 5))
      await turn()
    }
    assert.equal(skyCaptureOwed(rt), true, 'the view at rest draws on for the drifting clouds')
    // A page's read: a flush's barrier (`barrierAnswer`, with the target it holds), the one that
    // asks the sky light's capture, an image drawn after each answer; bounded here, rather than
    // drawing for ever.
    const barrier: CubeBarrier = new Map()
    let images = 0
    for (
      let answer = barrierAnswer(rt, barrier);
      answer && images < 200;
      answer = barrierAnswer(rt, barrier)
    ) {
      await answer
      images++
      session.backend.render(cameraAt(0.9, 5))
      await turn()
    }
    assert.ok(images <= 2 * 17, `ended within the cubes of one debt: ${images} images`)
  } finally {
    await session.close()
    served.restore()
  }
})

test("a stage of the clouds' shadow maps refused keeps the sky hidden no longer: it lands without their shade", async () => {
  const { served, gate, session } = skySession()
  const { hold, land } = programsHeld(session, NO_LABEL, /cloud shadow trace/)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    hold()
    start(session, gate)
    await untilShown(session)
    assert.equal(skyShown(session.rt), true, "landed though the maps' trace is refused")
    await draw(session.backend, 1)
    const parts = shownParts(session)
    assert.equal(parts.shade, false, 'no shade without its trace')
    assert.equal(parts.clouds && parts.light && parts.held, true, 'the rest of the sky drawn')
  } finally {
    land()
    await session.close()
    served.restore()
  }
})

test("a sky not shown keeps none of the view's clouds a sky shown before drew: they are given back", async () => {
  const { served, gate, session } = skySession()
  try {
    await startedShown(session, gate)
    await draw(session.backend, 1)
    assert.equal(session.rt.gpu.clouds?.last.drawn, true, 'its clouds drawn')
    // The word taken away: the sky not shown, its clouds in the view no more.
    session.backend.applySky(undefined)
    session.backend.render(cameraAt(0.4, 5))
    await turn()
    assert.equal(skyShown(session.rt), false)
    assert.equal(session.rt.gpu.clouds, undefined, "the view's clouds given back")
  } finally {
    await session.close()
    served.restore()
  }
})
