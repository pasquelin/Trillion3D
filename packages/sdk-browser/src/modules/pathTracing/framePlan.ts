import type { SettingValues } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type { PATH_TRACING_RULES } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'

/** The path tracer's settings of the view, as resolved. */
export type PathTracingSettings = SettingValues<typeof PATH_TRACING_RULES>

/** The view that is the path tracer itself, with no air or cloud, no denoiser and no adaptive sampling (`pathTracingVisualize`). */
const PRIMARY_RAYS_VIEW = 'PrimaryRays'

/** Whether `mode` (`pathTracingVisualize`) is a view of the payload of the first hit, which takes the finish of the bounce's place and traces the camera's bounce alone: any but none and the path tracer's own `PrimaryRays`. */
export const isPayloadView = (mode: string) => mode !== 'none' && mode !== PRIMARY_RAYS_VIEW

/** The settings a view (`pathTracingVisualize`) is traced with: no adaptive sampling and no denoiser, which would filter the colours; one sample, but for `PrimaryRays`, which takes `pathTracingVisualizeSamplesPerPixel`; the others as they are. */
export const visualizedSettings = (settings: PathTracingSettings): PathTracingSettings =>
  settings.pathTracingVisualize === 'none'
    ? settings
    : {
        ...settings,
        pathTracingSamplesPerPixel:
          settings.pathTracingVisualize === PRIMARY_RAYS_VIEW
            ? settings.pathTracingVisualizeSamplesPerPixel
            : 1,
        pathTracingAdaptiveSampling: false,
        pathTracingDenoiser: false,
      }

/** The settings with the sides of the air's optical depth table and of the clouds' acceleration map held to what the device makes a 2D texture of (`maxTextureDimension2D`); the contract holds the cloud map to the reference's range. The same object where both fit. */
export const fittedToDevice = (
  settings: PathTracingSettings,
  textureSide: number,
): PathTracingSettings =>
  settings.pathTracingAtmosphereOpticalDepthLUTResolution <= textureSide &&
  settings.pathTracingCloudAccelerationMapResolution <= textureSide
    ? settings
    : {
        ...settings,
        pathTracingAtmosphereOpticalDepthLUTResolution: Math.min(
          settings.pathTracingAtmosphereOpticalDepthLUTResolution,
          textureSide,
        ),
        pathTracingCloudAccelerationMapResolution: Math.min(
          settings.pathTracingCloudAccelerationMapResolution,
          textureSide,
        ),
      }

/** What the tracer holds from one image to the next. */
export interface PathTracingProgress {
  /** The samples gathered so far; 0 at the first image of a view that restarts. */
  iteration: number
  /** The mode (`pathTracingDenoiser`, 0 or 1) the denoiser had when it last ran. */
  lastDenoiserMode: number
  /** Whether a denoised image of the size of this view is held (the temporal stage needs one). */
  hasHistory: boolean
}

/** What one image of the path tracer does: the counts it works to, then the stages it runs, in order. */
export interface PathTracingFrame {
  maxSamples: number
  adaptive: boolean
  /** The levels of the error's mip chain: one more than the passes that build it. */
  varianceMips: number
  needsMoreRays: boolean
  denoise: boolean
  stages: PathTracingStage[]
}

/** A stage of the frame, in the order the image runs them. */
type PathTracingStage =
  | 'clear'
  | 'adaptiveMask'
  | 'trace'
  | 'adaptiveErrorMips'
  | 'denoiserPrepass'
  | 'normalSpace'
  | 'spatialDenoiser'
  | 'temporalDenoiser'
  | 'display'

/** The levels of the error chain of a view of `size`: one more than the passes that build it, five at most. */
export const varianceLevels = (size: readonly [number, number]) =>
  clampLowWins(1 + Math.floor(Math.log2(Math.min(size[0], size[1]))), 1, 5)

/**
 * The image of a path-traced view, as the tracer orders it: clear what accumulates, the mask of the pixels adaptive sampling still traces
 * (from the second sample), the sample, the error's mip chain when samples were traced (adaptive sampling), the denoiser's prepass,
 * the denoiser itself when this is the last sample or, the accumulation having stopped, when the denoiser was just turned on (or at every image,
 * `pathTracingTemporalDenoiserMode` 2), and the display.
 */
export function planPathTracingFrame(
  settings: PathTracingSettings,
  progress: PathTracingProgress,
  viewSize: readonly [number, number],
  into: PathTracingFrame = newFrame(),
): PathTracingFrame {
  const maxSamples = Math.max(settings.pathTracingSamplesPerPixel, 1)
  const adaptive = settings.pathTracingExperimental && settings.pathTracingAdaptiveSampling
  const varianceMips = varianceLevels(viewSize)
  const needsMoreRays = progress.iteration < maxSamples
  const denoiserMode = settings.pathTracingDenoiser ? 1 : 0
  const online = settings.pathTracingTemporalDenoiserMode === 2
  const denoiseNow =
    denoiserMode !== 0 &&
    (progress.iteration + 1 === maxSamples ||
      (!needsMoreRays && denoiserMode !== progress.lastDenoiserMode))
  const denoise = denoiseNow || (denoiserMode !== 0 && online)
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { stages } = into
  let n = 0
  if (needsMoreRays) {
    stages[n++] = 'clear'
    if (adaptive && progress.iteration > 0) stages[n++] = 'adaptiveMask'
    stages[n++] = 'trace'
    if (adaptive) stages[n++] = 'adaptiveErrorMips'
  }
  if (denoiserMode !== 0) {
    stages[n++] = 'denoiserPrepass'
    if (denoise) {
      if (settings.pathTracingSpatialDenoiser) {
        if (settings.pathTracingDenoiserNormalSpace !== 0) stages[n++] = 'normalSpace'
        stages[n++] = 'spatialDenoiser'
      }
      if (settings.pathTracingTemporalDenoiser && progress.hasHistory)
        stages[n++] = 'temporalDenoiser'
    }
  }
  stages[n++] = 'display'
  if (stages.length !== n) stages.length = n
  into.maxSamples = maxSamples
  into.adaptive = adaptive
  into.varianceMips = varianceMips
  into.needsMoreRays = needsMoreRays
  into.denoise = denoise
  return into
}

/** A plan of no stage, which `planPathTracingFrame` writes over: a view keeps one from image to image. */
export const newFrame = (): PathTracingFrame => ({
  maxSamples: 1,
  adaptive: false,
  varianceMips: 1,
  needsMoreRays: false,
  denoise: false,
  stages: [],
})
