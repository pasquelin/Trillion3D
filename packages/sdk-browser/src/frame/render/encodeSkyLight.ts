import { CAUSE } from '../../diagnostic/why/names.ts'
import { skyLightCubeWidth } from '../../../../sdk-core/src/modules/sky/skyLight.ts'
import { cloudSeparatesAir } from '../../../../sdk-core/src/modules/sky/clouds.ts'
import { cloudsInView } from '../../modules/sky/clouds/cloudModes.ts'
import { airlessAirOf } from '../../lighting/atmosphere/airless.ts'
import { airlessPlanet } from '../../lighting/atmosphere/frame.ts'
import { airShapeKey } from '../../lighting/atmosphere/shape.ts'
import type { FogRead } from '../../lighting/fog/read.ts'
import {
  createSkyLightCapture,
  type SkyLightCapture,
  type SkyLightInputs,
} from '../../modules/sky/skyLight/capture.ts'
import type { SceneCaptureHost } from '../../modules/sky/skyLight/captureScene.ts'
import { SKY_LIGHT_READ_WORDS, writeSkyLightRead } from '../../modules/sky/skyLight/read.ts'
import { skyLightDiffuseTraced } from '../../lighting/skyLightTraced/skyLightTracedFrame.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { captureSlotFree, drawnBy } from '../io/captureSlot.ts'
import { skyOcclusionUse } from '../../lighting/distanceField/ao/state.ts'
import { airRequests, airShapeOfRuntime, atmosphereDeclared } from './airState.ts'
import { previousMapsOf } from './encodeAtmosphere.ts'
import { sceneShownFog } from './fogSettings.ts'
import { reflectionCapturesSubmitted, startReflectionCapture } from '../../modules/reflectionCaptures/encodeReflectionCapture.ts'
import { skyMeshesOf } from './encodeSkyMeshes.ts'
import { capturePreExposure } from './skyLightFog.ts'
import {
  makesCapture,
  replaceCapture,
  settleCaptures,
  skyLightColorScale,
  skyLightReady,
  skyLightStateOf,
  type SkyLightState,
} from './skyLightState.ts'
import { skyBackdropWanted } from './skyBackdrop.ts'

/**
 * THE SKY LIGHT IN THE FRAME: the capture made over the air's tables that the sky module's light
 * (`SkyLightSource`, `./skyLightState.ts`) asks for, and the three steps of a frame — the air asked for what the
 * capture needs (`requestSkyAir`, before the air is encoded), the real-time capture encoded
 * (`encodeSkyCapture`, before the surface cards that read the light), the static capture drawn between two
 * frames once the frame is submitted (`skyLightSubmitted`) — and the light's read uniform written
 * for the view drawn now (`writeSkyLightParams`, after the capture's step and the occlusion's, which the view's `skyLighting` override switches).
 */

/** What the capture asks of the air this image, written before the air is encoded: the place it
 *  captures from, the haze apart when the clouds ask for it and the haze all around that place when
 *  the capture draws the clouds. Rewritten each image, so a source taken away asks nothing. */
export function requestSkyAir(rt: WebgpuPagesRuntime) {
  const source = skyLightStateOf(rt).source
  const requests = airRequests(rt)
  const clouds = source?.clouds
  requests.capturePosition = source?.position
  requests.separate = !!clouds && cloudSeparatesAir(clouds.part.settings)
  requests.capture360 =
    !!clouds &&
    cloudsInView(clouds.part.settings, true) &&
    clouds.part.quality.cloudAerialPerspective
}

/** The fog the capture reads: the cubemap of the scene's, the sampler and the volume of none. */
function captureFog(rt: WebgpuPagesRuntime, state: SkyLightState, stand: FogRead) {
  const cubemap = (rt.gpu.fogVolume?.read ?? stand).cubemap
  if (state.fog?.cubemap !== cubemap)
    state.fog = {
      cubemap,
      read: { cubemap, volume: stand.volume, sampler: stand.sampler, tiles: stand.tiles },
    }
  return state.fog.read
}

/** The radius of the planet a scene with neither an atmosphere nor clouds is given for the stand-in air of its sky meshes' capture: the clouds' default (km). */
const AIRLESS_PLANET_RADIUS_KM = 6360

/** The air the capture reads once the image has built it: the resolved atmosphere, the light
 *  buffer, the tables and the volumes, and the fog — or, where the scene has no atmosphere and the
 *  capture draws clouds or sky meshes, the stand-in air and the planet of the clouds (`airlessAirOf`), whose sky
 *  is not drawn (`atmosphere` false). None where the atmosphere's programs are not compiled yet, or
 *  there is neither an atmosphere, clouds nor sky meshes to draw. */
function airOf(rt: WebgpuPagesRuntime, state: SkyLightState) {
  const { gpu, lights } = rt
  if (!lights.buffer || !gpu.deferred || !gpu.device) return undefined
  const resolved = lights.store.environment?.atmosphere
  const fog = () => captureFog(rt, state, gpu.deferred!.placeholders.fog)
  if (resolved && atmosphereDeclared(rt)) {
    if (!gpu.atmosphere?.ready) return undefined
    const air = {
      resolved,
      buffer: lights.buffer,
      ...gpu.atmosphere.tables,
      volumes: gpu.atmosphere.volumes,
      maps: previousMapsOf(rt),
    }
    return { air, fog: fog(), atmosphere: true }
  }
  const clouds = state.source?.clouds
  // The sky meshes' faces are fogged by the capture from the light buffer alone: they need the stand-in air as well.
  if (!clouds && !skyMeshesOf(rt)) return undefined
  const bare = airlessAirOf(gpu.device)
  const air = {
    resolved: airlessPlanet(clouds?.part.settings.planetRadiusKm ?? AIRLESS_PLANET_RADIUS_KM),
    buffer: lights.buffer,
    transmittance: bare.transmittance,
    multiScatter: bare.multiScatter,
    sampler: bare.sampler,
    volumes: bare.volumes,
    maps: previousMapsOf(rt),
  }
  return { air, fog: fog(), atmosphere: false }
}

/** This image's inputs of the capture; none where there is no light. */
function inputsOf(rt: WebgpuPagesRuntime, state: SkyLightState): SkyLightInputs | undefined {
  const { source } = state,
    { gpu } = rt
  if (!source || !gpu.device) return undefined
  const around = airOf(rt, state)
  return {
    part: source.part,
    width: skyLightCubeWidth(source.part, gpu.device.limits.maxTextureDimension2D),
    preExposure: capturePreExposure(rt),
    frame: rt.run.frame,
    // What the faces read of the lights: the air, its suns — whichever field, their slices —, the
    // fog and its sun; never a lamp, nor the exposure or the finish laid on the image after.
    lit: rt.lights.store.skyInputsEpoch,
    position: source.position,
    air: around?.air,
    cubemap: source.cubemap,
    cubemapScale: source.cubemapScale,
    blend: source.blend,
    backdrop: source.backdrop,
    atmosphere: around?.atmosphere ?? false,
    fog: around?.fog,
    fogShown: !!sceneShownFog(rt)?.inSkyCapture,
    clouds: source.clouds,
    skyMeshes: skyMeshesOf(rt),
  }
}

/** The capture over the air of the current shape: made again when the quality settings made another
 *  shape of the air, so that its programs follow them — and the project switch of the local fog
 *  volumes (`localFogVolumeSupport`), also where the scene has no atmosphere. Its programs hold the
 *  frames only before the session's first image: made after it, they are started, no frame held
 *  (`askedPipelines`). The capture it replaces is read, its cube lighting the scene, until the new
 *  one has a cube (`replaceCapture`, `settleCaptures`). */
function captureOf(rt: WebgpuPagesRuntime, state: SkyLightState, device: GPUDevice) {
  const shape = airShapeOfRuntime(rt)
  const key = airShapeKey(shape)
  if (state.capture && state.shape !== key) replaceCapture(state)
  state.shape = key
  return (state.capture ??= createSkyLightCapture(
    device,
    (error) => rt.diag.diagnosticFailure('sky-light-capture-failed', error),
    shape,
    // THE ONE PLACE a cube moves the sky's epoch: the cube the light reads made whole with a light
    // the rays have not read, or let go — in the image that shows it, or between two images for a
    // captured scene —, told once by the capture (`landed`). The bounce begins its light again
    // (`restartOnLightChange`), and every view is drawn with it, a still one too.
    () => {
      rt.bounce.skyEpoch++
      rt.run.gate.resourcesChanged(CAUSE.skyCubeLanded)
    },
  ))
}

/** The real-time capture's step of this image (`SkyLightCapture.encode`), on `encoder`, after the
 *  air's tables of the image are built (`encodeAir`) and before the surface cards and the bounce that read
 *  the light, then the light's read uniform of the view drawn now: made and written here, so that the
 *  first image whose cube is ready is read as the sky, not the stand-in. The uniform is written again
 *  once the occlusion is known (`encodePreLight`). */
export function encodeSkyCapture(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  if (makesCapture(rt)) {
    const state = skyLightStateOf(rt)
    const input = inputsOf(rt, state)
    const capture = input && captureOf(rt, state, device)
    // The program the light reads a backdrop with compiles while its picture goes up, not once it is built.
    if (capture && skyBackdropWanted(rt)) capture.prepareBackdrop(input.part)
    // A cube it makes whole with a new light is told by the capture itself (`captureOf`'s hearer).
    if (input && capture?.ready) capture.encode(encoder, input)
    // A capture made again for another shape of the air: the last one let go once it has a cube.
    settleCaptures(state)
  }
  writeSkyLightParams(rt, device)
}

/** What the last look at a submitted image found due, started once that image's step is over
 *  (`startDue`): the reflection captures, and the captured scene with its capture, the engine that
 *  draws it and the inputs it is drawn with. Made once a runtime, its start with it. */
type Due = {
  reflections: boolean
  sky: SkyLightCapture | undefined
  host: SceneCaptureHost | undefined
  input: SkyLightInputs | undefined
  start: () => void
}

const dueOf = new WeakMap<WebgpuPagesRuntime, Due>()

function dueFor(rt: WebgpuPagesRuntime) {
  const held = dueOf.get(rt)
  if (held) return held
  const due: Due = {
    reflections: false,
    sky: undefined,
    host: undefined,
    input: undefined,
    start: () => startDue(rt, due),
  }
  dueOf.set(rt, due)
  return due
}

/** The main view's image was submitted: the reflection captures and a captured scene are looked at,
 *  and what is due is drawn aside between two images (`startDue`), never from a capture's own
 *  image. One sent while a capture draws is looked at again once the slot is let go
 *  (`captureSlotFree`): a capture sends the frame held for its slot as it takes it, before. */
export function skyLightSubmitted(rt: WebgpuPagesRuntime) {
  if (rt.views.active !== rt.views.main) return
  if (rt.capture.capturing) return void captureSlotFree(rt)
  const due = dueFor(rt)
  due.reflections = reflectionCapturesSubmitted(rt)
  const state = skyLightStateOf(rt),
    input = inputsOf(rt, state),
    sky = state.capture,
    host = state.source?.scene,
    scene = !!input && !!host && !!sky?.sceneDue(input)
  due.sky = scene ? sky : undefined
  due.host = scene ? host : undefined
  due.input = scene ? input : undefined
  // After the step that sent the image — the views drawn beside it, the page's own code after its
  // `render()`, a capture it asks there —: no image of that step finds the slot taken. A microtask,
  // as no place of the engine follows the page's own code: the frame's close (`cpuFrameEnd`) runs
  // inside `world.render()`, before the capture `capture.buffer` asks after it, and a flush's
  // images, an exact read's or a held frame's release reach no close at all.
  if (due.reflections || scene) queueMicrotask(due.start)
}

/** What the last look found due started, once — the first start of the step takes it, those
 *  queued by its other looks find nothing —, each in the step that finds the slot free; while
 *  another capture holds it, it waits for it, told as it lets go (`captureSlotFree`). */
function startDue(rt: WebgpuPagesRuntime, due: Due) {
  const { reflections, sky, host, input } = due
  due.reflections = false
  due.sky = due.host = due.input = undefined
  if (reflections) startReflectionCapture(rt)
  if (sky && host && input && captureSlotFree(rt))
    drawnBy(rt.capture, sky.captureScene(host, input))
}

/**
 * The light's read uniform written for the view drawn now (`writeSkyLightRead`), after the capture's
 * step of the image, and again once the occlusion is drawn: the surface cards and the bounce read its
 * light and cube words, the indirect pass the occlusion's (`mode`, `indirectPassWgsl.ts`). The words: the light's colour, black where the view's `skyLighting` override is off, the
 * cube of the ready capture, its last mip and the layer of it that is ready, and, for a real-time
 * capture, the inverse of the pre-exposure it is written with. Nothing while no cube is ready: the
 * programs read the stand-in.
 */
export function writeSkyLightParams(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const state = skyLightStateOf(rt)
  const ready = skyLightReady(state)
  if (!ready || !state.source) return
  const { skyLighting } = rt.views.active.overrides
  state.params ??= device.createBuffer({
    label: 'Trillion3D sky light read',
    size: SKY_LIGHT_READ_WORDS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const words = writeSkyLightRead(
    state.uniform,
    state.source.part,
    ready.mips,
    skyLighting,
    // The ready cube's light carried to the backdrop's intensity of now (`readCaptured`).
    skyLightColorScale(state.source) * ready.scale,
    skyOcclusionUse(rt),
    { layer: ready.layer, blend: ready.blend },
    capturePreExposure(rt),
    skyLightDiffuseTraced(rt),
  )
  device.queue.writeBuffer(state.params, 0, words.buffer, words.byteOffset, words.byteLength)
}
