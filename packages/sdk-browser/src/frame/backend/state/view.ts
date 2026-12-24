import { createEngineCamera, type EngineCamera } from '../../../camera/engineCamera.ts'
import type { ViewHold } from '../../view/viewRevision.ts'
import type { HizPyramid } from '../../../visibility/hiz/gpu/types.ts'
import type { PresentRect } from '../../../gpu/core/presentAt.ts'
import type { CutDelta } from '../../../geometry/cut/adoption/delta.ts'
import type { GpuCut } from '../../../gpu/core/selection.ts'
import type { WebgpuPagesRuntime } from '../runtime.ts'
import { createWebgpuGpuState, type WebgpuGpuState } from './gpu.ts'
import { createWebgpuRunState } from './runState.ts'
import type { WebgpuRunState } from './run.ts'
import type { WebgpuVisState } from './vis.ts'
import { createWebgpuVisState } from './visState.ts'
import type { WebgpuTimingState } from './timing.ts'
import type { ViewFrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { createViewScale, type ViewScale } from '../../view/viewScale.ts'
import type { ScaleControl } from '../../scale/scaleControl.ts'
import { NO_OVERRIDES, type ViewOverrides } from './viewOverrides.ts'
import { DRAWN_FORCED, VIEW_ROLE } from '../../../diagnostic/why/names.ts'
import type { ColorGradingValues } from '../../../../../sdk-core/src/contracts/colorGradingOptions.ts'

/**
 * What one camera owns in the runtime groups: the cut it draws and what its image made of it, its
 * occlusion history, its frame targets, their temporal history and effect chain, the canvas it
 * presents into, its GPU timer and its render scale. Everything else is the scene's and
 * every view shares it: the gate's scene and resource revisions (so an invalidation reaches every
 * view), the GPU cut's tables (each view cuts there with uniforms and lists of its own,
 * `../../../geometry/dag/aside.ts`), the row cache, the residency sets, which ask for the union of the
 * views' cuts under the one page budget (`../../../geometry/cut/adoption/publication.ts`), the pools, the pipelines and
 * the Hi-Z programs, whose pyramid is each view's own (`WebgpuView.hiz`).
 */
export const VIEW_RUN_KEYS = [
  'lastCamera',
  // Its own frames and images, which its noise and its histories count (`advanceImageNumber`).
  'viewFrames',
  'viewImages',
  'desired',
  'shown',
  // The packed rank of each page of the two lists above, parallel to them.
  'desiredPacked',
  'shownPacked',
  'noOccluderHistory',
  'cutHeld',
  'cutPosesHeld',
  'gpuMetricsReady',
  'overBudget',
  'visible',
  'selectedTriangles',
  'submittedTriangles',
  'frustumRejected',
  // The blended items the view's own frustum rejected (`prepareBlend`).
  'blendFrustumRejected',
  'lodLevel',
  'occluded',
  'postHidden',
  'cutOcclusion',
  'selectionUniforms',
  'asideCut',
  // What became of the view's last image and why it was drawn (`recordDrawn`): the main view's
  // stays the frame's whatever a view beside it drew.
  'frameVerdict',
  'drawnBecause',
  // The world's time its last image was drawn at: a term that moves by it asks the view its own.
  'drawnTime',
] as const satisfies readonly (keyof WebgpuRunState)[]
/** The frame targets' members of the GPU group: what a view holds and what a target set made
 *  beside the runtime's (`../../prepare/targetsSet.ts`) trades whole. */
export const TARGET_GPU_KEYS = [
  'colorTexture',
  'colorView',
  'depthTexture',
  'depthView',
  'hdrTexture',
  'hdrView',
  'displayTexture',
  'displayView',
  'displayLightView',
  'canvasOnly',
  'composedDisplay',
  'composingDisplay',
  'composingCanvas',
  'feedbackTexture',
  'feedbackView',
  'backdrop',
  'translucency',
  'reflection',
  'surfaces',
  // The layers' motion target, of the render size, and the image whose pass drew it: the view's own.
  'layerMotion',
  'targetSize',
  'allocatedSize',
  'allocatedScale',
  'displaySize',
  'targetBytes',
  // The clouds' images are drawn at the render size, and go with the targets of that size.
  'clouds',
] as const satisfies readonly (keyof WebgpuGpuState)[]
export const VIEW_GPU_KEYS = [
  ...TARGET_GPU_KEYS,
  'targetGrant',
  // The display the view's targets before held, kept while those in place hold no image: never a
  // set's member, which a swap of targets would trade away (`../../io/displayRead.ts`).
  'shownDisplay',
  // The numbers of its display's images (`displayImage`), kept over a swap of targets too.
  'displayImage',
  'composingImage',
  'temporal',
  'temporalLevel',
  'exposure',
  'finish',
  'effects',
  'postMaterials',
  'effectsRevision',
  // The reading of the effect kinds' settings, one per view (`createKindSettings`): what moved since
  // the image before is the view's own.
  'kindSettings',
  // The images the passes after the lighting hand on, which `canvasOnly` keeps: the view's own.
  'images',
  // The velocity stage and the view probes, whose histories follow the camera of the view that drew
  // them.
  'velocity',
  'viewProbes',
  'subsurface',
  // The fog's volume and its history, which follow the camera of the view that built them.
  'fogVolume',
  'fogSeparate',
  // The translucent light volume and its history, which follow the camera of the view that built them.
  'translucentLightVolume',
  // The translucency global illumination volume and its history, which follow the camera of the view that built them.
  'translucentBounce',
  // The lists of the fog spheres, made for the view's tiles.
  'fogSphere',
  // The light shafts' histories, which follow the camera of the view that drew them.
  'lightShafts',
  // The hair strands' visibility and macro groups, which follow the camera of the view that built
  // them.
  'hair',
  // The key the view's own states are kept under (`./viewKey.ts`).
  'viewKey',
  // The change of the guides it last drew: another view drawing them never holds this one on it.
  'guideRevision',
  // The canvas the view presents into: the main view's, or one of its own (`./persistentView.ts`).
  'presenter',
] as const satisfies readonly (keyof WebgpuGpuState)[]
export const VIEW_VIS_KEYS = [
  'visTexture',
  'visView',
  'gpuRaster',
] as const satisfies readonly (keyof WebgpuVisState)[]

/** A view's GPU timer and what its samples said last (`../../prepare/timing.ts`). */
export const VIEW_TIMING_KEYS = [
  'gpuTiming',
  'lastGpuPassMs',
  'lastGpuFrameMs',
  'lastGpuHostGapMs',
  'lastGpuIdleMs',
] as const satisfies readonly (keyof WebgpuTimingState)[]

type RunKey = (typeof VIEW_RUN_KEYS)[number]
type GpuKey = (typeof VIEW_GPU_KEYS)[number]
type VisKey = (typeof VIEW_VIS_KEYS)[number]
type TimingKey = (typeof VIEW_TIMING_KEYS)[number]

/** One view's record: while it is drawn its state lives in the runtime groups, and its record
 *  holds it again as soon as another view is drawn. */
export interface WebgpuView {
  /** The main view's is the host's own array, which a resize writes; while another view is drawn
   *  the host keeps writing it here, never into the drawn view's. */
  viewport: [number, number]
  /** The engine camera frame entry writes (`rt.run.gate.cam`). */
  cam: EngineCamera
  /** Its held-frame witness, and its Hi-Z pyramid, while another view is drawn: the gate and the
   *  shared Hi-Z programs hold the drawn view's (`./viewSwitch.ts`). */
  hold?: ViewHold
  hiz?: HizPyramid
  /** Where a persistent view presents on the canvas (`./persistentView.ts`), and the main view
   *  placed at a rectangle of its own (`placeMainView`, `world.viewport`); a capture has none. */
  rect?: PresentRect
  /** The rectangle of the main view's canvas a view placed there fills, its image at `rect` inside
   *  it and the rest black bars: its camera keeps its own shape (`Camera.constrainAspectRatio`);
   *  none, the view fills `rect` alone. */
  frame?: PresentRect
  /** A view the page drew on a canvas of its own (`world.addView({ canvas })`): placed at `rect` of
   *  it — its camera keeping its own shape —, it clears the rest, as the main view does. */
  ownsCanvas?: boolean
  /** The context its last image read its settings in: the session's, or its camera's post-process
   *  over it (`../../render/cameraPost.ts`); another breaks its held image. */
  postContext?: object
  /** The grade and the display curve's rank its last lit image was drawn with
   *  (`../../../post/finish/toneFrame.ts`): a tone table another view baked since leaves the image
   *  it holds as it was. */
  toneDrawn?: { values: ColorGradingValues; rank: number }
  /** What a cache kept per view keys it by — its suns' shadow clipmaps among them
   *  (`../../../modules/shadows/pagedShadow/cacheManager.ts`): a persistent view's own; the main view and a capture, which
   *  draws from the main view's, share `''`. */
  readonly id: string
  /** What the view is to the engine (`VIEW_ROLE`), set where it is made, and its place among the
   *  views of its role, the index the world draws it at (`ViewFrameMetrics.index`; 0 the main
   *  view, -1 a view drawn aside): what `world.diagnostic.why` records it by. */
  readonly role: number
  index: number
  run: Pick<WebgpuRunState, RunKey>
  gpu: Pick<WebgpuGpuState, GpuKey>
  vis: Pick<WebgpuVisState, VisKey>
  timing: Pick<WebgpuTimingState, TimingKey>
  /** Its viewport's size as a key (`renderScale.ts`, `viewKey`), made when it changes. */
  sizeKey?: { width: number; height: number; text: string }
  /** The size last asked, when it moved there, and whether the last frame asked moved it
   *  (`../../prepare/displayMoving.ts`). */
  displayMove?: { size: number[]; at: number; again: boolean }
  /** The scale it is drawn at, never traded: the main view's is the world's controller
   *  (`WebgpuViews.main`); the drawn view's is read through `views.active.scale`. */
  scale: ViewScale
  /** What the view turns off or forces in its passes (`./viewOverrides.ts`): a capture's, else
   *  none; read through `views.active.overrides`, never traded with the groups. */
  overrides: ViewOverrides
  /** The differences the view publishes its cut by (`../../../geometry/cut/adoption/publication.ts`): the main view's
   *  are the publication's own, another view's are made at its first cut and emptied when it is
   *  released. */
  cut?: ViewCut
  /** A persistent view's draws: the main images between its last two (`every`), the main image
   *  it was last drawn beside (`drawnBeside`) — its share of the frame's budget
   *  (`../../prepare/timing.ts`) —, and its last image's metrics (`./persistentView.ts`). */
  every?: number
  drawnBeside?: number
  /** Whether its host draws it at its turn till it is removed (`WebgpuViewOptions.scheduled`), and the main image since which its
   *  asks have no image to show (`./viewAsked.ts`). */
  scheduled?: boolean
  emptySince?: number
  metrics?: ViewFrameMetrics
  /** Whether the view draws nothing for now (a planar reflection not seen): it stays among the
   *  persistent views, so every sweep over them still reaches its state, but its cut, its stale
   *  time and its origin count for no one (its targets are held, and funded). */
  parked?: boolean
}

/** The cut a view asks for and the one it draws, published by differences into the shared sets,
 *  and the readback it last adopted, whose requests admission ranks. */
export interface ViewCut {
  asked: CutDelta
  drawn: CutDelta
  adopted?: GpuCut
}

/** The runtime's views: the one it opened on, the one its groups hold now, and those drawn beside
 *  the main one every frame. */
export interface WebgpuViews {
  /** Its scale is the world's controller: the render scale the page asked, its cadence and the
   *  budget every view's GPU time is fitted to. */
  main: WebgpuView & { scale: ScaleControl }
  active: WebgpuView
  /** Each made as it joins the list: none twice, and never `main`. */
  persistent: WebgpuView[]
  /** The main view's images so far: the clock a persistent view's share is counted on. */
  mainImages: number
}

function pick<T, K extends keyof T>(from: T, keys: readonly K[]) {
  const picked = {} as Pick<T, K>
  for (const key of keys) picked[key] = from[key]
  return picked
}

/** The views made with an identity of their own so far. */
let ownViews = 0

/** How a view is made (`createWebgpuView`): `role`, what it is to the engine (`VIEW_ROLE`);
 *  `scale`, the display's by default; `own`, it keeps its per-view caches under an identity of its
 *  own (`WebgpuView.id`), else the main view's; `overrides`, what its passes turn off or force,
 *  none by default. */
interface WebgpuViewMaking {
  role: number
  scale?: ViewScale
  own?: boolean
  overrides?: ViewOverrides
}

/** A view's share of the timing group (`VIEW_TIMING_KEYS`), no timer and nothing sampled yet: the
 *  record of the frame's time, its windows and the cadence are the session's, never a view's. */
const viewTiming = (): WebgpuView['timing'] => ({
  gpuTiming: undefined,
  lastGpuPassMs: null,
  lastGpuFrameMs: null,
  lastGpuHostGapMs: null,
  lastGpuIdleMs: null,
})

/** A view of `width × height` that has drawn nothing yet: no targets, no history, no temporal
 *  pass, no timer, no canvas of its own — a view drawn without accumulation, as a capture is —,
 *  made as `making` says. */
export function createWebgpuView(
  width: number,
  height: number,
  {
    role,
    scale = createViewScale(1, { wanted: () => 1 }),
    own = false,
    overrides = NO_OVERRIDES,
  }: WebgpuViewMaking,
): WebgpuView {
  const viewport: [number, number] = [width, height]
  const gpu = pick(createWebgpuGpuState(viewport), VIEW_GPU_KEYS)
  gpu.temporalLevel = 'off'
  return {
    id: own ? `view${++ownViews}` : '',
    role,
    index: -1,
    viewport,
    cam: createEngineCamera(),
    run: pick(createWebgpuRunState(), VIEW_RUN_KEYS),
    gpu,
    vis: pick(createWebgpuVisState(), VIEW_VIS_KEYS),
    timing: viewTiming(),
    scale,
    overrides,
  }
}

/** The main view: its state is the runtime's own, held there from construction. */
export function createWebgpuViews(
  rt: Pick<WebgpuPagesRuntime, 'run' | 'gpu' | 'vis' | 'setup' | 'timing'>,
  scale: ScaleControl,
) {
  const main: WebgpuViews['main'] = {
    id: '',
    role: VIEW_ROLE.main,
    index: 0,
    viewport: rt.setup.viewport,
    cam: rt.run.gate.cam,
    run: pick(rt.run, VIEW_RUN_KEYS),
    gpu: pick(rt.gpu, VIEW_GPU_KEYS),
    vis: pick(rt.vis, VIEW_VIS_KEYS),
    timing: pick(rt.timing, VIEW_TIMING_KEYS),
    scale,
    overrides: NO_OVERRIDES,
  }
  return { main, active: main, persistent: [], mainImages: 0 } satisfies WebgpuViews
}

/** The runtime groups a view holds a share of. */
type ViewGroup = 'run' | 'gpu' | 'vis' | 'timing'

/** `view`'s share of runtime group `group`, wherever it is held now: the runtime's while it is
 *  drawn. */
export const viewGroup = <G extends ViewGroup>(
  rt: Pick<WebgpuPagesRuntime, G | 'views'>,
  view: WebgpuView,
  group: G,
): WebgpuView[G] =>
  // The runtime's group holds every key of the view's share.
  rt.views.active === view ? (rt[group] as WebgpuView[G]) : view[group]

/** `view`'s share of the GPU group (`viewGroup`). */
export const viewGpu = (rt: Pick<WebgpuPagesRuntime, 'gpu' | 'views'>, view: WebgpuView) =>
  viewGroup(rt, view, 'gpu')

/** `release` run once on every view of `rt`, each by its share of runtime group `group` — the GPU
 *  group by default (`viewGpu`), the visibility group for what a view's raster holds —: the one
 *  drawn, by the runtime's own share, then the main one and each drawn beside it, by theirs where
 *  they are not the one drawn — what a module's stop gives back of a session. Whether one of them
 *  held something. */
export function releaseEveryView<G extends ViewGroup = 'gpu'>(
  rt: Pick<WebgpuPagesRuntime, NoInfer<G> | 'views'>,
  release: (share: NoInfer<WebgpuView[G]>) => boolean,
  group: G = 'gpu' as G,
) {
  const { active, main, persistent } = rt.views
  // The runtime's group holds every key of the view's share.
  let held = release((rt as Pick<WebgpuPagesRuntime, G>)[group] as WebgpuView[G])
  if (main !== active) held = release(main[group]) || held
  for (const view of persistent) if (view !== active) held = release(view[group]) || held
  return held
}

/** The main view's share of the GPU group: a session-wide pass such as temporal antialiasing is
 *  rigged for the main view, never for a capture drawn aside. */
export const mainViewGpu = (rt: Pick<WebgpuPagesRuntime, 'gpu' | 'views'>) =>
  viewGpu(rt, rt.views.main)

/** Breaks the held frame of `view`, the drawn view or one drawn aside, for `cause` (`CAUSE`): its
 *  next draw is not held. The drawn view's goes through the gate's view revision; a view aside
 *  holds its own (`useViewHold`), which the gate moves all the same (`breakView`). The scene's
 *  boxes and culls and the view's image history stand. */
export function breakHeldFrame(
  rt: Pick<WebgpuPagesRuntime, 'run' | 'views'>,
  view: WebgpuView,
  cause: number,
) {
  if (view === rt.views.active) rt.run.gate.breakView(cause)
  else if (view.hold) rt.run.gate.breakView(cause, view.hold)
}

/** After a view drawn aside rendered, `drawnBecause` the reason it drew by: breaks the main view's hold for `cause` when that view drew an image
 *  for a reason of its own (not one held, nor one it waited for, nor one drawn again only because a measurement forces the draws,
 *  `DRAWN_FORCED`: the image its own hold holds), which the main view composites (a mirror). Whether it did. */
export function breakMainHeld(
  rt: Pick<WebgpuPagesRuntime, 'run' | 'views'>,
  cause: number,
  drawnBecause: string | null | undefined,
) {
  if (rt.run.frameHeld || rt.run.heldEmpty || drawnBecause === DRAWN_FORCED) return false
  breakHeldFrame(rt, rt.views.main, cause)
  return true
}

/** The drawn view's image is out of date for `cause`: the main view's by the shared resource
 *  revision, as before any other view existed; another view's by its own hold alone, the main one
 *  kept. */
export function drawnViewChanged(rt: Pick<WebgpuPagesRuntime, 'run' | 'views'>, cause: number) {
  if (rt.views.active === rt.views.main) rt.run.gate.resourcesChanged(cause)
  else rt.run.gate.breakView(cause)
}
