// The sky session's kit: the steps the sky's landing tests (`../skyLanding*.test.ts`) and the tests
// outside that draw a sky share — a session's compiles held or refused by label, what its readers
// show of the sky, the module started on it, images drawn until its sky is shown, a backdrop's
// picture and what the sky pass would draw of it, the view's traced sky light alive. A door of its
// own beside the sky's kit (`../kit.fixture.ts`), so the kit's readers load no session: the pass
// slot's fixture, the fake device and the live materials stay this kit's readers' alone.
import { createSceneLightStore } from '../../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { cameraAt } from '../../../frame/backend/twoPlaces.fixture.ts'
import { engineCamera } from '../../../camera/camera.fixture.ts'
import { cloudShadowOf } from '../../../frame/render/encodeCloudShadow.ts'
import { word } from '../../../frame/render/skyFollow.fixture.ts'
import { heldSkyLight } from '../../../frame/render/skyLightHeld.ts'
import { skyLightReadOf } from '../../../frame/render/skyLightState.ts'
import { draw, litSession, servedFamily, turn } from '../../../frame/slots/passSlot.fixture.ts'
import { liveOf } from '../../../frame/slots/censusFacts.fixture.ts'
import { texture } from '../../../materials/live/index.ts'
import { skyLightStandIn } from '../skyLight/standIn.ts'
import { skyShown } from '../shown.ts'
import { backdropDrawOf } from '../frame/skyBackdrop.ts'
import { createSkyGate } from '../world/engine.ts'
import { untag } from '../../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'

export type Session = ReturnType<typeof litSession>

/** A pattern no label matches, the empty one included. */
export const NO_LABEL = /(?!)/

/** The asynchronous compiles of `session`'s device, compute and render: those whose label matches
 *  `held` (every labelled one by default) held from `hold` until `land`, those whose label matches
 *  `refused` (none by default) refused for good. A label is read as the engine wrote it, without the
 *  tag the session's handle joins to it (`untag`): a compile with no label, which the handle names
 *  by its tag alone, is matched as the empty label. Given before its preparation makes its handle
 *  of the device, over its own compile. */
export function programsHeld({ gpu }: Session, held = /./, refused = NO_LABEL) {
  const { device } = gpu
  let holding = false
  let land = () => {}
  const landed = new Promise<void>((resolve) => (land = resolve))
  const wait = async (tagged: string | undefined) => {
    const label = untag(tagged) ?? ''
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
export function shownParts({ rt }: Session) {
  return {
    clouds: rt.gpu.clouds?.last.drawn === true,
    light: skyLightReadOf(rt) !== skyLightStandIn(rt.gpu.device!),
    held: heldSkyLight(rt) !== undefined,
    shade: cloudShadowOf(rt) !== undefined,
  }
}

/** The module started on `session`: its world's gate turned, the session told, the word given. */
export function start(
  session: Session,
  gate: ReturnType<typeof createSkyGate>,
  parts: Parameters<typeof word>[0] = { skyLight: true, clouds: true },
) {
  gate.drawn = true
  session.backend.passSlotStarted()
  session.backend.applySky(word(parts))
}

/** A backdrop's picture made at once on the device once its program landed: four by two texels. */
export const picture = () => texture.data(new Float32Array(4 * 2 * 4), 4, 2, 'rgba32f')

/** What the sky pass would draw of the backdrop this image (`backdropDrawOf`), none where nothing. */
export const backdropDrawn = ({ rt }: Session) =>
  backdropDrawOf(rt, engineCamera(cameraAt(0.3, 5)), new Float64Array(16)) !== undefined

/** The resources of the view's ray-traced sky light alive on `session`'s device, by their labels. */
export const traced = (session: Session) =>
  liveOf(session.gpu).filter((line) => /sky light (light|openness|directions|denoised)/.test(line))
    .length

/** Images of `session` drawn until its sky is shown, at most `most`. */
export async function untilShown(session: Session, most = 200) {
  for (let image = 0; image < most && !skyShown(session.rt); image++) {
    session.backend.render(cameraAt(0.2 + image * 0.01, 5))
    await turn()
  }
}

/** The sky's family served by the test, behind its gate: the engine's own code. */
export const servedSky = () => servedFamily('sky', () => import('../skyCode.ts'))

/** The sky's family served and open, a world's gate on the sky, and the lit quad's session opened
 *  under it, not prepared — its sun casting the clouds' shade where `shaded`
 *  (`cloudShadowingSun`). */
export function skySession(shaded = false) {
  const served = servedSky()
  served.open()
  const gate = createSkyGate()
  const session = litSession({
    skyGate: gate,
    ...(shaded && { sceneLights: cloudShadowingSun() }),
  })
  return { served, gate, session }
}

/** The lit quad's lights, its sun casting the clouds' shade (`castCloudShadows`, off by default):
 *  the light that asks the clouds' shadow maps a map (`mapsAsked`), without which they build none. */
function cloudShadowingSun() {
  const store = createSceneLightStore()
  store.add({ ...SUN, castCloudShadows: true })
  return store
}

/** `session` prepared and two images drawn, then the sky started under `gate` (`start`) and drawn
 *  until it is shown (`untilShown`). */
export async function startedShown(session: Session, gate: ReturnType<typeof createSkyGate>) {
  await session.backend.prepare()
  await draw(session.backend, 2)
  start(session, gate)
  await untilShown(session)
}
