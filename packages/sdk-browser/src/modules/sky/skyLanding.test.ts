// A sky turned on after the session's first image is shown whole or not at all (`skyShown`): while
// its parts' programs compile, the images are those of no sky — no cloud, the sky light's stand-in,
// no cloud shadow, no held sky light —, its sources set and its capture and programs warming, no
// frame held; once every part is ready the code lands it, told once, and every part shows in the
// same image. Its stop takes it back, and a start again lands it again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { engineCamera } from '../../camera/camera.fixture.ts'
import { cloudShadowOf, cloudShadowStateOf } from '../../frame/render/encodeCloudShadow.ts'
import { word } from '../../frame/render/skyFollow.fixture.ts'
import { heldSkyLight } from '../../frame/render/skyLightHeld.ts'
import {
  skyLightReadOf,
  skyLightReady,
  skyLightStateOf,
} from '../../frame/render/skyLightState.ts'
import {
  draw,
  litSession,
  servedFamily,
  settleImages,
  turn,
} from '../../frame/slots/passSlot.fixture.ts'
import { heard } from '../shadows/shadowedWorld.fixture.ts'
import { skyLightStandIn } from './skyLight/standIn.ts'
import { skyShown } from './shown.ts'
import { backdropDrawOf, skyBackdropPending } from './frame/skyBackdrop.ts'
import { texture } from '../../materials/live/index.ts'
import { skyLightTracedViewOf } from './skyLightTraced/skyLightTracedState.ts'
import { liveOf } from '../../frame/slots/censusFacts.fixture.ts'
import { createSkyGate } from './world/engine.ts'

type Session = ReturnType<typeof litSession>

/** The asynchronous compiles of `session`'s device, compute and render: those whose label matches
 *  `held` (every one by default) held from `hold` until `land`, those whose label matches `refused`
 *  refused for good. Given before its preparation makes its handle of the device, over its own
 *  compile. */
function programsHeld({ gpu }: Session, held = /./, refused = /$^/) {
  const { device } = gpu
  let holding = false
  let land = () => {}
  const landed = new Promise<void>((resolve) => (land = resolve))
  const wait = async (label = '') => {
    if (holding && refused.test(label)) throw new Error(`refused: ${label}`)
    if (holding && held.test(label)) await landed
  }
  device.createComputePipelineAsync = async (descriptor) => {
    await wait(descriptor.label)
    return device.createComputePipeline(descriptor)
  }
  device.createRenderPipelineAsync = async (descriptor) => {
    await wait(descriptor.label)
    return device.createRenderPipeline(descriptor)
  }
  return { hold: () => void (holding = true), land }
}

/** What `session` shows of the sky this image, by its readers. */
function shownParts({ rt }: Session) {
  return {
    clouds: rt.gpu.clouds?.last.drawn === true,
    light: skyLightReadOf(rt) !== skyLightStandIn(rt.gpu.device!),
    held: heldSkyLight(rt) !== undefined,
    shade: cloudShadowOf(rt) !== undefined,
  }
}

/** The module started on `session`: its world's gate turned, the session told, the word given. */
function start(
  session: Session,
  gate: ReturnType<typeof createSkyGate>,
  parts: Parameters<typeof word>[0] = { skyLight: true, clouds: true },
) {
  gate.drawn = true
  session.backend.passSlotStarted()
  session.backend.applySky(word(parts))
}

/** A backdrop's picture made at once on the device once its program landed: four by two texels. */
const picture = () => texture.data(new Float32Array(4 * 2 * 4), 4, 2, 'rgba32f')

/** What the sky pass would draw of the backdrop this image (`backdropDrawOf`), none where nothing. */
const backdropDrawn = ({ rt }: Session) =>
  backdropDrawOf(rt, engineCamera(cameraAt(0.3, 5)), new Float64Array(16)) !== undefined

/** The resources of the view's ray-traced sky light alive on `session`'s device, by their labels. */
const traced = (session: Session) =>
  liveOf(session.gpu).filter((line) => /sky light (light|openness|directions|denoised)/.test(line))
    .length

/** Images of `session` drawn until its sky is shown, at most `most`. */
async function untilShown(session: Session, most = 200) {
  for (let image = 0; image < most && !skyShown(session.rt); image++) {
    session.backend.render(cameraAt(0.2 + image * 0.01, 5))
    await turn()
  }
}

test('turned on after the first image: no part of the sky while its programs compile, then every part in one image, told once', async () => {
  const served = servedFamily('sky', () => import('./skyCode.ts'))
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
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
      assert.deepEqual(shownParts(session), { clouds: false, light: false, held: false, shade: false })
    }
    assert.notEqual(cloudShadowStateOf(session.rt).source, undefined, 'its sources set meanwhile')
    land()
    await untilShown(session)
    assert.equal(skyShown(session.rt), true, 'landed once every part is ready')
    const told = causes.filter((cause) => cause === CAUSE.skyModule).length
    assert.equal(told, 1, 'told once, however many images found it not ready')
    await draw(session.backend, 1)
    const parts = shownParts(session)
    assert.equal(parts.clouds && parts.light && parts.held, true, 'every part in the same image')
    assert.equal(parts.shade, cloudShadowStateOf(session.rt).set !== undefined, 'the shade it built')
  } finally {
    land()
    await session.close()
    served.restore()
  }
})

test('stopped, the sky is not shown; started again, it lands again', async () => {
  const served = servedFamily('sky', () => import('./skyCode.ts'))
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    start(session, gate)
    await untilShown(session)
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
  const served = servedFamily('sky', () => import('./skyCode.ts'))
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
  const { hold, land } = programsHeld(session, /$^/, /cloud view tracing/)
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    hold()
    start(session, gate)
    await untilShown(session)
    assert.equal(skyShown(session.rt), true, 'landed though the clouds\' tracing is refused')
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
  const served = servedFamily('sky', () => import('./skyCode.ts'))
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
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
    assert.deepEqual(shownParts(session), { clouds: false, light: false, held: false, shade: false })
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

test("a stage of the clouds' shadow maps refused keeps the sky hidden no longer: it lands without their shade", async () => {
  const served = servedFamily('sky', () => import('./skyCode.ts'))
  served.open()
  const gate = createSkyGate()
  const session = litSession({ skyGate: gate })
  const { hold, land } = programsHeld(session, /$^/, /cloud shadow trace/)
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
