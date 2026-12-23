import { readViewProbeSetting } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { heldRayIntensity } from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { skyLightCubeWidth } from '../../../../../sdk-core/src/modules/sky/skyLight.ts'
import { cloudSeparatesAir } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import { cloudsInView } from '../clouds/cloudModes.ts'
import { airlessAirOf } from '../../../lighting/atmosphere/airless.ts'
import { airlessPlanet } from '../../../lighting/atmosphere/frame.ts'
import { airShapeKey } from '../../../lighting/atmosphere/shape.ts'
import type { FogRead } from '../../../lighting/fog/read.ts'
import { createSkyLightCapture, type SkyLightCapture, type SkyLightInputs } from './capture.ts'
import type { SceneCaptureHost } from './captureScene.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import {
  airRequests,
  airShapeOfRuntime,
  atmosphereDeclared,
} from '../../../frame/render/airState.ts'
import { previousMapsOf } from '../../../frame/render/encodeAtmosphere.ts'
import { sceneShownFog } from '../../../frame/render/fogSettings.ts'
import { skyMeshesOf } from '../frame/encodeSkyMeshes.ts'
import { capturePreExposure } from '../../../frame/render/skyLightFog.ts'
import {
  effectiveSkyLightColor,
  makesCapture,
  replaceCapture,
  settleCaptures,
  skyLightStateOf,
  type SkyLightSource,
  type SkyLightState,
} from '../../../frame/render/skyLightState.ts'
import { skyBackdropWanted } from '../frame/skyBackdrop.ts'
import type { SkyAirWanted } from '../frame/encodeCloudsSky.ts'
import { writeSkyLightParams } from '../../../frame/render/skyLightParams.ts'

/**
 * THE SKY LIGHT'S CAPTURE IN THE FRAME: the capture made over the air's tables that the sky
 * module's light (`SkyLightSource`, `frame/render/skyLightState.ts`) asks for, and its steps of a
 * frame — what the capture wants of the air (`skyLightAirWanted`, before the air is encoded),
 * the real-time capture encoded (`encodeSkyCapture`, before the surface imprints that read the light),
 * the captured scene found due once the frame is submitted (`skySceneDue`, which
 * `frame/render/encodeSkyLight.ts` starts between two frames). The light's read uniform is written
 * by the read side (`writeSkyLightParams`).
 */

/** What the capture wants of the air this image, written before the air is encoded: the place it
 *  captures from, asked of the air at once, and into `wanted` the haze apart when the clouds ask for
 *  it and the haze all around that place when the capture draws the clouds — asked of the air by the
 *  view's clouds once the sky is shown (`requestSkyAir`). Rewritten each image, so a source taken
 *  away asks nothing. */
export function skyLightAirWanted(rt: WebgpuPagesRuntime, wanted: SkyAirWanted) {
  const source = skyLightStateOf(rt).source
  const clouds = source?.clouds
  airRequests(rt).capturePosition = source?.position
  wanted.separate = !!clouds && cloudSeparatesAir(clouds.part.settings)
  wanted.capture360 =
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

/** The cap of the light a mirror's surfaces read (`cappedIrradiance.ts`), rewritten in place. */
const rayCap: [number, number, number] = [0, 0, 0]

/** The light's colour over the intensity a view probe's ray is held to, a mirrored view's pre-exposure being 1; none in a scene without a mirror. */
function rayCapOf(rt: WebgpuPagesRuntime, source: SkyLightSource) {
  if (!rt.context.scenePlanarReflection?.count) return undefined
  const colour = effectiveSkyLightColor(source, true, capturePreExposure(rt))
  const most = heldRayIntensity(readViewProbeSetting(rt, 'viewProbeMaxRayIntensity'))
  for (let c = 0; c < 3; c++) rayCap[c] = colour[c]! / most
  return rayCap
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
    rayCap: rayCapOf(rt, source),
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
 *  shape of the air, so that its programs follow them — and the project switch of the fog spheres (`fogSphereSupport`), also where the scene has no atmosphere. Its programs hold the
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
 *  air's tables of the image are built (`encodeAir`) and before the surface imprints and the bounce that read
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

/** Whether the captured scene is due once the main view's image was submitted (`skyLightSubmitted`):
 *  `due` given the capture, the engine that draws the scene and the inputs it is drawn with where it
 *  is, none of them where it is not. */
export function skySceneDue(
  rt: WebgpuPagesRuntime,
  due: {
    sky: SkyLightCapture | undefined
    host: SceneCaptureHost | undefined
    input: SkyLightInputs | undefined
  },
) {
  const state = skyLightStateOf(rt),
    input = inputsOf(rt, state),
    sky = state.capture,
    host = state.source?.scene,
    scene = !!input && !!host && !!sky?.sceneDue(input)
  due.sky = scene ? sky : undefined
  due.host = scene ? host : undefined
  due.input = scene ? input : undefined
  return scene
}
