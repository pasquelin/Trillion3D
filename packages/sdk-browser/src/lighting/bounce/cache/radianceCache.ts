import type { SurfaceHitReads } from '../../surfaceCache/hitWgsl.ts'
import type { SceneRays } from '../../surfaceCache/lighting/surfaceLighting.ts'
import type { ScreenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import { ledgerAdmitted } from '../../../gpu/core/deviceLedger.ts'
import { refusalNow } from '../../../gpu/core/refusal.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import {
  dropMarks,
  dropTemp,
  dropTraceAtlas,
  tempFor,
  traceAtlasFor,
  type FrameAtlases,
} from './frameAtlases.ts'
import { resetList } from '../../../gpu/dispatch/list.ts'
import {
  encodeLitList,
  type LitListResources,
  type LitListRun,
} from '../../reflections/hitLighting/listPasses.ts'
import { BOUNCE_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { atlasLimitFailure } from '../limits.ts'
import {
  cacheFilterBinder,
  cacheFixupBinder,
  cacheGroupsOf,
  cacheSplatBinder,
  cacheTracedBinder,
  cacheTraceBinder,
  writeCacheParams,
  type CacheWiring,
  type Queued,
} from './cacheGroups.ts'
import { lightAtlasFormat, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import {
  cacheHitLitBinder,
  cacheLitWanted,
  cacheLitWordOf,
  cacheTraceSliceOf,
  cacheLitKernelsOf,
  cacheLitRefusalWaits,
  cacheLitResourcesFor,
  cacheLitTiles,
  cacheTracedKernelOf,
  type CacheHitLighting,
} from './cacheHitLit.ts'
import {
  cacheLitKernelsStep,
  followHitLit,
  cacheLitUndecided,
  litWordMoved,
  refuseHitLit,
  releaseHitLit,
  traceLitOrCards,
  type CacheLitHolder,
} from './cacheLitState.ts'
import type { CacheLitKernels } from './cacheHitLitKernels.ts'
import { createCacheKernels, type CacheKernels, type TracedCacheKernels } from './cacheKernels.ts'
import {
  RADIANCE_CACHE_PARAMS,
  RADIANCE_CACHE_PARAMS_BYTES,
  cacheBytes,
  cacheExtent,
  cacheFinalSide,
  cacheTraceSlices,
  cacheTraceTiles,
  sameShape,
  type CacheShape,
} from './cacheLayout.ts'
import { clearCacheMaps } from './cacheClear.ts'
import { createCacheStorage, destroyCacheStorage, type CacheStorage } from './cacheStorage.ts'
import { wordViews } from '../../../gpu/core/wordViews.ts'
import { writeChanged } from '../../../gpu/core/writeChanged.ts'
import { noiseViewOn } from '../../../gpu/noise/blueNoiseTextures.ts'
import { POOL_ARGS } from '../pool/poolLayout.ts'

/** The cell of the tile list that names the first tile of the slice being traced, as an update begins. */
const FIRST_SLICE = new Uint32Array(1)

/** The shape of the maps `settings` ask for. */
const shapeOf = ({ cache }: ScreenProbeSettings, device: GPUDevice): CacheShape => ({
  resolution: cache.resolution,
  mipmaps: cache.mipmaps,
  skyVisibility: cache.skyVisibility,
  light: lightAtlasFormat(cache.light, device.features),
})

/** The trace of the tiles of an update: its pipeline and the bind groups it takes, from group 0; where the rays are cast through the scene's
 *  triangles, the group of the spread of the trace atlas into the raw atlas that follows it, and, where their hits are lit where they stand,
 *  the hit lighting that runs between the two (`lit`). */
interface TraceDispatch {
  readonly pipeline: GPUComputePipeline
  readonly groups: readonly GPUBindGroup[]
  readonly splat?: GPUBindGroup
  readonly lit?: LitListRun<CacheLitKernels>
}

/** The groups of the dispatches an update makes over the frame's atlases: the filter's and the fixup's. */
interface UpdateGroups {
  readonly filter: GPUBindGroup
  readonly fixup: GPUBindGroup
}

/** The dispatches of the update: the tiles of the probes queued (cut by the lobes the screen probes want light in, where `lobes`), their trace (and, through the scene's triangles, the spread of the trace
 *  atlas, in `slices` of the list's tiles one after the other where the atlas holds fewer than the list), the filter where the setting asks for it, and the final maps with their border and levels of detail. The probes the image queued
 *  are the GPU's to count: each dispatch over them takes the arguments the pool wrote (`args`, `POOL_ARGS`). */
function dispatchUpdate(
  pass: GPUComputePassEncoder,
  kernels: CacheKernels,
  groups: ReturnType<typeof cacheGroupsOf>,
  after: UpdateGroups,
  filtered: boolean,
  trace: TraceDispatch,
  slices: number,
  sorted: boolean,
  lobes: boolean,
  args: GPUBuffer,
  tiles: GPUBuffer,
  before: AfterUpdate | undefined,
  parts: UpdateParts,
) {
  const probes = POOL_ARGS.probes * 4
  pass.setBindGroup(0, groups.tiles)
  pass.setPipeline(lobes ? kernels.tiles.generateLobeTiles : kernels.tiles.generateTiles)
  pass.dispatchWorkgroupsIndirect(args, probes)
  if (sorted) {
    pass.setPipeline(kernels.tiles.sortTiles)
    pass.dispatchWorkgroupsIndirect(tiles, 0)
  }
  before?.(pass, parts)
  for (let slice = 0; slice < slices; slice++) {
    if (slice > 0) {
      pass.setBindGroup(0, groups.tiles)
      pass.setPipeline(kernels.tiles.advanceSlice)
      pass.dispatchWorkgroups(1)
    }
    pass.setPipeline(trace.pipeline)
    trace.groups.forEach((group, at) => pass.setBindGroup(at, group))
    pass.dispatchWorkgroupsIndirect(tiles, 0)
    if (trace.lit) encodeLitList(pass, trace.lit, tiles)
    if (trace.splat) {
      pass.setPipeline(kernels.splat.spreadTiles)
      pass.setBindGroup(0, trace.splat)
      pass.dispatchWorkgroupsIndirect(tiles, 0)
    }
  }
  if (filtered) {
    pass.setPipeline(kernels.filter.filterMaps)
    pass.setBindGroup(0, after.filter)
    pass.dispatchWorkgroupsIndirect(args, probes)
  }
  pass.setPipeline(kernels.fixup.fixupMaps)
  pass.setBindGroup(0, after.fixup)
  pass.dispatchWorkgroupsIndirect(args, probes)
}

/** What the radiance cache keeps between two images. */
interface CacheState extends FrameAtlases, CacheLitHolder {
  /** The kernels made, by the format the maps' light is stored in: a format asked is compiled off the frame (`kernelsFor`). */
  readonly kernels: Map<LightAtlasFormat, CacheKernels>
  /** The formats whose kernels were asked of the device and are still compiling. */
  readonly compiling: Set<LightAtlasFormat>
  readonly wiring: CacheWiring
  readonly remade: () => void
  readonly traceGroup: ReturnType<typeof cacheTraceBinder>
  readonly tracedGroups: ReturnType<typeof cacheTracedBinder>
  readonly litGroups: ReturnType<typeof cacheHitLitBinder>
  readonly splatGroup: ReturnType<typeof cacheSplatBinder>
  readonly filterGroup: ReturnType<typeof cacheFilterBinder>
  readonly fixupGroup: ReturnType<typeof cacheFixupBinder>
  readonly image: ArrayBuffer
  storage: CacheStorage | undefined
  groups: ReturnType<typeof cacheGroupsOf> | undefined
  pending: Queued | undefined
  settings: ScreenProbeSettings | undefined
  /** The pre-exposure the maps' light was traced under: the maps held are made again when it changes. */
  preExposure: number | undefined
  unavailable: string | undefined
  /** The shape the budget refused to make maps of: not asked again until another is. */
  refused: CacheShape | undefined
  /** The pass that follows each update, if any. */
  readonly after: AfterUpdate | undefined
  /** The pass that moves the probes queued before they are traced, if any. */
  readonly before: AfterUpdate | undefined
  /** Whether the lobes of the probes queued were set to nothing (`clearLobes`) for the screen probes to add theirs: the update's tiles follow them. */
  lobes: boolean
  /** An update the budget left no room for the atlases of its frame: the probes it held were counted as traced, so every probe is
   *  traced anew once the atlases are made again. */
  missed: boolean
  /** Whether the last update cast its rays through the scene's triangles (`RADIANCE_CACHE_FLAGS.traced`), passing the movers by, or marched
   *  them through the global distance field, which holds a mover where it was merged in. */
  traced: boolean
}

/** The kernels for maps stored in the format `light`: those made, else asked of the device off the frame and none until they land (the maps held go
 *  on meanwhile); a device that refuses them leaves the reason (`unavailable`). */
function kernelsFor(state: CacheState, light: LightAtlasFormat) {
  const made = state.kernels.get(light)
  if (made || state.compiling.has(light)) return made
  state.compiling.add(light)
  createCacheKernels(state.device, light).then(
    (kernels) => (state.compiling.delete(light), state.kernels.set(light, kernels)),
    (error: unknown) => (state.compiling.delete(light), (state.unavailable = String(error))),
  )
  return undefined
}

/** The maps of `old` destroyed once the image that names them is submitted. */
const giveBack = (device: GPUDevice, old: CacheStorage) =>
  retire(device, { destroy: () => destroyCacheStorage(old) })

/** The storage for maps of the shape `shape`: the one held unless `remake` asks for new maps, else made — where the device's budget
 *  leaves room, the maps held and the atlases of their frames counted as given back. */
function ensure(state: CacheState, shape: CacheShape, remake = false) {
  const { device, wiring } = state
  if (!remake && state.storage && sameShape(state.storage.shape, shape)) return state.storage
  if (state.refused && sameShape(state.refused, shape)) return undefined
  const kernels = kernelsFor(state, shape.light)
  if (!kernels) return state.storage
  const old = state.storage
  // The final atlas is the widest the cache makes: a device whose textures are narrower holds no map of this shape.
  const tooWide = atlasLimitFailure(device, [
    {
      name: 'radiance cache',
      extent: cacheExtent(cacheFinalSide(shape.resolution, shape.mipmaps), wiring.slots),
    },
  ])
  if (tooWide && old) giveBack(device, old)
  const { value, why } = tooWide
    ? { value: undefined, why: tooWide }
    : ledgerAdmitted(device, {
        held: old && {
          bytes:
            cacheBytes(old.shape, wiring.slots) +
            (state.temp?.bytes ?? 0) +
            (state.traceAtlas?.bytes ?? 0),
          dispose: () => {
            giveBack(device, old)
            dropTemp(state)
          },
        },
        asked: cacheBytes(shape, wiring.slots),
        what: 'the radiance cache',
        make: () => createCacheStorage(device, shape, wiring.slots),
      })
  dropTemp(state)
  state.storage = value
  state.groups = value && cacheGroupsOf(device, kernels, wiring, value)
  state.unavailable = why
  state.refused = value ? undefined : shape
  if (value) {
    // The maps are new and traced anew whole: an update missed on the old ones is not made up a second time.
    state.missed = false
    state.remade()
  }
  return value
}

/** The maps given back: destroyed once the image that names them is submitted. */
function release(state: CacheState) {
  dropTemp(state)
  if (state.storage) giveBack(state.device, state.storage)
  releaseHitLit(state)
  state.litWord = undefined
  state.litWanted = false
  state.storage = state.groups = state.pending = state.unavailable = state.refused = undefined
  state.missed = state.lobes = false
}

/** The maps follow `now`, and the pre-exposure their light is kept under: where it changed they are made again, the update queued
 *  under the old one dropped and a shape the budget refused asked again. */
function follow(
  state: CacheState,
  now: ScreenProbeSettings,
  preExposure: number,
  hit: CacheHitLighting | null | undefined,
) {
  const exposed = state.preExposure !== undefined && state.preExposure !== preExposure
  state.preExposure = preExposure
  state.settings = now
  if (!now.radianceCache) return release(state)
  if (exposed) state.pending = state.refused = undefined
  // The trace atlas is the rays cast through the scene's triangles': held only while the setting asks for them.
  const castsThrough = !!now.values.screenProbeRadianceCacheHardwareRayTracing
  if (!castsThrough) dropTraceAtlas(state)
  // The one place that gives the hit lighting back: the cache no longer casts through the triangles, or (with the image's settings) they no longer light the hits where they stand — updates queued or not.
  if (followHitLit(state, hit, castsThrough)) dropMarks(state)
  ensure(state, shapeOf(now, state.device), exposed)
}

/** What the hit lighting of an update runs on: its kernels, the image's settings and the admission of its lists (`cacheLitResourcesFor`), asked once the trace atlas is held, never before: a refused atlas makes no list. */
interface HitLitInputs {
  readonly kernels: CacheLitKernels
  readonly hit: CacheHitLighting
  readonly admit: () => LitListResources | undefined
}

/**
 * @internal The rays of an update cast through the scene's triangles (`traced`: the kernels that cast them, ready), written to the trace atlas, which the spread then writes to the raw atlas by slot; with `lit`, the hit lighting that runs between the two.
 * None where the trace atlas the kernels need (with the marks texture for the ones that mark the hits) is refused: nothing is built then, and no atlas count moves for it.
 */
export function tracedOf(
  state: CacheState,
  kernels: CacheKernels,
  storage: CacheStorage,
  queued: Queued,
  rays: SceneRays,
  traced: TracedCacheKernels,
  traceTiles: number,
  lit?: HitLitInputs,
): TraceDispatch | undefined {
  // The marks texture follows the kernels the rays are cast by: only the ones that mark the hits write it, and a group naming it for any other is refused.
  const atlas = traceAtlasFor(state, traceTiles, storage.shape.light, traced.hitLit)
  if (!atlas) return undefined
  // The lists come after the atlas: none refused the atlas by their budget, none made for an image that cannot trace. Refused, the held marks atlas serves the plain trace.
  const resources = lit?.admit()
  if (lit && !resources) return undefined
  return {
    pipeline: traced.pipeline(),
    groups: state.tracedGroups(traced, storage, queued, rays, atlas),
    splat: state.splatGroup(kernels, storage, atlas),
    lit: lit && state.litGroups(lit.kernels, storage, queued, rays, lit.hit, atlas, resources!),
  }
}

/** The rays marched through the global distance field, as they are where the scene has no acceleration structures or the program is not compiled (not waited for). */
const marchedOf = (
  state: CacheState,
  kernels: CacheKernels,
  storage: CacheStorage,
  queued: Queued,
): TraceDispatch => ({
  pipeline: kernels.trace.traceTiles,
  groups: [state.traceGroup(kernels, storage, queued)],
})

/** The lobes the screen probes want light in set to nothing for the probes queued, before the screen probes add theirs; whether the update is pending
 *  and its tiles follow the lobes (`screenProbeRadianceCacheTraceTiles` automatic), that is, whether the screen probes are to add theirs. */
function clearLobes(state: CacheState, pass: GPUComputePassEncoder) {
  const { storage, groups, settings, pending } = state
  const kernels = storage && state.kernels.get(storage.shape.light)
  state.lobes = false
  if (!pending || !kernels || !groups || settings?.cache.tiles !== 'automatic') return false
  pass.setBindGroup(0, groups.tiles)
  pass.setPipeline(kernels.tiles.clearLobes)
  pass.dispatchWorkgroupsIndirect(pending.args, POOL_ARGS.probes * 4)
  state.lobes = true
  return true
}

function encode(state: CacheState, pass: GPUComputePassEncoder) {
  const queued = state.pending
  state.pending = undefined
  // The lobes were cleared for this queue only: an update that does not run leaves none for the next one to follow.
  const lobes = state.lobes
  state.lobes = false
  const { storage, groups, settings } = state
  const kernels = storage && state.kernels.get(storage.shape.light)
  if (!queued || !storage || !kernels || !groups || !settings) return false
  // The hits lit where they stand are listed a slice of the tile list at a time, as many tiles as their radiance fits in a storage binding.
  const castsThrough = !!settings.values.screenProbeRadianceCacheHardwareRayTracing
  const asked = cacheTraceTiles(storage.shape.resolution, queued.queue)
  const listTiles = cacheLitTiles(state.device, asked)
  const now = refusalNow()
  // Asked every image the rays go through the triangles (on purpose, though it can delay a swap of masks: the warm fallback), even while the hit lighting's own kernels compile or trace them: the plain ones stay compiled and held, so that a fallback to the cards traces through the triangles at once.
  const plain =
    queued.rays && castsThrough
      ? cacheTracedKernelOf(state.device, queued.rays, storage.shape.light)
      : undefined
  // The hit lighting is wanted while the settings ask the mode, even while a refusal waits: the plain trace then takes the lit one's slice, so that the marks atlas held serves it and no atlas is made again for the swap.
  const wanted = cacheLitWanted(queued, castsThrough)
  const waiting = cacheLitRefusalWaits(state.litRefusal, now)
  // Asked every image the settings ask the mode, even while a refusal waits, so that the mask hold keeps its consumer through a long wait.
  const kernelsAsked = cacheLitKernelsOf(state.device, queued, storage.shape.light, castsThrough)
  // The probes are always updated: the cards light the rays until the kernels are ready (a refused compile is retried by the kernels themselves, the updates going on meanwhile).
  const kernelsStep = cacheLitKernelsStep(state, kernelsAsked, waiting)
  // One path for every refusal: the lists, the marks texture, the kernels. The lists are given back, the rays are lit from the cards and the maps traced anew once, and no marks texture is made.
  if (kernelsStep === 'refused') refuseHitLit(state, listTiles, now)
  const litKernels = kernelsStep === 'lit' ? kernelsAsked : undefined
  const temp = tempFor(state, storage, queued.queue)
  // The update is not made: the maps are traced anew when one is (`missed`), and the word is settled by the trace that does run.
  if (!temp) {
    state.missed = true
    return false
  }
  if (state.missed) {
    state.missed = false
    state.remade()
  }
  const lit: HitLitInputs | undefined =
    litKernels && queued.hit
      ? {
          kernels: litKernels,
          hit: queued.hit,
          admit: () => (state.hitLit = cacheLitResourcesFor(state.device, state.hitLit, listTiles)),
        }
      : undefined
  const traceTiles = cacheTraceSliceOf(wanted, listTiles, asked)
  const rays = queued.rays
  const through = (traced: TracedCacheKernels | undefined, on?: HitLitInputs) =>
    rays && castsThrough && traced?.ready
      ? tracedOf(state, kernels, storage, queued, rays, traced, traceTiles, on)
      : undefined
  // The marks texture or the lists refused: the rays are cast plain and lit from the cards (a later lit image makes the maps anew).
  const { trace } = traceLitOrCards(
    state,
    listTiles,
    now,
    lit && (() => through(lit.kernels.traced, lit)),
    () => through(plain) ?? marchedOf(state, kernels, storage, queued),
    !!(rays && castsThrough && plain?.ready),
  )
  // The word is what actually lit the probes: the hit lighting's where the trace ran its lit path, the cards' (0) otherwise, whatever the settings or the kernels ask. The light the maps hold was made another way where it moves: every probe is traced anew.
  const litWord = cacheLitWordOf(queued.hit, trace.lit !== undefined)
  if (litWordMoved(state, litWord)) state.remade()
  state.traced = trace.splat !== undefined
  writeCacheParams(
    settings,
    queued.eye,
    state.image,
    {
      queue: queued.queue,
      traceTiles,
      traced: state.traced,
      lit: litWord,
      litExposure: queued.hit?.exposure ?? 1,
    },
    queued.rays,
  )
  writeChanged(
    state.device,
    storage.params,
    wordViews(state.image).u,
    0,
    RADIANCE_CACHE_PARAMS.words,
  )
  const parts = { wiring: state.wiring, storage, args: queued.args, reads: queued.reads }
  const after = {
    filter: state.filterGroup(kernels, storage, temp, noiseViewOn(state.device)),
    fixup: state.fixupGroup(kernels, storage, temp),
  }
  dispatchUpdate(
    pass,
    kernels,
    groups,
    after,
    settings.cache.filter,
    trace,
    trace.splat ? cacheTraceSlices(storage.shape.resolution, queued.queue, traceTiles) : 1,
    settings.cache.sortTiles,
    lobes,
    queued.args,
    storage.tiles,
    state.before,
    parts,
  )
  state.after?.(pass, parts)
  return true
}

/** What a cache hands the pass that follows its update (`AfterUpdate`): the wiring of the pool the maps are laid out by, the storage of the maps and the arguments of the dispatches over the probes queued. */
interface UpdateParts {
  readonly wiring: CacheWiring
  readonly storage: CacheStorage
  readonly args: GPUBuffer
  /** What the image's rays read: the global field among it, which the field's probe validity reads. */
  readonly reads: SurfaceHitReads
}

/** A pass that follows the update of the maps in the same compute pass, over the probes queued (the irradiance field's maps). */
export type AfterUpdate = (pass: GPUComputePassEncoder, parts: UpdateParts) => void

/** Probes may have been queued for this image: the maps follow `now`, the tile list is emptied, the update is pending. */
function queue(state: CacheState, now: ScreenProbeSettings, queued: Queued) {
  state.pending = undefined
  follow(state, now, queued.preExposure, queued.hit)
  const s = state.storage
  if (!s) return
  resetList(state.device, s.tiles)
  // The first tile of the slice the trace begins with: the list's last cell (`advanceSlice`).
  state.device.queue.writeBuffer(s.tiles, s.tiles.size - 8, FIRST_SLICE)
  state.pending = queued
}

/** The update of the image, made now in a pass of its own, where the screen probes have not made it. */
function flush(state: CacheState, encoder: GPUCommandEncoder) {
  if (!state.pending) return
  const pass = encoder.beginComputePass({ label: BOUNCE_PASS })
  encode(state, pass)
  pass.end()
}

/** A cache's state with nothing made: the kernels of the format the maps are first stored in, the groups' binders and the parameters' image. */
function newCacheState(
  device: GPUDevice,
  first: { light: LightAtlasFormat; kernels: CacheKernels },
  wiring: CacheWiring,
  remade: () => void,
  after: AfterUpdate | undefined,
  before: AfterUpdate | undefined,
): CacheState {
  return {
    device,
    kernels: new Map([[first.light, first.kernels]]),
    compiling: new Set(),
    wiring,
    remade,
    after,
    before,
    traceGroup: cacheTraceBinder(device, wiring),
    tracedGroups: cacheTracedBinder(device, wiring),
    litGroups: cacheHitLitBinder(device, wiring),
    splatGroup: cacheSplatBinder(device, wiring),
    filterGroup: cacheFilterBinder(device, wiring),
    fixupGroup: cacheFixupBinder(device, wiring),
    image: new ArrayBuffer(RADIANCE_CACHE_PARAMS_BYTES),
    litWord: undefined,
    litWanted: false,
    hitLit: undefined,
    litRefusal: undefined,
    litRefusedSets: new WeakSet(),
    storage: undefined,
    temp: undefined,
    traceAtlas: undefined,
    smallTemp: 0,
    smallTrace: 0,
    groups: undefined,
    pending: undefined,
    settings: undefined,
    preExposure: undefined,
    unavailable: undefined,
    refused: undefined,
    missed: false,
    lobes: false,
    traced: false,
  }
}

/**
 * THE RADIANCE CACHE of the world's probes: a map of the light by direction in every probe of the pool, made over the frames the
 * probes are traced in (`../pool/pool.ts` queues them), and read by the screen probes (`../screen/cacheReadWgsl.ts`).
 * An image that works the pool (`queued`) leaves the update pending: the screen probes, where they cast, do it in their own pass
 * (`encode`), else the frame's end does (`flush`). The update is the tiles of every probe awake, their trace (through the scene's triangles,
 * into the trace atlas and then the raw atlas), the filter and the final maps with their border and levels of detail (`cacheTilesWgsl.ts`,
 * `cacheTraceWgsl.ts`, `cacheFilterWgsl.ts`, `cacheFixupWgsl.ts`). The
 * maps' shape — their side, a level's row, their levels of detail, the sky apart — is the settings': a change of it makes the
 * atlases again, every probe is traced anew (`remade`), and none is read meanwhile.
 */
export function createRadianceCache(
  device: GPUDevice,
  /** The kernels of the format the maps are first stored in, made by the caller (`createCacheKernels`); the others are compiled when a setting asks them. */
  first: { light: LightAtlasFormat; kernels: CacheKernels },
  wiring: CacheWiring,
  remade: () => void,
  after?: AfterUpdate,
  /** A pass that runs before the probes queued are traced, once their tiles are cut (the irradiance field's move of its probes off the surfaces). */
  before?: AfterUpdate,
) {
  const state = newCacheState(device, first, wiring, remade, after, before)
  return {
    /** Why the cache could not be made, when it could not. */
    get reason() {
      return state.unavailable
    },
    /** The maps the screen probes read — the final atlas, the raw one's distances, the sky's share —, none while there are none. */
    get views() {
      return state.storage?.read
    },
    /** Bytes the maps hold, and the atlases of the frame that are held. */
    get bytes() {
      return state.storage
        ? cacheBytes(state.storage.shape, wiring.slots) +
            (state.temp?.bytes ?? 0) +
            (state.traceAtlas?.bytes ?? 0) +
            (state.hitLit?.bytes ?? 0)
        : 0
    },
    /** Whether an update is pending: probes were queued and the image has not made them yet. */
    get pending() {
      return state.pending !== undefined
    },
    /** Whether the last update cast its rays through the scene's triangles, the movers passed by (`../probeRayTracedWgsl.ts`): what the screen
     *  probes' law of a mover reads (`imagesToFollow`); false before any, and where they were marched through the global distance field. */
    get traced() {
      return state.traced
    },
    /** The maps follow the settings `now` and the pre-exposure their light is kept under: made where they are read and none are held — a
     *  series that is closed finds work again —, made again where their shape or that pre-exposure changed (none read meanwhile, as the series
     *  starts over), given back where no screen probe reads them (a level that casts none, or the switch off). It is called before the pool's
     *  pass of the image, so that the pass the series restarts in is the image's own and the table never names a map the update of the
     *  image does not make. `hit` is what the image gives the hit lighting (`null` where the settings do not light the hits: the hit lighting is given back, whether or not updates are queued; `undefined` where the image has no information: it is kept). */
    follow: (now: ScreenProbeSettings, preExposure: number, hit?: CacheHitLighting | null) =>
      follow(state, now, preExposure, hit),
    /** Probes may have been queued for this image: the maps follow `now`, the tile list is emptied, the update is pending. */
    queued: (now: ScreenProbeSettings, queued: Queued) => queue(state, now, queued),
    /** Whether an image with this `hit` has no information while the last decided one wanted the hit lighting: the caller then leaves the whole update of the image (pool, clear, queue) for the next image, as a frozen cache does. */
    undecided: (now: ScreenProbeSettings, hit: CacheHitLighting | null | undefined) =>
      cacheLitUndecided(state, hit, !!now.values.screenProbeRadianceCacheHardwareRayTracing),
    /** The final maps and the sky's share set to black in `encoder`, before an update that traces every probe anew (`screenProbeRadianceCacheForceFullUpdate`). */
    clear(encoder: GPUCommandEncoder) {
      if (state.storage) clearCacheMaps(device, encoder, state.storage)
    },
    /** The lobes the screen probes want light in set to nothing for the probes queued, in `pass`; whether the screen probes are to add theirs (`scatterLobes`) before `encode`. */
    clearLobes: (pass: GPUComputePassEncoder) => clearLobes(state, pass),
    /** The update of the maps of the probes queued, in `pass`. Returns whether an update was made. */
    encode: (pass: GPUComputePassEncoder) => encode(state, pass),
    /** The update of the image, made now in a pass of its own, where the screen probes made none. */
    flush: (encoder: GPUCommandEncoder) => flush(state, encoder),
    dispose: () => release(state),
  }
}

/** The radiance cache, made. */
export type RadianceCache = ReturnType<typeof createRadianceCache>
