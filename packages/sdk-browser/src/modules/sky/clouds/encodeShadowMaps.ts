import type { CloudPart } from '../../../../../sdk-core/src/modules/sky/clouds.ts'
import { cloudShadowWanted } from '../../../../../sdk-core/src/modules/sky/cloudShadow.ts'
import { cloudSkyOcclusionWanted } from '../../../../../sdk-core/src/modules/sky/cloudSkyOcclusion.ts'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import { cloudShadowOfLight } from '../../../../../sdk-core/src/scene/light/lightCloudShadow.ts'
import {
  createCloudShadowRun,
  type CloudShadowLightInput,
  type CloudShadowRunInput,
} from './shadowRun.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import { noiseFrame } from '../../../frame/render/noiseFrame.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { writeAirlessFrame } from '../frame/airlessFrame.ts'
import { atmosphereDeclared } from '../../../frame/render/airState.ts'
import { frameRecord, type Written } from '../../../frame/frameRecord.ts'
import {
  cloudShadowStateOf,
  type CloudShadowSource,
} from '../../../frame/render/encodeCloudShadow.ts'

/**
 * THE CLOUDS' SHADOW MAPS IN THE FRAME: the source the sky module gives (`setCloudShadowSource`)
 * and the maps built on the image's encoder before the air, the fog and the surfaces read them
 * (`encodeCloudShadow`, the set they read `cloudShadowOf`, `frame/render/encodeCloudShadow.ts`).
 * The maps are built for the main view, which keeps their history (`keepsState`). Each of the air's
 * two lights has its own, from the cloud shadow settings of the light the store holds for its index
 * (`cloudShadowLightsOf`). The clouds' sky occlusion map is built with them where the sky light asks
 * for it (`CloudShadowSource.skyLight`); no map is made, and no pass run, while neither light nor
 * the sky light asks for one.
 */

type Pair = [CloudShadowLightInput | undefined, CloudShadowLightInput | undefined]

/** The inputs made of a record, once for each: the store replaces a record at every change. */
const inputs = new WeakMap<SceneLight, CloudShadowLightInput>()
/** The two lights' inputs the last image read, a session's lights' own: put back empty at its
 *  close (`frameRecord`). */
const pair = frameRecord<Pair>([undefined, undefined])

/** The air's two lights as the clouds know them: the settings of the light the store holds for
 *  each index and the unit direction toward it; none for an index without a light. One array,
 *  rewritten at each call. */
function cloudShadowLightsOf(store: WebgpuPagesRuntime['lights']['store']): Pair {
  for (let index = 0; index < pair.length; index++) {
    const light = store.atmosphereLight(index)
    let input = light && inputs.get(light)
    if (light?.direction && !input) {
      const [x, y, z] = light.direction
      input = { light: cloudShadowOfLight(light), toward: [-x, -y, -z] }
      inputs.set(light, input)
    }
    pair[index] = input
  }
  return pair
}

/** The clouds of `rt` give these shadow maps, or none (`undefined`). */
export function setCloudShadowSource(
  rt: WebgpuPagesRuntime,
  source: CloudShadowSource | undefined,
) {
  const state = cloudShadowStateOf(rt)
  state.source = source
  if (!source) {
    state.run?.dispose()
    state.run = state.set = undefined
  }
}

/** What the maps are traced over (`overWhat`): the planet's radius, the ground's height and place
 *  (scene metres, its x and z), the air's frame. Written in place at each image. */
const over = frameRecord({
  radiusKm: 0,
  groundHeight: 0,
  groundX: 0,
  groundZ: 0,
  frame: undefined as unknown as GPUBuffer,
})

/** The camera from the planet's centre, kilometres, written at each image. */
const eyeFromPlanetKm = [0, 0, 0]

/** The air part of `runInput`, named so the image writes it in place. */
const runAir: Written<CloudShadowRunInput['air']> = {
  buffer: undefined as unknown as GPUBuffer,
  frame: undefined as unknown as GPUBuffer,
}
/** What an image tells the run (`CloudShadowRun.encode`), read during the call alone: written in
 *  place at each image, its air and its eye from the planet's centre with it, and let go after the
 *  call, as the air's frame is (`over`). */
const runInput: Written<CloudShadowRunInput> = frameRecord({
  part: undefined as unknown as CloudPart,
  lights: pair,
  eye: undefined as unknown as ArrayLike<number>,
  eyeFromPlanetKm,
  planetRadiusKm: 0,
  time: 0,
  frameIndex: 0,
  material: undefined as unknown as readonly GPUBindGroupEntry[],
  air: runAir,
  keepsState: false,
  skyLight: undefined,
})

/** What the maps are traced over, written in place (`over`): the atmosphere's planet and frame;
 *  with no atmosphere, the planet of the clouds part and the frame of the stand-in air
 *  (`writeAirlessFrame`). None while an atmosphere is on and its programs are not compiled yet. */
function overWhat(rt: WebgpuPagesRuntime, device: GPUDevice, cam: EngineCamera, part: CloudPart) {
  const { gpu, lights } = rt
  if (!atmosphereDeclared(rt)) {
    over.radiusKm = part.settings.planetRadiusKm
    over.groundHeight = over.groundX = over.groundZ = 0
    over.frame = writeAirlessFrame(rt, device, cam, part.settings.planetRadiusKm).frame
    return over
  }
  const air = lights.store.environment?.atmosphere
  if (!air || !gpu.atmosphere?.ready) return undefined
  over.radiusKm = air.planetRadius
  over.groundHeight = air.groundHeight
  over.groundX = air.groundPosition[0]
  over.groundZ = air.groundPosition[1]
  over.frame = gpu.atmosphere.frameBuffer
  return over
}

/** Whether `source` asks a map: the sky light its sky occlusion map, or one of the air's lights
 *  `asked` its shadow map. Allocation-free: read at every image. */
function mapsAsked({ part, skyLight }: CloudShadowSource, asked: Pair) {
  const { quality } = part
  return (
    cloudSkyOcclusionWanted(quality, skyLight) ||
    cloudShadowWanted(quality, asked[0]?.light) ||
    cloudShadowWanted(quality, asked[1]?.light)
  )
}

/** Whether the clouds' shadow maps of `rt` hold the sky's landing back no more
 *  (`followSkyLanding`): none asked, or their run made and its programs' compiles ended, compiled
 *  or refused (`CloudShadowRun.settled`). */
export function cloudShadowsSettled(rt: WebgpuPagesRuntime) {
  const { source, run } = cloudShadowStateOf(rt)
  if (run) return run.settled
  return !source || !mapsAsked(source, cloudShadowLightsOf(rt.lights.store))
}

/** The maps of this image, built on `encoder` ahead of the air, the fog and the surfaces that read
 *  them. None where the clouds give none or the atmosphere's programs are not compiled. */
export function encodeCloudShadow(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const state = cloudShadowStateOf(rt),
    { source } = state,
    { lights } = rt
  state.set = undefined
  if (!source || !lights.buffer) return
  const asked = cloudShadowLightsOf(lights.store)
  // No light and no sky light asks for a map: none is made, and what an earlier image made is released.
  if (!mapsAsked(source, asked)) {
    state.run?.dispose()
    state.run = undefined
    return
  }
  const traced = overWhat(rt, device, cam, source.part)
  if (!traced) return
  state.run ??= createCloudShadowRun(
    device,
    (error) => rt.diag.diagnosticFailure('cloud-shadow-program-failed', error),
    rt.run.gate,
  )
  if (!state.run.ready) return
  const { eye } = cam
  eyeFromPlanetKm[0] = (eye[0] - traced.groundX) / 1000
  eyeFromPlanetKm[1] = (eye[1] - traced.groundHeight) / 1000 + traced.radiusKm
  eyeFromPlanetKm[2] = (eye[2] - traced.groundZ) / 1000
  runInput.part = source.part
  runInput.lights = asked
  runInput.eye = eye
  runInput.planetRadiusKm = traced.radiusKm
  runInput.time = source.time()
  runInput.frameIndex = noiseFrame(rt)
  runInput.material = source.material
  runAir.buffer = lights.buffer
  runAir.frame = traced.frame
  runInput.keepsState = rt.views.active === rt.views.main
  runInput.skyLight = source.skyLight
  state.set = state.run.encode(encoder, runInput)
  runInput.part = runInput.material = runInput.eye = undefined as never
  runAir.buffer = runAir.frame = traced.frame = undefined as never
  runInput.skyLight = undefined
}
