import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  NEVER_SEEN,
  NO_CAMERA,
  type CameraImage,
} from '../../frame/backend/state/previousCamera.ts'
import { linkHistories } from '../../gpu/core/stampOnSubmit.ts'
import { TAA_SAMPLES } from './jitter.ts'
import { createFrameRing, planFrame, type FrameRing, type FrameSlices } from './historyFrames.ts'

/** What the temporal pass keeps from one image to the next on the CPU side. */
export interface TaaFrameState {
  /** Jitter rank of the next accumulated image; only advances on those, over `phases`. */
  sample: number
  /** Lighting sample rank, independent of the spatial jitter cycle; owned by this view. It advances once per image
   *  drawn, at its entry (`beginTaaFrame`), whether it accumulates or not. A held image and a capture drawn aside with no pass
   *  of its own leave it as it is. */
  stochasticSample: number
  /** The noise clock's index for the image being drawn (`noiseFrame`, set at its entry by `beginTaaFrame`): what the resolve's own
   *  dither and noise turn with, so that the final image of an establishment meets the same pattern whatever the images drawn before. */
  noise: number
  /** The index the histories' stochastic roundings draw by for the image being drawn — the shading
   *  history's (`keptGuide`, `guideWgsl.ts`) and the colour history's (`resolveWgsl.ts`); set at its
   *  entry by `beginTaaFrame`, `guideDrawOf`. */
  guideDraw: number
  /** `stochasticSample` and `guideDraw` as they stood before the image under way began
   *  (`beginTaaFrame`): what an image asked and not drawn puts back (`undoTaaFrame`), so that it
   *  advances neither. */
  stochasticBefore: number
  guideDrawBefore: number
  /** Whether the image under way laid something on the lit image over its water, and whether the one before did (`laidOverWater`). */
  laid: boolean
  laidBefore: boolean
  /** Jitter phases of the frame's render-to-display ratio (`upscalePhases`): eleven at native size. */
  phases: number
  /** This image's jitter, in the pixels it is drawn in. */
  jitter: Float64Array
  /** Those pixels, `(width, height)`, as the image's entry read them: the grid the render matrices'
   *  clip offset divides the jitter by (`jitterViewProjection`). */
  jitterGrid: Float64Array
  /** Render view-projection of this image, jitter included: what the raster, shading, blend and
   *  the partition read, decided once at image entry. */
  viewProjection: Float64Array
  /** The number of the last image kept (`keepImage`): the view's camera of the image before — its view-projection without
   *  jitter and its eye, which the history describes and the camera's move since is told by — is this history's where that
   *  is its image (`before`, `cameraSeen`); a history that skipped an image starts again, as after a cut. */
  seen: number
  /** The camera of the history's image, set once an image by the velocity stage (`encodeVelocity`): none, zeros, where the
   *  history holds none. */
  before: CameraImage
  /** The render grid that image was drawn in, `(width, height)`: the render-resolution histories'
   *  viewport (`analysis.ts`). */
  previousRender: Float64Array
  hasHistory: boolean
  /** The frames the history keeps and the walk over them (`historyFrames.ts`): replaced with the
   *  history when it is made as another shape (`resize`). */
  ring: FrameRing
  /** The slots the image being drawn reads and writes, planned at its entry (`planFrame`). */
  slices: FrameSlices
  /** The history's size over the display's per axis, 1 to 2 (`historyShape.ts`): what the sample
   *  laws and the convergence are counted in. */
  historyScale: number
  /** Images accumulated, the view still, since the history was last dropped (`dropTaaHistory`) or
   *  the image last moved — the camera, a placement, a deformation, the scene or its resources —:
   *  how converged a still view is (`taaConverged`). A moving history keeps fewer samples than a
   *  still one (`historySampleLaws`), so motion restarts the count. */
  accumulated: number
  /** Whether the history followed an image that was not still since it was last dropped: what the
   *  still images since (`accumulated`) must make it forget before its view is held, whether a
   *  revision told that motion or not (`forgetsViewBefore`). A history started on a still view
   *  holds nothing of a view before. */
  followedMotion: boolean
  /** Images drawn in a row, the history kept, under a camera that stood since the image before —
   *  its view-projection the same to the bit (`standCamera`) —, whatever else moves: how long a
   *  still pixel's history has had to forget the view before, which its reach grows by
   *  (`stillReachOf`). A camera that moves, or a history dropped (`dropTaaHistory`), restarts it.
   *  `stoodKept`, the count the last image submitted left (`standCamera`): what the image under way,
   *  and its retry where it is dropped, counts on from. */
  stood: number
  stoodKept: number
  /** Resources revision of the last accumulated image: another one restarts `accumulated`. */
  resourcesSeen: number
  /** What the banked roots drew at the last image of this view (`BankTracks.poses`). */
  tracksSeen: number
  /** Whether the last accumulated image ran the flicker measure: one that runs it after an image
   *  that did not drops the history, its flicker history unwritten meanwhile (`encodeTaaPass`). */
  flickerRan: boolean
  /** Whether the last accumulated image ran the thin geometry detection: one that runs it after
   *  an image that did not drops the history, its coverage history unwritten meanwhile. */
  thinRan: boolean
  /** Whether the last image drew its analysis on the step its targets hold while the programs of the
   *  step it asks compiled (`drawnWork`): the swap to come, which the view draws on for
   *  (`taaConverging`). */
  swapPending: boolean
  /** Explicit discontinuity revision of this view, independent of ordinary camera motion. */
  viewSeen: number
  /** Scene revision of the last accumulated image: another one causes poses to be compared. */
  sceneSeen: number
  /** True when the current image accumulates: rendered with jitter, resolved by the pass. */
  active: boolean
  /** Whether this image draws the surfaces that name a displacement tessellated
   *  (`tessellationWanted`), decided once by the velocity stage (`encodeVelocity`): the velocity stage then runs its displaced
   *  pipeline, which solves a displaced texel's flat point (`DISPLACED`, `deformWgsl.ts`). */
  tessellated: boolean
}

export function createTaaFrameState(): TaaFrameState {
  const ring = createFrameRing()
  const state: TaaFrameState = {
    sample: 0,
    stochasticSample: 0,
    noise: 0,
    guideDraw: 0,
    stochasticBefore: 0,
    guideDrawBefore: 0,
    laid: false,
    laidBefore: false,
    phases: TAA_SAMPLES,
    jitter: new Float64Array(2),
    jitterGrid: new Float64Array(2),
    viewProjection: new Float64Array(16),
    seen: NEVER_SEEN,
    before: NO_CAMERA,
    previousRender: new Float64Array(2),
    hasHistory: false,
    ring,
    slices: planFrame(ring, false),
    historyScale: 1,
    accumulated: 0,
    followedMotion: false,
    stood: 0,
    stoodKept: 0,
    resourcesSeen: -1,
    tracksSeen: 0,
    flickerRan: false,
    thinRan: false,
    swapPending: false,
    sceneSeen: -1,
    viewSeen: -1,
    active: false,
    tessellated: false,
  }
  // The state and its ring are one history: a reset of one is one of both (`resetHistory`).
  linkHistories(state, ring)
  return state
}

/** The image's stochastic phase, the one the lighting's noise turns with (the deferred view's
 *  `jitter.w`, `jitterWords.ts`): the view's count of images drawn (`stochasticSample`), accumulated
 *  or not, so a view without the temporal accumulation meets a new noise at each image. */
export const stochasticPhase = (taa: TaaFrameState | undefined) => taa?.stochasticSample ?? 0

/** Tells the temporal pass that this image laid something on the lit image over the water, apart from the targets of the layers it reads: the
 *  layers composed before the depth of field, those drawn by rays, the hair strands, the clouds under the eye. Where the water shows its bed is then unknown to it, so
 *  this image takes no place, and the next one's water reads its bed as if there were none to tell (`waterPlaced`). */
export function laidOverWater({ gpu }: Pick<WebgpuPagesRuntime, 'gpu'>) {
  const { temporal } = gpu
  if (!temporal) return
  temporal.frame.laid = true
  temporal.inputs.place = undefined
}

/** The shading history's draw index for the image being drawn (`TaaFrameState.guideDraw`), from
 *  the noise clock's index the image has (`noise`): that index itself, the noise the resolve turns
 *  with; where the session freezes its temporal sequences (`frozen`), the clock stands at zero, and
 *  the index is the last image's plus one, so a texel still meets a new draw at each image and its
 *  history reaches the image (`keptGuide`). */
export const guideDrawOf = (taa: TaaFrameState, frozen: boolean) =>
  frozen ? (taa.guideDraw + 1) >>> 0 : taa.noise

/** @internal Slots of the resolve's stochastic pattern (`writeTaaView`): the image's noise index (`noise`)
 *  modulo them. */
export const STOCHASTIC_SLOTS = 8
export const stochasticSlot = (taa: TaaFrameState) => taa.noise % STOCHASTIC_SLOTS

/** Whether the view's temporal pass runs: the one test of it (`taaPhaseCount`, the noise's cycle). */
export const temporalActive = (taa: TaaFrameState | undefined) => !!taa?.active

/** The images of the noise an accumulation goes through before a phase it met comes back: the slots of its stochastic pattern; none for a view that accumulates nothing. */
export const stochasticCycle = (accumulating: boolean) => (accumulating ? STOCHASTIC_SLOTS : 0)
