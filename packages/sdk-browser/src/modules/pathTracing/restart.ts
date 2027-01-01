import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'
import type { SceneMaskPrograms } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import type { PathTracingSettings, PathTracingProgress } from './framePlan.ts'

/**
 * WHEN THE ACCUMULATION STARTS OVER: the settings that change the image (the counts, the light integration, the clamps, the lights' grid, the sampler, adaptive sampling), the size of the view, the
 * scene (its revision), the lights (their epoch), the camera (its world matrix and projection, compared as numbers: the temporal pass's jitter moves neither), the sky light's colour and
 * the exposure by more than a factor of 16 (a smaller change is taken up by the display, which divides by the pre-exposure the accumulation was begun with). The settings of the denoiser, the progress
 * bar and the wiper change nothing a sample holds: they do not restart.
 */
const PATH_TRACING_RESTART_FIELDS = [
  'pathTracingPixelSamples',
  'pathTracingBounceLimit',
  'pathTracingBackdropOpacity',
  'pathTracingDebugView',
  'pathTracingDebugViewTranslucent',
  'pathTracingDebugViewSamples',
  'pathTracingDebugViewCap',
  'pathTracingDebugViewOcclusionRange',
  'pathTracingSampleWeighting',
  'pathTracingSequenceKind',
  'pathTracingSoftCaustics',
  'pathTracingPathClamp',
  'pathTracingEmissiveLight',
  'pathTracingFixedSeed',
  'pathTracingWeightingCorrection',
  'pathTracingSkyLightReuse',
  'pathTracingPixelFilterWidth',
  'pathTracingShownLights',
  'pathTracingLightCellCount',
  'pathTracingLightCellMaxLights',
  'pathTracingLightCellAxis',
  'pathTracingUnstableFeatures',
  'pathTracingNoiseDrivenSampling',
  'pathTracingNoiseDrivenSamplingTolerance',
  'pathTracingExactSky',
  'pathTracingSkyDepthTableSize',
  'pathTracingSkyDepthTableSamples',
  'pathTracingSkyGround',
  'pathTracingClosedFormTransmittance',
  'pathTracingMarchStepLimit',
  'pathTracingVolumeSampleWeighting',
  'pathTracingExactClouds',
  'pathTracingCloudSkipMapSize',
  'pathTracingCloudSkipMapSamples',
  'pathTracingCloudSkipMapView',
  'pathTracingCloudBounceMode',
  'pathTracingCloudRoughnessLimit',
] as const satisfies readonly (keyof PathTracingSettings)[]

/** What a run was begun with, and what the next image compares itself to: copies, never what an image writes in place. */
export interface PathTracingRun {
  /** The values of the settings that restart, in the order of `PATH_TRACING_RESTART_FIELDS`. */
  readonly settings: readonly unknown[]
  readonly size: readonly [number, number]
  readonly scene: number
  /** The mark of the poses the rays meet (`SceneTrace.poseRevision`): a morph, a track or the waves move no scene. */
  readonly poses: number
  /** The mark of those poses past the waves (`SceneTrace.stirRevision`): what moves whether or not the waves are held. */
  readonly stirs: number
  readonly lights: number
  readonly camera: Float64Array
  readonly sky: Float64Array
  readonly air: number
  readonly clouds: string
  /** What the rays cut the masked surfaces by: the graph programs of the any-hit test (a set is one array for one content, compared by identity) and the revision of the cutout words (`SceneTrace.cutoutRevision`). */
  readonly cutBy: SceneMaskPrograms
  readonly cutoutRevision: number
  /** The pre-exposure the first sample of the run was gathered under. */
  readonly baseExposure: number
}

/** What an image knows of itself, to compare to the run held: the camera its world matrix then its projection, the sky the uniform of
 *  the sky light (none without), the version of the traced air (0 without) and the key of the clouds (`cloudsKey`); the lists are
 *  the image's, written in place. */
export interface PathTracingInputs {
  readonly settings: PathTracingSettings
  readonly size: readonly [number, number]
  readonly scene: number
  readonly poses: number
  readonly stirs: number
  readonly lights: number
  readonly camera: ArrayLike<number>
  readonly sky: ArrayLike<number>
  readonly air: number
  readonly clouds: string
  readonly cutBy: SceneMaskPrograms
  readonly cutoutRevision: number
  readonly exposure: number
}

/** Whether `settings` hold the values `held` lists of the settings that restart, field by field. */
function sameSettings(held: readonly unknown[], settings: PathTracingSettings) {
  for (let at = 0; at < PATH_TRACING_RESTART_FIELDS.length; at++)
    if (!Object.is(held[at], settings[PATH_TRACING_RESTART_FIELDS[at]!])) return false
  return true
}

/** The run an image begins: what it compares copied. */
export const runOf = (inputs: PathTracingInputs): PathTracingRun => ({
  settings: PATH_TRACING_RESTART_FIELDS.map((field) => inputs.settings[field]),
  size: [inputs.size[0], inputs.size[1]],
  scene: inputs.scene,
  poses: inputs.poses,
  stirs: inputs.stirs,
  lights: inputs.lights,
  camera: Float64Array.from(inputs.camera),
  sky: Float64Array.from(inputs.sky),
  air: inputs.air,
  clouds: inputs.clouds,
  cutBy: inputs.cutBy,
  cutoutRevision: inputs.cutoutRevision,
  baseExposure: inputs.exposure,
})

/** Why `inputs` do not continue `held`, none when they do: the first word of the reason names what moved. */
export function restartReason(
  held: PathTracingRun | undefined,
  inputs: PathTracingInputs,
): string | undefined {
  if (!held) return 'first image'
  if (!sameSettings(held.settings, inputs.settings)) return 'settings'
  if (held.size[0] !== inputs.size[0] || held.size[1] !== inputs.size[1]) return 'size'
  if (held.scene !== inputs.scene) return 'scene'
  if (held.poses !== inputs.poses) return 'poses'
  if (held.lights !== inputs.lights) return 'lights'
  if (!sameValues(held.sky, inputs.sky) || held.air !== inputs.air || held.clouds !== inputs.clouds)
    return 'sky'
  if (held.cutBy !== inputs.cutBy || held.cutoutRevision !== inputs.cutoutRevision) return 'cutout'
  const high = Math.max(held.baseExposure, inputs.exposure)
  if (high > 16 * Math.min(held.baseExposure, inputs.exposure)) return 'exposure'
  if (!sameValues(held.camera, inputs.camera)) return 'camera'
  return undefined
}

/** What the tracer holds of the image before: the sample it is at, the images made in all (`frameIndex`, not reset by a restart: the random sequence goes on with it), the denoiser's
 *  mode when it last ran, (whether a denoised image is held is the denoiser's own state). */
export interface PathTracingCounters extends Omit<PathTracingProgress, 'hasHistory'> {
  frameIndex: number
}

/** The counters at the start of a run, in place: the sample 0, the frame index kept. */
export function restartCounters(counters: PathTracingCounters) {
  counters.iteration = 0
}

/** The counters after an image, in place: a sample traced counts one, in the sample and in the frame index; the denoiser's mode is the one it ran at. */
export function advanceCounters(
  counters: PathTracingCounters,
  traced: boolean,
  denoiserMode: number,
) {
  if (traced) {
    counters.iteration++
    counters.frameIndex++
  }
  counters.lastDenoiserMode = denoiserMode
}
