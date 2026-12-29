import { lightTransportEpoch } from '../../frame/backend/state/lights.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { DISTANCE_FIELD_UNITS_PER_METRE as CM } from '../../../../sdk-core/src/contracts/distanceFieldAbi.ts'
import {
  WORLD_FIELD_RULES,
  type WorldFieldSettings,
} from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import {
  resolveSettingsStamped,
  settingsRecord,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  readSurfaceAtlasSetting,
  SURFACE_ATLAS_RULES,
  type SurfaceAtlasSettings,
} from '../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import { resolveSurfaceAtlasSettings } from '../../../../sdk-core/src/lighting/surfaceAtlas/levelSettings.ts'
import type { SurfaceAtlasFrameMetrics } from '../../../../sdk-core/src/contracts/surfaceAtlasMetrics.ts'
import { clipmapExtent, numClipmaps } from '../../../../sdk-core/src/lighting/worldField.ts'
import {
  atlasPages,
  captureAtlasPages,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/pageAllocator.ts'
import {
  imprintLimits,
  PAGE_SIZE,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/imprintResolution.ts'
import {
  imprintPageView,
  type ImprintView,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/imprintViews.ts'
import type { CapturePage } from '../../../../sdk-core/src/lighting/surfaceAtlas/captures.ts'
import {
  addStreamingViewOrigins,
  createViewOriginHold,
  maxCapturesPerFrame,
  viewOriginOf,
  type ViewOriginHold,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/requests.ts'
import { confirmPages } from '../../../../sdk-core/src/lighting/surfaceAtlas/virtualSurface.ts'
import { updateSurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/update.ts'
import {
  createSurfaceAtlas,
  type SurfaceAtlas,
} from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { SURFACE_ATLAS_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { budgetRefused } from '../../gpu/core/deviceLedger.ts'
import { LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { storedLightExposureOf } from '../../post/exposure/frame.ts'
import { createNoFieldRead } from '../distanceField/view.ts'
import { imprintRootVisible } from '../distanceField/objectTable.ts'
import { hardwareRayTracing } from '../rays/hardwareRayTracing.ts'
import { hasRayTracing } from '../rays/sceneTrace/runtimeRays.ts'
import { castsSceneRays } from '../../../../sdk-core/src/contracts/reflectionResolve.ts'
import { viewProbeSettingsOf } from '../bounce/screen/settingsOf.ts'
import { createHitImprints } from '../reflections/hitImprints.ts'
import { takeImprintRowsShort } from './capture/imprintRowCount.ts'
import { takeImprintAsks } from './capture/imprintRequests.ts'
import { ensureSurfaceAtlases, type SurfaceAtlases } from './atlases.ts'
import { surfaceAtlasLightOf, surfaceAtlasLightWanted } from './light.ts'
import { periodicResetDue } from './periodicReset.ts'
import { imprintsOwed, closeImage, metricsOf } from './closeImage.ts'
import { imprintShadingBytes, createImprintShading, type ImprintShading } from './capture/shade.ts'
import type { ImprintRaster } from './capture/raster.ts'
import { texturesLanded, texturesPending } from './capture/objectTextures.ts'
import { MOST_VIEWS, imprintRasterBytes, createImprintRaster } from './capture/imprintRaster.ts'
import { atlasCompression } from './compress.ts'
import { createCaptureKernels, type CaptureKernels, type CaptureSettings } from './copy.ts'
import { createAtlasViewer, type AtlasViewer } from './debug.ts'
import { ATLAS_VIEWS } from './debugWgsl.ts'
import { createSurfaceFeedback, type SurfaceFeedback } from './feedbackBuffer.ts'
import { createGpuDrivenUpdate, type GpuDrivenUpdate } from './gpuDriven.ts'
import {
  askLightingKernels,
  disposeSurfaceLighting,
  restartLighting,
  type SurfaceLightingState,
} from './lighting/surfaceLighting.ts'
import { placementChannelsOf } from '../../geometry/dag/info/placementInfoLayout.ts'
import {
  cacheRootsOf,
  createImprintPlacements,
  type ImprintPlacements,
  type ImprintRoot,
} from './placements.ts'
import { createLandingFollow } from './landingFollow.ts'
import { createPageReads } from './pageReads.ts'
import { SQRT3 } from '../../../../math/src/constants.ts'
import type { SurfaceHitReads } from './hitWgsl.ts'
import { createSurfaceTables, type SurfaceTables } from './tables.ts'
import { landedSoFar, surfacesChanged } from './surfacesChanged.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { surfaceAtlasViewsAsked } from '../../modules/instruments/engine.ts'
import { waterFrontOf } from '../../modules/water/engine.ts'

/**
 * THE SURFACE ATLAS IN THE FRAME. A session whose cache carries the meshes' imprints
 * (`EngineContext.meshImprints`) holds the cache's state once something asks for it: a diagnostic view of
 * the atlas (`surface-atlas-…`), or a pass that reads it (`demandSurfaceAtlas`, once an image, before
 * the image's lighting). Nothing is made, and nothing run, for a scene nobody reads the cache of.
 *
 * Each image of the main view, in the order of the passes: the placements follow the cut's roots
 * (`placements.ts`); the atlases are made at the size the settings ask, where the device's budget leaves
 * room (`atlases.ts`); the cache updates for the camera — which placements have mesh imprints, which
 * pages of which imprints are captured —; the pages that copy another imprint's texels are filled, and the
 * light each captured page's imprint held is carried into the capture atlas, from the tables as they were
 * (`copy.ts`, its resample stage); what the update changed then goes to the GPU's tables (`tables.ts`);
 * the pages it captures are drawn by the raster of the imprints' views (`capture/imprintRaster.ts`) — every
 * page of the image, up to the captures an image is budgeted —, shaded (`capture/shade.ts`), resolved
 * to the imprints' encodings, copied into the atlas and given the light they start with (`copy.ts`), in one
 * compute pass; a compressed atlas has its blocks copied in after it (`compress.ts`). A page the image did not
 * draw stays pending (`Page.pending`): a read finds none there and goes on to the page above, and the
 * page is asked again. The cache makes no mesh imprints' page until the raster can draw the placement.
 *
 * The update clock (`advanceFrame`) advances at the end of the update, once an image; the lighting of the
 * imprints' texels (`lighting/frame.ts`) follows in the image's lighting, after the lights are in their buffer, and reads it.
 *
 * The feedback of the rays that read the imprints (`feedbackBuffer.ts`) comes back a few images late and is
 * given to the update (`UpdateView.feedback`), which asks the finer pages the rays would have read.
 */

/** What the frame keeps of the surface atlas. */
export interface SurfaceAtlasFrameState {
  /** The cache, and the placements that feed it: made again when the cache is released. */
  cache: SurfaceAtlas
  placements: ImprintPlacements
  /** What the placements are made of. */
  readonly source: Pick<EngineContext, 'meshImprints'>
  readonly settings: SurfaceAtlasSettings
  readonly tables: SurfaceTables
  /** The feedback of the rays that read the imprints: their buffer, its compaction, its read-back (`feedbackBuffer.ts`). */
  readonly feedback: SurfaceFeedback
  /** The GPU's update of the scene, made when `surfaceAtlasGpuDrivenUpdate` first asks for it (`gpuDriven.ts`). */
  gpuDriven?: GpuDrivenUpdate
  /** Whether the imprints follow the texture tiles this image. */
  landings: ReturnType<typeof createLandingFollow>
  /** What each page read at its capture: the pages what landed owes a capture to (`pageReads.ts`). Made again with the cache. */
  reads: ReturnType<typeof createPageReads>
  /** The gate's view revision at the last image, which tells whether it moved (`imprintsChanged`). */
  viewAt: number
  /** What the rays that read the cache bind of it: its tables, layers, the field's object grid and the table of instances (`surfaceHitReads`). */
  readonly hit: ReturnType<typeof createHitImprints>
  atlases?: SurfaceAtlases
  shading?: ImprintShading
  kernels?: CaptureKernels
  viewer?: AtlasViewer
  /** The raster of the imprints' views. */
  readonly raster: ImprintRaster
  /** Whether a pass asked for the cache for the image to come (`demandSurfaceAtlas`). */
  demanded: boolean
  /** Whether the last image left requests unserved: the frame is not held while it has. */
  busy: boolean
  /** The update frame what every imprint draws last changed at (a capture drawn short of its rows), -1 before it did: the pages older than it owe a capture (`imprintsOwed`). */
  imprintsOwedAt: number
  /** The last image's account, none while the cache is not made. */
  metrics: SurfaceAtlasFrameMetrics | null
  /** Why the cache is off, none while it runs. */
  why: string | null
  /** Why the atlas does not keep its albedo, normal and emission in blocks, none while it does. */
  compressionWhy: string | null
  /** Whether the memory budget refused the capture's surfaces: they are not asked again until the atlases are made again. */
  refused: boolean
  readonly pass: LazyComputePass
  /** The settings of the world field, which say how far the imprints are kept. */
  readonly field: WorldFieldSettings
  /** Where the main view's origin was left when it stopped following the eye (`surfaceAtlasUpdateViewOrigin`). */
  readonly originHold: ViewOriginHold
  /** Whether this image updated the cache: the lighting (`lighting/frame.ts`) follows it. */
  updated: boolean
  /** Whether `surfaceAtlasReset` and `surfaceAtlasForceEvictHiResPages` were on in the last image: each acts once when it is turned on. */
  resetHeld: boolean
  evictHeld: boolean
  /** The lighting's own state (`lighting/surfaceLighting.ts`), made as the atlases are, which
   *  asks its kernels (`askLightingKernels`). */
  lighting?: SurfaceLightingState
}

/** The eyes the image keeps the imprints for: the main view's, then those of the streaming views; each slot is reused. */
const eye: [number, number, number] = [0, 0, 0]
const origin: [number, number, number] = [0, 0, 0]
const NO_OFFSET: readonly [number, number, number] = [0, 0, 0]
const origins: [number, number, number][] = [origin]
const streamingOrigins: [number, number, number][] = []
const streamingSlots: [number, number, number][] = []
/** The camera of the streaming view whose eye the image kept, if any: the second view the lighting's priority is measured from. */
const kept = frameRecord({ view: undefined as EngineCamera | undefined })
/** The views of the pages an image draws and the pages it drew, refilled by each image that captures. */
const imprintViews: ImprintView[] = frameRecord([])
const drawnPages: CapturePage[] = frameRecord([])
/** The page-table indices an image confirms, reused. */
const confirmed: number[] = []

function createState(rt: WebgpuPagesRuntime, device: GPUDevice): SurfaceAtlasFrameState {
  const settings = resolveSurfaceAtlasSettings(
    rt.context,
    viewProbeSettingsOf(rt).level,
    settingsRecord(SURFACE_ATLAS_RULES),
  )
  const cache = createSurfaceAtlas(settings)
  return {
    raster: createImprintRaster(
      rt,
      device,
      (placement) => rt.surfaceAtlas?.placements.ranksOf(placement, cacheRootsOf(rt)) ?? [],
    ),
    cache,
    placements: createImprintPlacements(rt.context.meshImprints ?? []),
    source: rt.context,
    settings,
    tables: createSurfaceTables(device),
    // A reference's first capture begins as each one after it does (`restartSurfaceAtlas`).
    landings: createLandingFollow(rt.context.reference ? landedSoFar(rt) : 0),
    reads: createPageReads(cache),
    viewAt: -1,
    feedback: createSurfaceFeedback(device, !!rt.context.reference),
    hit: createHitImprints(device),
    demanded: false,
    busy: false,
    imprintsOwedAt: -1,
    metrics: null,
    why: null,
    compressionWhy: null,
    refused: false,
    pass: new LazyComputePass(SURFACE_ATLAS_PASS),
    field: settingsRecord(WORLD_FIELD_RULES),
    originHold: createViewOriginHold(),
    updated: false,
    resetHeld: false,
    evictHeld: false,
  }
}

/** What each list of roots held, as it was last read: its length, the layout's `ranksEpoch` then (a compaction of the ranks
 *  moves it), and whether a run-time primitive was among them. */
const runtimeRootsHeld = new WeakMap<object, { length: number; index: number; any: boolean }>()

/** Whether the cut holds a primitive a world cut at run time, whose imprints the cache makes from its box (`runtimeMeshImprints`). */
function holdsRuntimeImprints(rt: WebgpuPagesRuntime) {
  if (!readSurfaceAtlasSetting(rt, 'runtimeMeshImprints')) return false
  const roots = cacheRootsOf(rt) as readonly ImprintRoot[]
  const index = rt.layout.ranksEpoch
  let held = runtimeRootsHeld.get(roots)
  if (!held || held.length !== roots.length || held.index !== index) {
    held = {
      length: roots.length,
      index,
      any: roots.some((root) => root.runtime && root.localBox),
    }
    runtimeRootsHeld.set(roots, held)
  }
  return held.any
}

/** Whether the session's cache carries imprints — a compiled mesh's or a run-time primitive's —: what its
 *  state is made for (`stateOf`), and what the programs it shades with are asked ahead for. */
export const sceneHoldsImprints = (rt: WebgpuPagesRuntime) =>
  !!rt.context.meshImprints?.length || holdsRuntimeImprints(rt)

/** The state of `rt`, made at the first image that asks for the cache, none for a session whose cache
 *  carries no imprints (`sceneHoldsImprints`). */
function stateOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  if (rt.surfaceAtlas) return rt.surfaceAtlas
  if (!sceneHoldsImprints(rt)) return undefined
  return (rt.surfaceAtlas = createState(rt, device))
}

/** The state of `rt` as it stands, or made where the device is: what a call that is not the cache's own
 *  image asks. */
const stateOfSession = (rt: WebgpuPagesRuntime) =>
  rt.surfaceAtlas ?? (rt.gpu.device ? stateOf(rt, rt.gpu.device) : undefined)

/** What an image that captured nothing reports. */
const NO_WORK = { captured: 0, copied: 0, refreshed: 0, waiting: 0 } as const

/** The atlas view the diagnostic mode `mode` shows, by its code in `ATLAS_VIEWS`; none for any other. */
const atlasViewOf = (mode: string): number | undefined =>
  (ATLAS_VIEWS as Record<string, number | undefined>)[mode]

/** Whether the surface atlas runs (`surfaceAtlasOn`): off, no pass asks it, nothing of it is made,
 *  captured nor lit, and what it held is given back at its next encode (`encodeSurfaceAtlas`). */
export const atlasOn = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  readSurfaceAtlasSetting(rt, 'surfaceAtlasOn')

/** Asks for the surface atlas for the image to come: a pass that reads it calls it each image, before
 *  the surface atlas's own encode. A session with no imprints in its cache makes none, nor one whose
 *  surface atlas is off (`atlasOn`). */
export function demandSurfaceAtlas(rt: WebgpuPagesRuntime) {
  if (!atlasOn(rt)) return
  const state = stateOfSession(rt)
  if (state) state.demanded = true
}

/** What a ray that reads the cache binds where the session holds none: the stand-ins of a hit and the reads of a field it does not have. */
const hitStandIns = oncePerSharedDevice((device: GPUDevice) => ({
  hit: createHitImprints(device),
  field: createNoFieldRead(device),
}))

/**
 * What a pass whose rays read the cache's light at their hits binds (`lighting/surfaceAtlas/hitWgsl.ts`): the global field they are
 * marched through and the cache's tables and layers with the field's object grid, one set a session — the cache's own, the stand-ins
 * of a hit where the cache is not made, is made in another format than `light` — the format the pass's programs read the final light in, the cache's own
 * by default — or the session has no imprints, the reads of an empty field where the scene has none.
 */
export function surfaceHitReads(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  into?: SurfaceHitReads,
  light = surfaceAtlasLightOf(rt, device),
): SurfaceHitReads {
  const field = surfaceFieldOf(rt, device)
  const hit = surfaceHitOf(rt, device, light)
  if (!into) return { field, hit }
  into.field = field
  into.hit = hit
  return into
}

/** The global field a pass's rays are marched through (`surfaceHitReads`' `field`), the reads of an
 *  empty field where the scene has none: read alone, no record made. */
export const surfaceFieldOf = (
  rt: Pick<WebgpuPagesRuntime, 'distanceFields'>,
  device: GPUDevice,
): SurfaceHitReads['field'] => rt.distanceFields?.scene ?? hitStandIns(device).field

/** The cache's tables and layers a pass's rays read at their hits in the format `light`
 *  (`surfaceHitReads`' `hit`), the stand-ins of a hit where the cache is not made: read alone, no
 *  record made. */
export const surfaceHitOf = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  light = surfaceAtlasLightOf(rt, device),
): SurfaceHitReads['hit'] => (rt.surfaceAtlas?.hit ?? hitStandIns(device).hit).resources(rt, light)

/** Whether the cache is asked and not made yet: turned on again, its atlases given back while it was
 *  off; none the budget refused (`refused`, `why`). */
const awaited = (state: SurfaceAtlasFrameState) =>
  state.demanded && !state.atlases && !state.refused && state.why === null

/** The atlas view that reads the cache's clock (`ATLAS_VIEWS`): the age of a page, which an image advances. */
const CLOCKED_ATLAS_VIEW = ATLAS_VIEWS['surface-atlas-age']

/** Whether the cache has work left, is awaited (`awaited`), or the atlas view shown reads its clock: a frame that
 *  is still is not held. The age of a page follows the cache's own clock, which an image advances; the other atlas
 *  views show what the atlas holds, which only the cache's work changes, and an idle cache shown in one is held. */
export const surfaceAtlasBusy = (
  rt: Pick<WebgpuPagesRuntime, 'surfaceAtlas' | 'run' | 'context'>,
) => {
  const state = rt.surfaceAtlas
  return (
    (!!state && (state.busy || awaited(state) || surfaceAtlasViewsAsked(rt, state.settings))) ||
    atlasViewOf(rt.run.diagnostic) === CLOCKED_ATLAS_VIEW
  )
}

/** What keeps the cache busy, term by term (`closeImage`, `updateImage`), for a trace: the capture's programs, the requests the last
 *  image left (mesh imprints to add, locked imprints to update, high-resolution pages to add), the imprints' asks and what they are owed, the pages it asked again, and the diagnostic
 *  view of an atlas. None without a cache. */
export function surfaceAtlasWhy(rt: Pick<WebgpuPagesRuntime, 'surfaceAtlas' | 'run' | 'lights'>) {
  const state = rt.surfaceAtlas
  if (!state) return undefined
  const { meshImprintsToAdd, lockedImprintsToUpdate, hiResPagesToAdd } = state.cache.stats
  return {
    busy: state.busy,
    imprintsAsking: state.raster.asking(),
    imprintsOwed: imprintsOwed(state),
    capturePrograms: !!state.shading?.ready && !!state.kernels?.ready,
    refused: state.refused,
    meshImprintsToAdd,
    lockedImprintsToUpdate,
    hiResPagesToAdd,
    waiting: state.metrics?.waiting ?? null,
    landingsWaiting: state.landings.waiting,
    // The lighting's own hold (`lighting/frame.ts`: `busy` while the light reaches the pages): the images it still settles for, restarted by
    // every image that captured or copied a page and by a new transport epoch, and what the last image captured and copied.
    lightingSettle: state.lighting?.settle ?? null,
    // The light table's epochs: the lighting settles again when `transportEpoch` moves (`surfaceLighting.ts` `uploadParams`).
    transportEpoch: lightTransportEpoch(rt.lights),
    lightEpoch: rt.lights.store.epoch,
    captured: state.metrics?.captured ?? null,
    copied: state.metrics?.copied ?? null,
    // What gates the image's lighting (`lighting/frame.ts`, `encodeLighting`): the cache updated and asked this image, the lighting's own
    // resources and programs, the cache's tables and pages, and the reason the cache or the lighting gave for lighting nothing.
    updated: state.updated,
    demanded: state.demanded,
    lightingResources: !!state.lighting?.resources,
    lightingProgramsReady:
      !!state.lighting?.shaped?.cull.ready && !!state.lighting.shaped.combine.ready,
    tables: !!state.tables.buffer,
    pages: state.cache.pages.length,
    why: state.lighting?.why ?? state.why,
    atlasView: atlasViewOf(rt.run.diagnostic) !== undefined,
  }
}

/** The settings of the world field the cache's sizes follow: the scene's, or the options' where it has none, read
 *  again only after a write (`resolveSettingsStamped`): an image asks them five times. */
export const fieldSettingsOf = (rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) =>
  rt.distanceFields?.settings ?? resolveSettingsStamped(WORLD_FIELD_RULES, rt.context, state.field)

/** @internal The distance the imprints are kept to, in centimetres: as far as a reflected ray can meet a surface, at least the half side of the world field's outermost clipmap, as a ray that meets a surface with no imprint answers black. A ray marched through the field ends at that
 *  clipmap's box, whose corner is the farthest it meets one; a mirror ray through the scene's triangles — the scene has acceleration structures
 *  and the reflections cast them (`castsSceneRays`) — goes its whole length, the culled objects met as the others
 *  (`ST_MEET_CULLED`); the other rays through the triangles, which do not meet the culled objects, as far as the culling radius where they
 *  are culled (`atlasTraceCulling` over 0, `atlasTraceCullingRadius`). The field's view distance where it makes no clipmap. */
export function reachOf(rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) {
  // Read from the view's reflection's one reader of its settings, as its trace reads them.
  const reflections = rt.gpu.reflection?.settings(rt.context, waterFrontOf(rt))
  const longestRay = (reflections?.traceDistance ?? 0) * CM
  const scene = hasRayTracing(rt)
  const traced = scene && reflections && castsSceneRays(reflections) ? longestRay : 0
  // The other rays through the triangles meet nothing past the culling radius, where it culls.
  const culled =
    scene && state.settings.atlasTraceCulling > 0 ? state.settings.atlasTraceCullingRadius : 0
  const settings = fieldSettingsOf(rt, state)
  const clipmaps = numClipmaps(settings)
  if (clipmaps === 0) return Math.max(traced, culled, settings.worldFieldViewDistance)
  const extent = clipmapExtent(settings, clipmaps - 1)
  const marched = reflections?.marchesField ? Math.min(longestRay, extent * SQRT3) : 0
  return Math.max(extent, marched, traced, culled)
}

/** How far from an eye the cache keeps imprints, centimetres: its reach and the capture's margin past it. */
export const imprintsKeptTo = (rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) =>
  reachOf(rt, state) + state.settings.surfaceAtlasImprintCaptureMargin

/** How far from an eye along an axis a ray through the fields can meet a surface the imprints light, centimetres: the half side of the outermost clipmap's box, no farther
 *  than the cache keeps imprints; none without a clipmap. */
export function litFieldReach(rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) {
  const settings = fieldSettingsOf(rt, state)
  const clipmaps = numClipmaps(settings)
  return clipmaps === 0 || !rt.gpu.reflection?.settings(rt.context, waterFrontOf(rt)).marchesField
    ? 0
    : Math.min(clipmapExtent(settings, clipmaps - 1), imprintsKeptTo(rt, state))
}

/** The pages of `work` that cannot be served this image — the raster drew none of them — asked again. */
function askAgain(
  cache: SurfaceAtlas,
  pages: readonly CapturePage[],
  drawn: ReadonlySet<CapturePage>,
) {
  let waiting = 0
  for (const page of pages) {
    if (page.copyImprint >= 0 || drawn.has(page)) continue
    cache.recapture.add(cache.frame, page.page)
    waiting++
  }
  return waiting
}

/** The views a capture has room for, a page taking one for each primitive of its mesh, and the fewest an image holds: a low budget
 *  of captures still draws a mesh of many primitives whole. */
const VIEWS_A_CAPTURE = 4
const LEAST_VIEWS = 256

/** The views at most an image draws. */
const viewCapacity = (settings: SurfaceAtlasSettings) =>
  clamp(maxCapturesPerFrame(settings) * VIEWS_A_CAPTURE, LEAST_VIEWS, MOST_VIEWS)

/** What the capture's kernels run with in this image. */
const captureSettingsOf = (
  state: SurfaceAtlasFrameState,
  preExposure: number,
): CaptureSettings => ({
  dilate: state.settings.surfaceAtlasDilationMode === 2,
  resample: state.settings.surfaceAtlasResampleLighting,
  radiosity: state.settings.surfaceAtlasRadiosity,
  preExposure,
})

/** The resample stage of the capture over the pages of the image, which reads the imprints in `tables`
 *  (`CaptureKernels.resample`). */
function resample(
  encoder: GPUCommandEncoder,
  state: SurfaceAtlasFrameState,
  pages: readonly CapturePage[],
  tables: GPUBuffer,
  settings: CaptureSettings,
) {
  state.pass.begin(encoder)
  state.kernels!.resample(state.pass, pages, { atlases: state.atlases!, tables }, settings)
  state.pass.end()
}

/** The pages of `toDraw` drawn by the raster of the imprints' views, none where there are none. */
function drawImprints(
  encoder: GPUCommandEncoder,
  state: SurfaceAtlasFrameState,
  toDraw: readonly CapturePage[],
) {
  const { cache, raster } = state
  const atlases = state.atlases!
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each capture.
  for (let k = 0; k < toDraw.length; k++) {
    const page = toDraw[k]
    imprintViews[k] = imprintPageView(cache.imprints.at(page.imprint), page.uv, page.captureRect)
  }
  if (imprintViews.length !== toDraw.length) imprintViews.length = toDraw.length
  const targets = {
    side: atlases.captureSide,
    viewRows: atlases.viewRows,
    ids: atlases.capture.ids,
    depth: atlases.capture.depth,
    albedo: atlases.capture.albedo,
    normal: atlases.capture.normal,
    emissive: atlases.capture.emissive,
  }
  return toDraw.length ? raster.draw(encoder, targets, toDraw, imprintViews) : undefined
}

/** The pages drawn and the pages copied read from now on, whole or not: what a budget cut from a view is
 *  not drawn, and the page is not asked again for it. The pages copied and refreshed among them. */
function confirmDrawn(cache: SurfaceAtlas) {
  let copied = 0,
    refreshed = 0
  for (let k = 0; k < drawnPages.length; k++) {
    const page = drawnPages[k]
    confirmed[k] = page.page
    if (page.copyImprint >= 0) copied++
    if (page.refresh) refreshed++
  }
  if (confirmed.length !== drawnPages.length) confirmed.length = drawnPages.length
  confirmPages(cache, confirmed)
  return { copied, refreshed }
}

/** Captures the pages of the image: drawn, shaded, resolved, copied, and given the light they start with, the environment's of the scene's
 *  `lights` in it. The account of it. */
function capture(
  encoder: GPUCommandEncoder,
  state: SurfaceAtlasFrameState,
  pages: readonly CapturePage[],
  settings: CaptureSettings,
  lights: GPUBuffer,
) {
  // The image checked that the shading and the kernels are ready before it planned these pages (`updateImage`).
  const { cache } = state
  const atlases = state.atlases!,
    shading = state.shading!,
    kernels = state.kernels!
  const toDraw = pages.filter((page) => page.copyImprint < 0)
  const image = drawImprints(encoder, state, toDraw)
  state.pass.begin(encoder)
  // Every page of the image is shaded in one go: the shading places a texel by the view of its row.
  const shaded = new Set<CapturePage>()
  if (image && shading.shade(state.pass, image, atlases.capture.ids))
    for (const at of image.pages) shaded.add(toDraw[at]!)
  let drawn = 0
  for (let k = 0; k < pages.length; k++)
    if (pages[k].copyImprint >= 0 || shaded.has(pages[k])) drawnPages[drawn++] = pages[k]
  if (drawnPages.length !== drawn) drawnPages.length = drawn
  kernels.encode(
    state.pass,
    drawnPages,
    {
      atlases,
      tables: state.tables.buffer!,
      colours: shading.surfaces.stores()[0],
      words: shading.surfaces.stores()[1],
      lobes: shading.surfaces.lobesView,
      lights,
    },
    settings,
  )
  state.pass.end()
  kernels.copyBlocks(encoder, atlases)
  // A page mapped for a capture that was not made stays pending: nothing reads it, and it is asked again.
  const { copied, refreshed } = confirmDrawn(cache)
  return {
    captured: drawnPages.length - copied - refreshed,
    copied,
    refreshed,
    waiting: askAgain(cache, pages, shaded),
  }
}

/** The cache made again with nothing in it, and what follows it on the GPU: its tables, its rays' feedback. */
function forgetCache(state: SurfaceAtlasFrameState) {
  state.tables.dispose()
  state.feedback.reset()
  state.cache = createSurfaceAtlas(state.settings)
  state.reads = createPageReads(state.cache)
  state.placements.dispose()
  state.placements = createImprintPlacements(state.source.meshImprints ?? [])
  state.busy = false
  state.imprintsOwedAt = -1
}

/** The surface atlas of `rt` begun again as its first image finds it, its atlases and its kernels kept: no page captured, no light
 *  begun, every clock at its start (`restartLight`). */
export function restartSurfaceAtlas(rt: WebgpuPagesRuntime) {
  const state = rt.surfaceAtlas
  if (!state) return
  state.landings = createLandingFollow(landedSoFar(rt))
  if (!state.atlases) return
  state.gpuDriven?.reset()
  state.atlases.cleared = false
  forgetCache(state)
  if (state.lighting) restartLighting(state.lighting)
}

/** Gives back what the cache holds on the GPU, and its place in the scene: the next image that asks
 *  makes them again. */
function release(state: SurfaceAtlasFrameState) {
  disposeSurfaceLighting(state)
  state.viewer?.dispose()
  state.kernels?.dispose()
  state.shading?.dispose()
  state.raster.dispose()
  state.atlases?.dispose()
  state.gpuDriven?.dispose()
  state.gpuDriven = undefined
  state.viewer = state.kernels = state.shading = state.atlases = undefined
  forgetCache(state)
  state.refused = false
  state.metrics = null
  state.why = null
  state.compressionWhy = null
}

/** The GPU's side of the cache made for this image: the atlases at the size the settings ask — with
 *  what the capture shades into and draws with —, the capture's kernels and the lighting's. Where
 *  the budget leaves no room, the cache is off and says why. */
function ensureGpu(rt: WebgpuPagesRuntime, device: GPUDevice, state: SurfaceAtlasFrameState) {
  const pages = atlasPages(state.settings)
  const side = pages * PAGE_SIZE
  const captureSide = captureAtlasPages(state.settings, pages) * PAGE_SIZE
  const views = viewCapacity(state.settings)
  const extra = imprintShadingBytes(captureSide) + imprintRasterBytes(captureSide, views)
  const { compressed, why: compressionWhy } = atlasCompression(
    device,
    state.settings.surfaceAtlasCompress,
  )
  state.compressionWhy = compressionWhy
  const made = ensureSurfaceAtlases(
    state.atlases,
    device,
    side,
    captureSide,
    compressed,
    views,
    surfaceAtlasLightWanted(rt, device),
    extra,
  )
  if (!made.atlases) {
    state.atlases = undefined
    state.why = made.why ?? null
    return false
  }
  state.why = null
  const remade = made.atlases !== state.atlases
  state.atlases = made.atlases
  if (remade) {
    state.shading?.dispose()
    state.shading = undefined
    state.refused = false
    askLightingKernels(state, rt, device, state.settings, made.atlases)
  }
  // The kernels are for one kind of atlas and one format of its light: an atlas made the other kind brings new ones.
  if (
    state.kernels &&
    (state.kernels.compressed !== made.atlases.compressed ||
      state.kernels.light !== made.atlases.light)
  ) {
    state.kernels.dispose()
    state.kernels = undefined
  }
  if (!state.refused) {
    state.shading ??= createImprintShading(rt, device, captureSide)
    state.kernels ??= createCaptureKernels(device, made.atlases.compressed, made.atlases.light)
  }
  return true
}

/**
 * The surface atlas's update for this image of the main view, on `encoder`: the placements brought level
 * with the cut, the cache updated for `cam`, its tables written, the pages it captures drawn, shaded,
 * resolved and copied into the atlas. Nothing where nothing asks for the cache, nor while it is off
 * (`atlasOn`): what it held is then given back, and a cache never made is not made.
 */
export function encodeSurfaceAtlas(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  if (rt.views.active !== rt.views.main) return
  const on = atlasOn(rt)
  const state = on ? stateOf(rt, device) : rt.surfaceAtlas
  if (!state) return
  resolveSurfaceAtlasSettings(rt.context, viewProbeSettingsOf(rt).level, state.settings)
  const shown =
    atlasViewOf(rt.run.diagnostic) !== undefined || surfaceAtlasViewsAsked(rt, state.settings)
  if (!on || (!state.demanded && !shown)) {
    if (state.atlases) release(state)
    state.demanded = state.updated = false
    return
  }
  state.demanded = false
  state.updated = false
  try {
    updateImage(rt, device, encoder, cam, state)
  } catch (error) {
    // The memory budget leaves no room for the capture's surfaces: the cache goes on without a capture.
    if (!budgetRefused(error)) throw error
    state.shading?.dispose()
    state.shading = undefined
    state.refused = true
    state.why = 'the memory budget refused the surfaces of the capture'
    state.metrics = metricsOf(state, NO_WORK)
    state.busy = false
  }
}

/** The eyes of an image, centimetres: the main view's origin (the camera's eye moved ahead by the world field's velocity
 *  offset, held where it stopped while `surfaceAtlasUpdateViewOrigin` is off), then the eyes of the views drawn beside the main one
 *  that have drawn, which are streaming views: each kept only if it lies `surfaceAtlasViewOriginDistanceThreshold` or more from the eyes held, two at most
 *  (`addStreamingViewOrigins`). */
function eyesOf(rt: WebgpuPagesRuntime, cam: EngineCamera, state: SurfaceAtlasFrameState) {
  const { settings } = state
  const field = fieldSettingsOf(rt, state)
  for (let k = 0; k < 3; k++) eye[k] = cam.eye[k] * CM
  viewOriginOf(
    origin,
    eye,
    rt.distanceFields?.scene.field.cameraOffset ?? NO_OFFSET,
    state.originHold,
    settings.surfaceAtlasUpdateViewOrigin,
    numClipmaps(field) - 1,
    field,
  )
  origins.length = 1
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { persistent } = rt.views
  let streaming = 0
  for (let at = 0; at < persistent.length; at++) {
    const view = persistent[at]
    if (view.drawnBeside === undefined || view.parked) continue
    const slot = (streamingSlots[at] ??= [0, 0, 0])
    for (let k = 0; k < 3; k++) slot[k] = view.cam.eye[k] * CM
    streamingOrigins[streaming++] = slot
  }
  if (streamingOrigins.length !== streaming) streamingOrigins.length = streaming
  addStreamingViewOrigins(
    origins,
    streamingOrigins,
    settings.surfaceAtlasViewOriginDistanceThreshold,
  )
  kept.view = rt.views.persistent.find(
    (view, at) =>
      view.drawnBeside !== undefined && !view.parked && origins.includes(streamingSlots[at]!),
  )?.cam
  return origins
}

/** The streaming view the last image kept the imprints for, none when it kept only the main view's eye: what the lighting
 *  measures its pages' priority from beside the main view (`LightingImage.other`). */
export const keptStreamingView = () => kept.view

/** What the debugging settings ask of this image: the cache reset (a setting turned on, or an image that is a multiple of the period) and the forced eviction of the optional pages, each once as it is turned on. */
function debugRequests(rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) {
  const { surfaceAtlasReset, surfaceAtlasResetEveryNthFrame, surfaceAtlasForceEvictHiResPages } =
    state.settings
  const reset =
    (surfaceAtlasReset && !state.resetHeld) ||
    periodicResetDue(rt.run.frame, surfaceAtlasResetEveryNthFrame)
  const evictFinePages = surfaceAtlasForceEvictHiResPages && !state.evictHeld
  state.resetHeld = surfaceAtlasReset
  state.evictHeld = surfaceAtlasForceEvictHiResPages
  return { reset, evictFinePages }
}

/** The GPU's update of the scene while the setting asks for it, made on first use; given up, and to be written whole again, while it does not. */
function gpuDrivenOf(device: GPUDevice, state: SurfaceAtlasFrameState) {
  if (!state.settings.surfaceAtlasGpuDrivenUpdate) {
    state.gpuDriven?.reset()
    return undefined
  }
  return (state.gpuDriven ??= createGpuDrivenUpdate(device))
}

/** Whether what every imprint draws changed this image, so that every page is drawn again in the refresh's smaller batches: a capture was drawn short of
 *  its rows. What landed — a tile, a model's image copied where its tiles lie (`TileCounters.landed`), or a streaming page — is followed once the stream
 *  of them stops (`landingFollow.ts`), by the pages that read it alone (`pageReads.ts`): those whose capture asked the streaming for what it lacked, and
 *  those whose textures took tiles or a model's image since. Asks that find no room land nothing: the cache settles, and no page is drawn again for them. */
function imprintsChanged(rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) {
  const landed = landedSoFar(rt)
  const { view } = rt.run.gate.revisions
  const moving = view !== state.viewAt
  state.viewAt = view
  takeImprintAsks(rt.run, state.reads.asked)
  if (state.landings.settled(landed, moving))
    state.reads.owe((placement) => tilesLandedOf(rt, state, placement))
  const short = takeImprintRowsShort(rt.run)
  if (short) state.imprintsOwedAt = state.cache.frame
  return short
}

/** The tiles landed of the textures the roots of `placement` a capture draws wear (`texturesLanded`, `imprintRootVisible`): what its pages read of
 *  the textures. Its roots walked in place, no list of them made. */
function tilesLandedOf(rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState, placement: number) {
  const textures = rt.vis.textures
  if (!textures) return 0
  const roots = state.placements.rootsOf(placement),
    hardware = hardwareRayTracing()
  let landed = 0
  for (let at = 0; at < roots.length; at++)
    if (imprintRootVisible(roots[at]!, hardware))
      landed += texturesLanded(textures, rt.vis, roots[at]!.worn?.surface)
  return landed
}

/** The tiles landed of each placement an image drew a page of, reused (`readsCaptured`). */
const landedByPlacement = new Map<number, number>()

/** Each page the image drew read the tiles its placement's textures had landed (`PageReads.captured`); one it copied is owed a capture of
 *  its own (`PageReads.copied`). */
function readsCaptured(rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) {
  landedByPlacement.clear()
  for (const { page, placement, copyImprint } of drawnPages) {
    if (copyImprint >= 0) {
      state.reads.copied(page)
      continue
    }
    let landed = landedByPlacement.get(placement)
    if (landed === undefined)
      landedByPlacement.set(placement, (landed = tilesLandedOf(rt, state, placement)))
    state.reads.captured(page, landed)
  }
}

/** Brings the cache's placements level with the roots the distance fields' scene placed, the HLOD cells' stand-ins
 *  among them: one list for both, read as a whole again where its ranks name other roots (`ranksEpoch`, which a compaction
 *  of the ranks moves). */
function syncPlacements(rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) {
  const offsets = rt.vis.rootOffsets
  state.placements.sync(
    state.cache,
    cacheRootsOf(rt),
    rt.layout.ranksEpoch,
    (rank) => placementChannelsOf(offsets.rowOf(rank)?.bits ?? 0),
    state.settings.runtimeMeshImprints,
    offsets.channelsRevision(),
    rt.vis.materialTable.holds,
  )
}

/** Clears the atlases and the capture's blocks: every page lost its light, and the radiosity's probes with it. */
function clearAtlases(encoder: GPUCommandEncoder, state: SurfaceAtlasFrameState) {
  state.atlases!.clear(encoder)
  state.kernels!.clearBlocks(encoder, state.atlases!)
  if (state.lighting) state.lighting.historyLost = true
}

/** One image's work of the cache: `encodeSurfaceAtlas` after it knows the cache is asked for. */
function updateImage(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  state: SurfaceAtlasFrameState,
) {
  if (!ensureGpu(rt, device, state)) {
    state.metrics = metricsOf(state, NO_WORK)
    state.busy = false
    return
  }
  const atlases = state.atlases!
  const { cache } = state
  syncPlacements(rt, state)
  const eyes = eyesOf(rt, cam, state)
  // The clocks wait for the capture's shading and kernels to compile: the cache's evolution counts the images it could
  // work in, never how long a compile took, so two runs of one scene meet the same cache at the same image. The kernels
  // are started, whatever the shading answers, no image held on them (#1677): their landing draws a view at rest again, a page's read waits for them.
  // They wait for the scene's lights too, which the light a page starts with reads (made with the session, before its first image).
  const kernelsLanded = !!state.kernels?.started(rt.run.gate)
  const lights = rt.lights.buffer
  if (!state.shading?.ready || !kernelsLanded || !lights) {
    state.metrics = metricsOf(state, NO_WORK)
    state.busy = true
    return
  }
  const preExposure = storedLightExposureOf(rt)
  const colorBoost = 1 / state.settings.surfaceAtlasDiffuseColorBoost
  state.tables.update(cache, preExposure, colorBoost, encoder)
  const gate = captureGate(rt, state)
  const { reset, evictFinePages } = debugRequests(rt, state)
  const orthographic = cam.perspective === 0
  const reach = reachOf(rt, state)
  const gpuDriven = gpuDrivenOf(device, state)
  const imprints = imprintsChanged(rt, state)
  const work = updateSurfaceAtlas(cache, state.settings, {
    surfacesChanged: surfacesChanged(rt, imprints),
    origins: eyes,
    orthographic,
    reach,
    compressed: atlases.compressed,
    light: atlases.light,
    preExposure,
    reset,
    evictFinePages,
    ready: gate.ready,
    feedback: state.feedback.take(),
    sceneOps: gpuDriven?.begin(),
  })
  gpuDriven?.encode(
    encoder,
    cache,
    eyes,
    imprintLimits(state.settings, orthographic, reach),
    rt.run.gate,
  )
  const account = captureImage(rt, encoder, state, work, lights, preExposure, colorBoost)
  closeImage(state, account, gate.heldBack())
}

/** The pages `work` planned captured (`updateImage`): the atlases cleared where it reset, the
 *  pages resampled, then captured, the image's tables raised around them; the work it did. */
function captureImage(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  state: SurfaceAtlasFrameState,
  work: ReturnType<typeof updateSurfaceAtlas>,
  lights: GPUBuffer,
  preExposure: number,
  colorBoost: number,
) {
  const { cache } = state
  const settings = captureSettingsOf(state, preExposure)
  if (work.reset || !state.atlases!.cleared) clearAtlases(encoder, state)
  // The pages' copied texels and carried light read the imprints as they were, before the image's tables go up.
  resample(encoder, state, work.pages, state.tables.buffer!, settings)
  state.tables.update(cache, preExposure, colorBoost, encoder)
  const account = work.pages.length
    ? capture(encoder, state, work.pages, settings, lights)
    : NO_WORK
  if (work.pages.length) readsCaptured(rt, state)
  // The pages the image confirmed read from now on (`confirmPages`).
  state.tables.update(cache, preExposure, colorBoost, encoder)
  return account
}

/** Whether a placement is captured: ready to draw and wearing whole textures (`texturesPending`); counts the objects held back for their textures, each once however many pages ask. The classes the capture shades with (`imprints`) are
 *  waited on by the image's update itself (`ImprintShading.ready`, `capture/imprintClasses.ts`), swapped in with no frame held, so no imprint is captured while one compiles: no gate of its own. */
function captureGate(rt: WebgpuPagesRuntime, state: SurfaceAtlasFrameState) {
  const held = new Set<Parameters<ImprintRaster['ready']>[0]>()
  const counters = rt.vis.textures?.counters
  return {
    ready: (placement: Parameters<ImprintRaster['ready']>[0]) => {
      if (!state.raster.ready(placement)) return false
      const waits = state.placements
        .shownRootsOf(placement)
        .some(
          (root) =>
            counters &&
            !root.worn?.surface.transparent &&
            texturesPending(counters, rt.vis, root.worn?.surface),
        )
      if (!waits) return true
      held.add(placement)
      return false
    },
    heldBack: () => held.size,
  }
}

/** The surface atlas's metrics for the last image, none while it is not made. */
export const surfaceAtlasMetrics = (rt: Pick<WebgpuPagesRuntime, 'surfaceAtlas'>) =>
  rt.surfaceAtlas?.metrics ?? null

/** Whether the canvas of this image shows the atlas: a view of it is chosen, its atlas is made and the viewer's
 *  pipeline is compiled. */
export function atlasViewReady(rt: WebgpuPagesRuntime) {
  const state = rt.surfaceAtlas
  const device = rt.gpu.device
  if (atlasViewOf(rt.run.diagnostic) === undefined || !state?.atlases || !device) return false
  if (rt.views.active !== rt.views.main) return false
  return (state.viewer ??= createAtlasViewer(device)).ready
}

/** Draws the atlas, the view the diagnostic mode names, onto `canvas`, `size` texels (`createAtlasViewer`);
 *  false where it cannot be drawn yet. */
export function drawAtlasView(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  canvas: GPUTextureView,
  size: readonly [number, number],
) {
  const code = atlasViewOf(rt.run.diagnostic)
  const state = rt.surfaceAtlas
  if (code === undefined || !state?.atlases) return false
  const viewer = (state.viewer ??= createAtlasViewer(device))
  if (!viewer.ready) return false
  viewer.encode(
    encoder,
    SURFACE_ATLAS_PASS + ' view',
    state.atlases,
    state.cache,
    code,
    canvas,
    size,
  )
  return true
}

/** Frees the surface atlas of `rt`. */
export function disposeSurfaceAtlas(rt: Pick<WebgpuPagesRuntime, 'surfaceAtlas'>) {
  const state = rt.surfaceAtlas
  if (!state) return
  release(state)
  state.raster.dispose()
  state.feedback.dispose()
  state.hit.dispose()
  rt.surfaceAtlas = undefined
}
