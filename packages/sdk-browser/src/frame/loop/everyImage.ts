import type { ViewOverrides } from '../backend/state/viewOverrides.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { effectsMoved } from '../render/encodeEffects.ts'
import { blendablesAnimated } from '../render/encodeBlendables.ts'
import { guidesMoved } from '../render/encodeGuides.ts'
import { particlesMoved } from '../../modules/particles/gpu/engine.ts'
import { lightPatternsWaiting } from '../../modules/lightPatterns/engine.ts'
import { lightProfilesWaiting } from '../../modules/lightProfiles/engine.ts'
import { ambientCubemapPending } from '../../lighting/deferred/ambientCubemapFrame.ts'
import { lightShapesAnimating } from '../../lighting/lightShape/frame.ts'
import { surfaceAtlasBusy } from '../../lighting/surfaceAtlas/frame.ts'
import { slotDrawsAgain } from '../slots/run.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { skyCaptureOwed } from '../render/skyLightState.ts'
import { finishAnimated } from '../../post/finish/frame.ts'
import { taaRuns } from '../backend/state/renderScale.ts'
import {
  forgetsViewBefore,
  taaConverged,
  taaForgettingImages,
  taaHistoryImages,
} from '../../post/taa/landing.ts'
import { noteProgress } from '../../diagnostic/why/image.ts'
import { imagesSinceChange } from '../render/noiseFrame.ts'
import { readTemporalSetting } from '../../../../sdk-core/src/contracts/temporalOptions.ts'
import { clockMoves } from '../../materials/graph/clocks.ts'
import { offsetsMoving } from '../../materials/graph/offsetClocks.ts'
import { ALL_ASKS, EVERY_IMAGE_TERMS, type EveryImageTerm } from '../../diagnostic/why/names.ts'

/** Whether a graph of the classes the views draw, or a caster's raster output, reads a clock that
 *  moved (`WebgpuVisState.graphsAnimated`, `clockMoves`): the image moves with it. */
const graphsMoving = (rt: WebgpuPagesRuntime) => clockMoves(rt, rt.vis.graphsAnimated)

/**
 * The terms that draw a quiet view again all the same (`holdWebgpuFrame`), each by its name: guides
 * and effects that may still require drawing this quiet source; a surface atlas that has captures
 * left (`surfaceAtlasBusy`); a path-traced view with samples left to gather or a denoiser to run
 * (its row of the pass slots, `slotDrawsAgain`); a hair debug view (`hairDebug`, their row of the
 * pass slots); the sun's light pattern drawn for the fog's volume while it waits or its graph reads a clock that moved
 * (`fogSunLightPattern`, the fog's row of the pass slots); the water's fine ripples whose time moved (its row of the pass slots); a surface — opaque or translucent — or a fog object whose graph reads a clock that moved (`clockMoves`: the real time,
 * or the world's while it is not paused); a density volume that plays on while the world's time
 * moves (`densityVolumesPlaying`, its row of the pass slots); a sky light whose cubemap is still
 * being written (`skyCubemapsPending`), or whose capture has not shown the sky meshes that moved
 * (`skyCaptureOwed`); an ambient cubemap whose mips are (`ambientCubemapPending`); clouds that
 * drift or have not settled (`cloudsMoved`); and a view whose film grain is drawn: its pattern
 * follows the image's number (`finishAnimated`); a post-process material whose graph reads a
 * clock that moved; a decal whose textures are not read at full detail or whose graph reads a clock
 * that moved (`decalsWaiting`, their row of the pass slots; one whose program compiles is drawn
 * again by its landing, `DecalGpu.swapped`); a row that arrived still dithered in on the image's own
 * clock (`arrivalDither`, `../../visibility/arrival.ts`). The temporal pass running (`taaConverging`) and the
 * frame-difference view are terms of the list too: `drawsEveryImage` names each by its index among
 * `EVERY_IMAGE_TERMS` (`../../diagnostic/why/names.ts`).
 */
const TESTS: Record<EveryImageTerm, (rt: WebgpuPagesRuntime) => boolean | undefined> = {
  taaConverging: (rt) => taaConverging(rt),
  frameDifference: (rt) => rt.run.diagnostic === 'frame-difference',
  surfaceAtlas: surfaceAtlasBusy,
  pathTracing: (rt) => slotDrawsAgain(rt, 'pathTracing'),
  guides: guidesMoved,
  hairDebug: (rt) => slotDrawsAgain(rt, 'hairDebug'),
  effects: effectsMoved,
  postProcessMaterialsAnimated: (rt) => clockMoves(rt, blendablesAnimated(rt)),
  particles: particlesMoved,
  lightPatterns: lightPatternsWaiting,
  fogSunLightPattern: (rt) => slotDrawsAgain(rt, 'fogSunLightPattern'),
  waterRipples: (rt) => slotDrawsAgain(rt, 'waterRipples'),
  lightProfiles: lightProfilesWaiting,
  ambientCubemap: ambientCubemapPending,
  lightShapes: lightShapesAnimating,
  graphsAnimated: graphsMoving,
  blendGraphsAnimated: (rt) => clockMoves(rt, rt.vis.blendPipelines?.graphClocks ?? 0),
  fogVolumeAnimated: (rt) => clockMoves(rt, rt.gpu.fogVolume?.gpu?.animated ?? 0),
  densityVolumesPlaying: (rt) => slotDrawsAgain(rt, 'densityVolumesPlaying'),
  decals: (rt) => slotDrawsAgain(rt, 'decals'),
  tyreMarks: (rt) => slotDrawsAgain(rt, 'tyreMarks'),
  grassBlades: (rt) => slotDrawsAgain(rt, 'grassBlades'),
  // A row that arrived is dithered in on the image's own clock (`../../visibility/arrival.ts`).
  arrivalDither: (rt) => rt.services.clustersArriving?.() === true,
  // The sky's code's: none while it is absent, which draws no cloud nor cube.
  clouds: (rt) => skyCode()?.cloudsMoved(rt) === true,
  skyCubemaps: (rt) => skyCode()?.skyCubemapsPending(rt) === true,
  skyCaptureOwed,
  finishAnimated,
}
/** The terms in the order they are asked (`EVERY_IMAGE_TERMS`). */
const TERMS = EVERY_IMAGE_TERMS.map((name) => TESTS[name])
/** The rank in `TERMS` of the one term a face of the sky meshes' capture answers to, and the marked depth's (`drawsNoLight`):
 *  what it draws moving by itself, the sky surfaces' graphs and the opaque ones'. The others light or finish an image
 *  it does not draw, and would draw it again for work that is not its own. */
const FACE_TERM = EVERY_IMAGE_TERMS.indexOf('blendGraphsAnimated'),
  MARKED_DEPTH_TERM = EVERY_IMAGE_TERMS.indexOf('graphsAnimated')

/** The rank of the one term a view that draws no light answers to, -1 for a view that answers to them all. */
const ownTerm = ({ skyMeshCapture, markedDepthCapture }: ViewOverrides) =>
  skyMeshCapture ? FACE_TERM : markedDepthCapture ? MARKED_DEPTH_TERM : -1

/** Whether the view's temporal pass still converges (`taaRuns`, `taaConverged`): its history not
 *  yet whole, so a quiet view is drawn again. Once whole, the image last drawn is the converged one
 *  the hold redisplays to the bit; a revision or a motion breaks the hold (`quiet`), and the pass
 *  resumes on the history it holds. A session opened with `drawConverged` keeps drawing it: the
 *  frame a cost measurement reads. What it compares is kept for a reader of `world.diagnostic.why`
 *  while one is open (`noteProgress`). */
function taaConverging(rt: WebgpuPagesRuntime) {
  const frame = rt.gpu.temporal?.frame
  if (!taaRuns(rt) || !frame) return false
  // The analysis drawn on the step the targets hold while the programs of the one asked compile: the
  // view draws on until it swaps to it, its history starting again there (`drawnWork`).
  if (rt.context.drawConverged === true || frame.swapPending) return true
  // The noise's final image is drawn on a converged history only (`beginNoiseImage`), and moves the jitter on: the view is held
  // on it, until a change clears it.
  if (rt.run.gate?.hold?.noise?.final) return false
  // An offset that reads a moving clock sways the image's vertices: no image of it is still (`imageStill`), so the history
  // converges on nothing while that clock runs — its images are the clock's, the term that draws the view for it
  // (`graphsMoving`, whose graphs hold that offset's) their reason. The clock stood, the images are still again and the
  // history converges on them.
  if (graphsMoving(rt) && offsetsMoving(rt)) return false
  const render = rt.gpu.targetSize[0],
    display = rt.gpu.displaySize[0],
    most = readTemporalSetting(rt, 'temporalHistorySampleCount')
  const since = imagesSinceChange(rt.run),
    forgetting = taaForgettingImages(frame, render, display, most),
    why = rt.run.gate?.why
  if (why?.ring.starts.length) {
    const needed = taaHistoryImages(frame, render, display, most)
    noteProgress(rt, why, since, forgetting, frame.accumulated, needed)
  }
  // A history that followed a change — or a motion no revision told — forgets the view before it
  // first, as the other histories do (`forgetsViewBefore`).
  if (forgetsViewBefore(frame, since, forgetting)) return true
  return !taaConverged(frame, render, display, most)
}

/**
 * The index in `EVERY_IMAGE_TERMS` of the first term that draws a quiet view again all the same (a
 * temporal pass that runs until its history is whole, the frame-difference view, which compares
 * each image with the one before, and the rest), -1 none; while the world's clock stands, of the
 * first the hold asks (`standingTerm`). The hold reads it every frame, so it allocates nothing.
 */
export function drawsEveryImage(rt: WebgpuPagesRuntime) {
  const own = ownTerm(rt.views.active.overrides)
  if (own >= 0) return TERMS[own]!(rt) ? own : -1
  const { asks } = rt.run.gate.hold
  if (asks !== ALL_ASKS) return standingTerm(rt, asks.terms)
  for (let at = 0; at < TERMS.length; at++) if (TERMS[at]!(rt)) return at
  return -1
}

/** The index of the first term among `terms`, those the hold asks while the world's clock stands
 *  (`STANDING_ASKS`, a reference capture's), that draws a quiet view again, -1 none. */
function standingTerm(rt: WebgpuPagesRuntime, terms: readonly number[]) {
  for (let k = 0; k < terms.length; k++) if (TERMS[terms[k]!]!(rt)) return terms[k]!
  return -1
}

/** The names of every term that draws the view again, not the first alone (`drawsEveryImage`): a
 *  trace's, built only when one is asked (`traceDrawnFrame`). */
export const everyImageTerms = (rt: WebgpuPagesRuntime) => {
  const own = ownTerm(rt.views.active.overrides)
  return EVERY_IMAGE_TERMS.filter((_, at) => (own < 0 || at === own) && TERMS[at]!(rt))
}
