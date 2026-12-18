// K — THE IMAGES A VIEW MAY DRAW AFTER A CHANGE BEFORE IT RESTS — composed of what each subsystem
// that keeps a still view drawing declares, read for each view from the engine's own bounds: the
// histories a view runs side by side, the slowest bounding them — the temporal pass and its noise
// cycle, the view probes, the reflections, the screen traces' reflections and indirect light, the
// translucent light volume, the translucency's global illumination, the fog's volume, the near
// occlusion —; then, after them, the confirming image and the late cut, the shadow maps' settle,
// each distant lamp's turn. A view counts its own images (`imagesSinceChange`): each bound is of
// that view's images. A subsystem whose settle the engine bounds by nothing has no term here: a row
// it keeps drawing stays red, its reason named.
import { viewGpu, type WebgpuView } from './backend/state/view.ts'
import { taaForgettingImages } from '../post/taa/landing.ts'
import { STOCHASTIC_SLOTS } from '../post/taa/frameState.ts'
import { imagesToForget } from '../lighting/bounce/screen/historyReady.ts'
import { reflectionImagesToForget } from '../lighting/reflections/frame.ts'
import { screenTraceImagesToForget } from '../lighting/screenSpaceTracing/settling.ts'
import { historyImages } from '../lighting/translucency/history.ts'
import { historyHorizon } from '../lighting/fog/layout.ts'
import {
  RAY_TRACED_AO_SETTLING_IMAGES,
  forgettingImages,
  occlusions,
  settlingImages,
  type AmbientOcclusion,
} from '../modules/ambientOcclusion/kit.fixture.ts'
import type { Grid } from './restGrid.fixture.ts'
import { maxOf } from '../../../math/src/sequence/lists.ts'

/** The settings of the histories' bounds, as the session's context holds them. */
interface HistorySettings {
  translucentLightVolumeTemporal: boolean
  translucentLightVolumeHistoryWeight: number
  volumetricFogUsesHistory: boolean
  volumetricFogHistoryShare: number
}

/** The images that make an image of a view final after a change: its temporal history forgetting
 *  the view before it (`taaForgettingImages`), a cycle of the noise and the final image on its
 *  canonical phase (`STOCHASTIC_SLOTS`, the bound `drawFinalImage` holds an establishment to); one
 *  image where it runs no temporal pass. */
function temporalImages(gpu: WebgpuView['gpu']) {
  const frame = gpu.temporal?.frame
  if (!frame) return 1
  return taaForgettingImages(frame, gpu.targetSize[0], gpu.displaySize[0]) + STOCHASTIC_SLOTS + 1
}

/** The images a view's view probes take to forget the light before a change: their own history's
 *  (`imagesToForget` of `viewProbeMaxFramesAccumulated` as its speed scales it), where the probes
 *  light the view and keep a history (`viewProbeTemporal`). */
function probeImages(grid: Grid, gpu: WebgpuView['gpu']) {
  const { rt } = grid,
    store = rt.bounce.screen
  if (!gpu.viewProbes?.indirect || !store) return 0
  const settings = store.read(rt.context)
  return settings.values.viewProbeTemporal ? imagesToForget(settings.maxFramesAccumulated) : 0
}

/** The images the near occlusion declares: the ray-traced one's denoiser
 *  (`RAY_TRACED_AO_SETTLING_IMAGES`), the horizon one's history settling and forgetting a change
 *  (`settlingImages`, `forgettingImages` of its blend); one without a history. */
function occlusionImages(ao: AmbientOcclusion) {
  if (ao.denoised) return RAY_TRACED_AO_SETTLING_IMAGES
  const { method, horizon } = ao.settings
  if (method !== 'horizon' || !horizon.temporal) return 1
  return Math.max(settlingImages(horizon.blend), forgettingImages(horizon.blend))
}

/** The histories `view` runs, each by its name with the images its subsystem declares it draws to
 *  settle after a change (`historyImages`, `historyHorizon`, the volume's `horizon`, …). */
function viewHistories(grid: Grid, view: WebgpuView): [string, number][] {
  const gpu = viewGpu(grid.rt, view),
    s = grid.rt.context as unknown as HistorySettings
  const held: [string, number][] = [
    ['temporal pass', temporalImages(gpu)],
    ['view probes', probeImages(grid, gpu)],
    ['reflections', reflectionImagesToForget(gpu.reflection)],
    ['screen reflections', screenTraceImagesToForget(gpu, 'reflections')],
    ['screen indirect light', screenTraceImagesToForget(gpu, 'indirect')],
  ]
  if (gpu.translucentLightVolume?.gpu) {
    const weight = s.translucentLightVolumeHistoryWeight
    held.push([
      'translucent light volume',
      s.translucentLightVolumeTemporal ? historyImages(weight) : 1,
    ])
  }
  const gi = gpu.translucentBounce
  if (gi?.published.volume) held.push(['translucent bounce', gi.horizon])
  if (gpu.fogVolume?.gpu) held.push(['fog volume', historyHorizon(s)])
  const occlusion = occlusions.get(gpu)
  if (occlusion?.output) held.push(['occlusion', occlusionImages(occlusion)])
  return held
}

/** The image that confirms a change once kept (`confirming`) and the cut read back one image after
 *  the image that asked it (`metricsPending`). */
const CONFIRM_IMAGES = 2
/** The shadow maps' settle (`pagedShadowSettle.ts`): without counters, four images after the last cause
 *  (`BLIND_FRAMES`); with them, till the count of a frame at or after it lands saying no page drawn,
 *  read back two images late. What bounds its causes is theirs: none past the change on the grid's
 *  device, whose pool the double answers (`gridDevice`). */
const SHADOW_IMAGES = 4
/** A distant lamp left stale by a change is drawn on its turn, one lamp a plan
 *  (`shadowMaxDistantUpdatePerFrame` 1), uncached and then cached where it was made anew. */
const DISTANT_IMAGES = 2

/**
 * K, the images a view of `grid` may draw after a change before it rests: the slowest history of
 * the slowest view (`viewHistories`, run side by side), then the confirming image and the late cut,
 * the shadow maps' settle, and each of the `distant` lamps' turns. Read after the change: a resize
 * or a setting reshapes the histories.
 */
export function imagesToRest(grid: Grid, distant = 0) {
  const views = [grid.rt.views.main, ...grid.sides.map((side) => side.view)]
  const slowest = maxOf(
    views.flatMap((view) => viewHistories(grid, view).map(([, images]) => images)),
  )
  return slowest + CONFIRM_IMAGES + SHADOW_IMAGES + distant * DISTANT_IMAGES
}
