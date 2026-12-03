import {
  lowerHemisphereOf,
  skyLightColor,
  skyLightSource,
  type SkyLightPart,
} from '../../../../sdk-core/src/modules/sky/engine.ts'
import type { FogRead } from '../../lighting/fog/read.ts'
import type {
  CubeBarrier,
  SceneCaptureHost,
  SkyLightCapture,
  SkyLightInputs,
} from '../../modules/sky/engine.ts'
import {
  SKY_LIGHT_READ_WORDS,
  type SkyLightReadSet,
  skyLightStandIn,
  skyShown,
} from '../../modules/sky/read/engine.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { holdSkyLight } from './skyLightHeld.ts'

/**
 * What the frame holds of the sky light, apart from its capture's encoding (`../../modules/sky/skyLight/encodeCapture.ts`):
 * the light the sky module gives (`setSkyLightSource`), whether the bounce waits for it
 * (`skyLightPending`), and what the programs read it with (`skyLightReadOf`). The passes that read
 * the light import this module alone, never the capture that draws the scene.
 */

/** What the sky module gives the frame of one sky light. */
export interface SkyLightSource {
  readonly part: SkyLightPart
  /** Where the light stands in the scene, metres. */
  readonly position: readonly [number, number, number]
  /** The cube of a light whose source is a specified cubemap, and its light scale
   *  (`SkyLightInputs.cubemap`, `cubemapScale`). */
  readonly cubemap?: GPUTexture
  readonly cubemapScale?: number
  /** The cube it blends to and the share of it (`SkyLightInputs.blend`). */
  readonly blend?: SkyLightInputs['blend']
  /** The backdrop the light reads, where the sky module shows one (`SkyLightInputs.backdrop`). */
  readonly backdrop?: SkyLightInputs['backdrop']
  /** The clouds the capture draws, where the scene has them (`SkyLightInputs.clouds`). */
  readonly clouds?: SkyLightInputs['clouds']
  /** What draws the scene aside for a captured scene: the engine (`SceneCaptureHost`). */
  readonly scene?: SceneCaptureHost
}

/** What the frame keeps of the sky light, per runtime. */
export interface SkyLightState {
  source?: SkyLightSource
  capture?: SkyLightCapture
  /** The capture of the air's last shape, kept while the one made for its new shape has no cube:
   *  its cube is read meanwhile (`skyLightReady`), and it is let go once the new one has one
   *  (`replaceCapture`, `settleCaptures`). */
  previous?: SkyLightCapture
  /** The shape of the air the capture's programs were written for. */
  shape?: string
  /** The fog the capture reads: the cubemap of the scene's, the sampler and the volume of none. */
  fog?: { cubemap: GPUTextureView; read: FogRead }
  readonly uniform: Float32Array
  /** What the programs read the light with (`skyLightReadOf`): the uniform buffer of the view and the
   *  set made over the capture's cube, kept the same while that is. */
  params?: GPUBuffer
  read?: SkyLightReadSet
}

export const skyLightStateOf = (rt: WebgpuPagesRuntime) =>
  (rt.skyLight ??= { uniform: new Float32Array(SKY_LIGHT_READ_WORDS) })

/** The scale the light's colour carries past its part, a
 *  specified cubemap's alone: the rescale its cube was written to fit the half float with, or, its
 *  cube the sky module's backdrop (none given, `captureCubemap.ts`), the backdrop's intensity — its cube held at 1, the intensity live; 1 for the rest,
 *  whose cubes hold their light as it is. */
export function skyLightColorScale(source: SkyLightSource) {
  if (skyLightSource(source.part) !== 'specifiedCubemap') return 1
  return source.cubemap ? (source.cubemapScale ?? 1) : (source.backdrop?.scale ?? 1)
}

/** The colour the light of `source` gives (`skyLightColor`) with the scale its colour carries
 *  (`skyLightColorScale`) — and, where given, what carries the ready cube's light to now (`carried`,
 *  the capture's `read().scale`) —: what the programs read, and
 *  what tells the rays (`setSkyLightSource`) and the probes (`followGlobalLighting`) the light moved. */
export const effectiveSkyLightColor = (
  source: SkyLightSource,
  skyLighting: boolean,
  capturePreExposure = 1,
  carried = 1,
) =>
  skyLightColor(source.part, skyLighting, skyLightColorScale(source) * carried, capturePreExposure)

/** What the rays read of `source`, as a word, none for no light: its colour, where its cube comes from and whether it has one, its
 *  lower hemisphere and its clouds, the share of the cube it blends to. A cube made again says so as it lands, once
 *  (`createSkyLightCapture`): another picture of the backdrop restarts the rays as its cube shows it, not as it is handed. */
const lightOf = (source: SkyLightSource | undefined) =>
  source
    ? [
        ...effectiveSkyLightColor(source, true),
        skyLightSource(source.part),
        !source.cubemap,
        ...lowerHemisphereOf(source.part.light),
        source.part.light.lowerHemisphereIsSolidColor,
        !source.clouds,
        source.blend?.fraction ?? 0,
      ].join()
    : ''

/** The sky light of `rt` is `source`, or none (`undefined`). */
export function setSkyLightSource(rt: WebgpuPagesRuntime, source: SkyLightSource | undefined) {
  const state = skyLightStateOf(rt)
  // Given again at each relight, as the exposure moves: the same light is no change.
  if (lightOf(state.source) !== lightOf(source)) rt.bounce.skyEpoch++
  state.source = source
  holdSkyLight(rt, source?.part)
  // No light: the captures and their textures are released, nothing of them is encoded again.
  if (!source && (state.capture || state.previous)) {
    state.capture?.dispose()
    state.previous?.dispose()
    state.capture = state.previous = state.shape = undefined
  }
}

/** The capture is made again for another shape of the air (`captureOf`): the one in place kept
 *  where it has a cube — the light reads it until the new one has one (`settleCaptures`) —, else
 *  let go; two writes in a row keep the last cube read, and let go of the capture between them. */
export function replaceCapture(state: SkyLightState) {
  const old = state.capture
  state.capture = undefined
  if (!old) return
  if (!old.read()) return old.dispose()
  state.previous?.dispose()
  state.previous = old
}

/** The capture kept for the air's last shape let go once the one in place has a cube. */
export function settleCaptures(state: SkyLightState) {
  if (!state.previous || !state.capture?.read()) return
  state.previous.dispose()
  state.previous = undefined
}

/** Whether this image makes the capture: the main view's, which is drawn first each frame. A view drawn
 *  beside it, or a capture of the image aside, only reads the light: the capture is the scene's, made
 *  once a frame, from the air and the clouds of the main view. */
export const makesCapture = (rt: WebgpuPagesRuntime) =>
  rt.views.active === rt.views.main && !rt.capture.capturing

/** Whether the view that makes the sky light's capture (`makesCapture`) draws on for it to show what it
 *  reads: the sky meshes or the backdrop's picture moved (`oweCubes`). No other view advances it, nor waits on it. */
export const skyCaptureOwed = (rt: WebgpuPagesRuntime) =>
  makesCapture(rt) && skyLightStateOf(rt).capture?.owed === true

/** Whether an image of the view that makes the sky light's capture (`makesCapture`) steps a cube
 *  the barrier `barrier` (`CubeBarrier`, the flush's own) draws for
 *  (`SkyLightCapture.awaited`): a barrier's term (`barrierAnswer`), where `skyCaptureOwed` is the
 *  view at rest's. None while the sky is not shown (`skyShown`): the image a barrier ends on reads
 *  no cube of it. */
export const skyCubeAwaited = (rt: WebgpuPagesRuntime, barrier: CubeBarrier) =>
  makesCapture(rt) && skyShown(rt) && skyLightStateOf(rt).capture?.awaited(barrier) === true

/**
 * Whether the bounce probes must wait for the sky: the scene has a sky light that captures in real time and no
 * cube of it is ready yet — the probes would hold a sky of none, and the surfaces they answer be dark until
 * they were made again. Meanwhile a surface reads the sky light's own diffuse light where the probes answer
 * nothing, once the harmonics land. Never while the sky is not shown (`skyShown`): the image is of no sky,
 * its probes and its paths go on without it, and the landing restarts them with it.
 */
export function skyLightPending(rt: WebgpuPagesRuntime) {
  const state = skyLightStateOf(rt),
    { source } = state
  if (!source || skyLightSource(source.part) !== 'realTime' || !skyShown(rt)) return false
  return !skyLightReady(state)
}

/** What the capture has ready to read: its cube and harmonics — the last shape's (`previous`)
 *  while the one made again has none —, none while the light has no source or no cube is drawn.
 *  The view's uniform is not part of it: only a program that reads it asks for it
 *  (`skyLightReadOf`). */
export const skyLightReady = (state: SkyLightState) =>
  state.source ? (state.capture?.read() ?? state.previous?.read()) : undefined

/**
 * What a program reads the sky light with this image (`SkyLightReadSet`): the capture's filtered
 * cubes, the trilinear sampler, the harmonics and the view's uniform, or the stand-in that gives no
 * light while no cube is ready or the sky is not shown (`skyShown`). The set is the same object while
 * the cube and the buffers are.
 */
export const skyLightReadOf = (rt: WebgpuPagesRuntime): SkyLightReadSet =>
  skyShown(rt) ? skyLightCaptureReadOf(rt) : skyLightStandIn(rt.gpu.device!)

/** What the sky's own capture reads of the sky light this image — its clouds lit by the cube before
 *  —, whether or not the sky is shown: a capture warming while the sky is hidden makes the cube a
 *  shown sky's capture would, and lands with it (`skyLightReadOf` without `skyShown`). */
export function skyLightCaptureReadOf(rt: WebgpuPagesRuntime): SkyLightReadSet {
  const device = rt.gpu.device!,
    state = skyLightStateOf(rt),
    ready = state.params ? skyLightReady(state) : undefined
  if (!ready) return skyLightStandIn(device)
  const held = state.read
  if (held?.cube === ready.cube && held.harmonics === ready.harmonics) return held
  return (state.read = {
    cube: ready.cube,
    sampler: held?.sampler ?? postSamplers(device).mipped,
    harmonics: ready.harmonics,
    params: state.params!,
  })
}
