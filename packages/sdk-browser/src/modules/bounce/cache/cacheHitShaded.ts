import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import { dagReadGroupEntries, dagReadResourcesAt } from '../../../geometry/dag/shader/bindings.ts'
import { namedEntries, wholeBuffer } from '../../../gpu/core/computeBindings.ts'
import { skyLightReadBindEntries } from '../../sky/read/engine.ts'
import {
  hitShadingProbesRun,
  type HitShadingSettings,
} from '../../../../../sdk-core/src/contracts/hitShadingOptions.ts'
import { litListGroups } from '../../../lighting/reflections/hitShading/kernels.ts'
import {
  admitLitListResources,
  litMostRays,
  litRunBinder,
  singleBounceLightWord,
  type LitListGroups,
  type LitListResources,
} from '../../../lighting/rays/hit/listPasses.ts'
import { deviceRefusal, retryDue, type Refusal } from '../../../gpu/core/refusal.ts'
import { lightProfileBindEntries } from '../../../lighting/lightProfile/profileBindings.ts'
import type { LightProfileResources } from '../../../lighting/lightProfile/profileBindings.ts'
import type { LightGridHolder } from '../../../lighting/rays/lightGrid/lightGridFrame.ts'
import { isPending, isSwapped } from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { sceneTraceGroupBinder } from '../../../lighting/rays/sceneTrace/sceneTraceGroup.ts'
import { surfaceHitImprintsEntries } from '../../../lighting/surfaceAtlas/hitWgsl.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import {
  CACHE_LIT_BINDINGS as O,
  CACHE_TRACED_SCENE,
  CACHE_TRACE_BINDINGS as B,
  CACHE_TRACE_SKY_LIGHT,
} from './cacheBindings.ts'
import { CACHE_LIT_COMPACT_BINDINGS, CACHE_LIT_HIT, CACHE_LIT_HOST } from './cacheHitShadedWgsl.ts'
import {
  cacheLitCompactLayout,
  cacheLitDirectLayout,
  cacheLitFinishLayout,
  cacheLitMaker,
  cacheLitSceneLayout,
  type CacheLitKernels,
} from './cacheHitShadedKernels.ts'
import type { CacheWiring, Queued } from './cacheGroups.ts'
import type { CacheStorage, TraceAtlas } from './cacheStorage.ts'
import { tracedCacheMaker } from './cacheKernels.ts'
import { CACHE_TILE_SIDE } from '../../../lighting/bounce/cache/cacheLayout.ts'

/** The rays a tile of the trace atlas holds. */
const TILE_RAYS = CACHE_TILE_SIDE * CACHE_TILE_SIDE

/** What an image gives the probe cache's hit shading: the hit shading's settings (those of the reflections' family), the light patterns' atlas and the light profiles', read only where the settings light the probes' hits. */
export interface CacheHitShading {
  settings: HitShadingSettings
  lightPattern: GPUBindingResource
  lightProfile: LightProfileResources
  /** The view's light grid (`rays/lightGrid/`) and the texture it holds for this image, prepared by the image's resolve: the first pass culls its lights with it, and the grid is built in the first encoding of a list. */
  lightGrid: LightGridHolder
  lightGridView: GPUTextureView
  /** The exposure of the view the update is queued for, as the CPU knows it (`PreExposure.exposure`: the view's last adapted exposure), which the lights' inverse exposure blend reads, as the other hosts of the hit shading read their own view's: never the GPU's uniform, which every view shares. */
  exposure: number
}

/** @internal The mode word the cache's hits are lit with (`cache.lit`): the settings' lights and shadows, the one bounce and no refraction or cube capture. */
export const cacheHitLightWord = (hit: CacheHitShading) => singleBounceLightWord(hit.settings)

/** The word the maps' rays were lit with, after the trace: the hit shading's where the trace ran its lit path (`ran`), the imprints' (0) otherwise, whatever the settings or the kernels ask. */
export const cacheLitWordOf = (hit: CacheHitShading | null | undefined, ran: boolean) =>
  ran && hit ? cacheHitLightWord(hit) : 0

/** @internal The tiles of the trace atlas a slice may hold while the hit shading runs: the most whose rays' radiance fits one storage binding of the device. */
export const cacheLitMostTiles = (device: GPUDevice) => Math.floor(litMostRays(device) / TILE_RAYS)

/** Whether the settings ask the cache's rays lit where their hits stand: they light the probes' hits (`hitShadingProbesRun`) and the cache's rays go through the triangles (`traced`). The user's mode alone: the word the maps are made under follows it, never what an image has (a scene trace, kernels, a budget). */
export const cacheLitWanted = (queued: Pick<Queued, 'hit'>, traced: boolean) =>
  traced && !!queued.hit && hitShadingProbesRun(queued.hit.settings)

/** @internal Whether this image's cache rays are lit where their hits stand: the settings ask it (`cacheLitWanted`) and the image has the scene trace. An image without it lights them from the imprints, the mode staying the user's. */
export const cacheLitAsked = (queued: Queued, traced: boolean) =>
  !!queued.rays && cacheLitWanted(queued, traced)

/**
 * THE KERNELS OF THE HIT SHADING of this image's rays, where it is asked (`cacheLitAsked`): over the held set of graph masks, the trace that marks the hits among them, so that it and the passes run on one set. Undefined where it is not asked, the rays then light their hits
 * from the imprints. The kernels may not be ready: the caller waits while they are `pending` and lights from the imprints where their compile was refused (they try again themselves).
 */
export function cacheLitKernelsOf(
  device: GPUDevice,
  queued: Queued,
  light: CacheStorage['shape']['light'],
  traced: boolean,
): CacheLitKernels | undefined {
  if (!cacheLitAsked(queued, traced)) return undefined
  return queued.rays!.sceneTrace.maskHold.use(
    'probe cache hit shading',
    light,
    cacheLitMaker(device, light),
    isSwapped,
    isPending,
  )?.kernel
}

/**
 * THE PLAIN TRACED KERNELS of the cache's rays (the ones without the marks), asked of the held set every image the rays go through the triangles, whether or not the hit shading is asked: so that they are compiled and held beside the hit shading's, and a fallback to the imprints (a refusal, a kernel retry) traces through the triangles at once, with no retrace when they land.
 */
export const cacheTracedKernelOf = (
  device: GPUDevice,
  rays: SceneRays,
  light: CacheStorage['shape']['light'],
) =>
  rays.sceneTrace.maskHold.use(
    'probe cache',
    light,
    tracedCacheMaker(device, light),
    isSwapped,
    isPending,
  )?.kernel

/** @internal The images in a row the hit shading is admitted at a slice smaller than the one refused before a refusal is forgotten (else its count is kept, so that a refusal that comes back doubles the wait). */
export const CACHE_LIT_CALM_IMAGES = 600

/** A refusal of the hit shading's resources (the lists, or the marks texture of the trace atlas), with the slice of tiles it was asked for, and the images admitted since at a smaller slice (counted in place: it is read every image). */
export interface CacheLitRefusal {
  readonly refusal: Refusal
  readonly tiles: number
  calm: number
}

/** The refusal of a slice of `tiles` tiles at `now`, after `last` (the doubling wait of the engine's one backoff; `random`, a number in 0 .. 1, spreads it). */
export const cacheLitRefused = (
  last: CacheLitRefusal | undefined,
  tiles: number,
  now: number,
  random?: number,
): CacheLitRefusal => ({ refusal: deviceRefusal(now, last?.refusal, random), tiles, calm: 0 })

/** The refusal kept after an image admitted a slice of `tiles` tiles: forgotten once the slice refused was itself admitted, or after `CACHE_LIT_CALM_IMAGES` images admitted smaller ones; else kept, so that the refusal that comes back doubles the wait and does not restart it. */
export const cacheLitAdmitted = (
  refused: CacheLitRefusal | undefined,
  tiles: number,
): CacheLitRefusal | undefined =>
  !refused || tiles >= refused.tiles || ++refused.calm >= CACHE_LIT_CALM_IMAGES
    ? undefined
    : refused

/** Whether `refused` still keeps the hit shading from being asked: its wait has not ended, whatever the slice asked since (a slice that moves with the queue must not flip the word every few images). */
export const cacheLitRefusalWaits = (refused: CacheLitRefusal | undefined, now: number) =>
  refused !== undefined && !retryDue(refused.refusal, 0, now)

/** The tiles a trace takes at a time: the hit shading's slice while it is wanted, the plain trace too (the marks atlas held serves it, no churn between the two), else all that was asked. */
export const cacheTraceSliceOf = (wanted: boolean, litTiles: number, asked: number) =>
  wanted ? litTiles : asked

/** The tiles the hit shading's lists are sized for: the tiles the update traces, at most `cacheLitMostTiles`. */
export const cacheLitTiles = (device: GPUDevice, traceTiles: number) =>
  Math.min(traceTiles, cacheLitMostTiles(device))

/**
 * The resources for `tiles` tiles (`cacheLitTiles`), kept while they hold as many rays; none where the device's budget refuses them (`admitLitListResources`), the rays then light their hits from the imprints.
 */
export const cacheLitResourcesFor = (
  device: GPUDevice,
  held: LitListResources | undefined,
  tiles: number,
) => admitLitListResources(device, held, 'Trillion3D probe cache hit shading', tiles * TILE_RAYS)

/** The resources the groups of an image name, written over `next` and cut to their count: what moves them is what makes the groups again. */
function nameCacheHitShaded(
  next: unknown[],
  kernels: CacheLitKernels,
  s: CacheStorage,
  q: Queued,
  rays: SceneRays,
  hit: CacheHitShading,
  atlas: TraceAtlas,
  lit: LitListResources,
) {
  let n = 0
  next[n++] = kernels
  next[n++] = s
  next[n++] = atlas
  next[n++] = lit.list
  next[n++] = lit.sorted
  next[n++] = lit.args
  next[n++] = lit.radiance
  next[n++] = q.lights
  next[n++] = q.sky.cube
  next[n++] = q.sky.harmonics
  next[n++] = q.sky.params
  next[n++] = q.reads.hit.tables
  next[n++] = q.reads.hit.depth
  next[n++] = q.reads.hit.indirect!
  next[n++] = q.reads.hit.instances
  next[n++] = hit.lightPattern
  next[n++] = hit.lightProfile.view
  next[n++] = hit.lightProfile.sampler
  next[n++] = s.shape.light
  next[n++] = hit.lightGridView
  n = dagReadResourcesAt(rays.views, next, n)
  if (next.length !== n) next.length = n
}

/** The hit lists' buffers, whole, under the names the passes bind them by. */
const litLists = (lit: LitListResources) => ({
  litList: wholeBuffer(lit.list),
  litSorted: wholeBuffer(lit.sorted),
  litRadiance: wholeBuffer(lit.radiance),
})

/** The cache's grid, queue, table and parameters every pass of its hit shading binds. */
const cacheProbes = (wiring: CacheWiring, s: CacheStorage) => ({
  grid: wholeBuffer(wiring.grid),
  queue: wholeBuffer(wiring.queue),
  table: wiring.table,
  params: wholeBuffer(s.params),
})

/** The groups of the probe cache's hit shading over the resources of an image, `scene` the scene trace's. */
function cacheHitShadedGroups(
  device: GPUDevice,
  wiring: CacheWiring,
  s: CacheStorage,
  q: Queued,
  rays: SceneRays,
  hit: CacheHitShading,
  atlas: TraceAtlas,
  lit: LitListResources,
  scene: GPUBindGroup,
): LitListGroups {
  const marks = atlas.marks!
  const group = (layout: GPUBindGroupLayout, entries: GPUBindGroupEntry[]) =>
    device.createBindGroup({ layout, entries })
  const lists = litLists(lit)
  const probes = cacheProbes(wiring, s)
  const ownBindings = { ...B, ...O }
  return {
    scene,
    compact: group(
      cacheLitCompactLayout(device),
      namedEntries(CACHE_LIT_COMPACT_BINDINGS, {
        ...probes,
        tiles: wholeBuffer(s.tiles),
        marks,
        litList: lists.litList,
      }),
    ),
    ...litListGroups(device, lit, marks),
    direct: group(cacheLitDirectLayout(device), [
      ...namedEntries(ownBindings, {
        ...probes,
        marks,
        lights: wholeBuffer(q.lights),
        ...lists,
      }),
      ...dagReadGroupEntries(rays.views),
      { binding: CACHE_LIT_HOST.lightPattern.atlas, resource: hit.lightPattern },
      ...lightProfileBindEntries(CACHE_LIT_HOST.lightProfile, hit.lightProfile),
      { binding: CACHE_LIT_HOST.lightGrid, resource: hit.lightGridView },
    ]),
    finish: group(cacheLitFinishLayout(device, s.shape.light), [
      ...namedEntries(ownBindings, {
        ...probes,
        raw: atlas.view,
        marks,
        ...lists,
      }),
      ...skyLightReadBindEntries(CACHE_TRACE_SKY_LIGHT, q.sky),
      ...surfaceHitImprintsEntries(CACHE_LIT_HIT, q.reads.hit),
    ]),
  }
}

/**
 * The binder of the probe cache's hit shading: `(kernels, storage, queued, rays, hit, atlas, resources)` the run of the image, whose groups over the kernels' layouts, the scene trace of the image and the lists are made again only where a resource they name moved; the run is one object the binder keeps, written over each image. The groups of the passes that
 * need the cache's tile list read it whole.
 */
export function cacheHitShadedBinder(device: GPUDevice, wiring: CacheWiring) {
  const identity = createWebgpuBindIdentity()
  const sceneGroup = sceneTraceGroupBinder(device)
  const runOf = litRunBinder<CacheLitKernels>(CACHE_TRACED_SCENE.group)
  let groups: LitListGroups | undefined
  return (
    kernels: CacheLitKernels,
    s: CacheStorage,
    q: Queued,
    rays: SceneRays,
    hit: CacheHitShading,
    atlas: TraceAtlas,
    lit: LitListResources,
  ) => {
    // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
    // next write made one, at each image.
    nameCacheHitShaded(identity.next, kernels, s, q, rays, hit, atlas, lit)
    const scene = sceneGroup(cacheLitSceneLayout(device), rays.sceneTrace, CACHE_TRACED_SCENE.first)
    if (identity.moved() || !groups)
      groups = cacheHitShadedGroups(device, wiring, s, q, rays, hit, atlas, lit, scene)
    else groups.scene = scene
    const run = runOf(kernels, lit, groups, hit.settings.bucket)
    run.grid = hit.lightGrid
    return run
  }
}
