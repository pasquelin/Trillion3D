import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { defaultViewProbes } from '../../../../../sdk-core/src/bounce/viewProbeResolve.ts'
import { createBounceCascades } from '../../../../../sdk-core/src/bounce/cascades.ts'
import { BOUNCE_SETTINGS, type BounceShape } from '../../../../../sdk-core/src/bounce/contracts.ts'
import { tableBytes, tableExtent } from '../../../lighting/bounce/atlas.ts'
import { ensureBounceFits } from '../../../lighting/bounce/limits.ts'
import { createBouncePool } from '../pool/pool.ts'
import type { PoolStats } from '../../../lighting/bounce/pool/marks.ts'
import { POOL_SLOT, poolShapeOf, poolWorkWords } from '../../../lighting/bounce/pool/poolLayout.ts'
import { PROBE_QUEUE_WORDS } from './probeQueueWgsl.ts'
import { lightAtlasFormat, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { createCacheKernels } from '../cache/cacheKernels.ts'
import type { CacheHitShading } from '../cache/cacheHitShaded.ts'
import { createProbeCache, type AfterUpdate } from '../cache/probeCache.ts'
import { createProbeStorage } from './probeStorage.ts'
import { createPlacementFollow } from './probeSync.ts'
import { createProbeEncoder, type ProbeParts, type ProbeScene } from './probeEncode.ts'

export type GpuBounceProbes = Awaited<ReturnType<typeof createGpuBounceProbes>>

/** What a cache of probes is made to: the shape of its levels and pool, and whether the image's surfaces mark its cells (the world's probes) or
 *  only the engine's other passes do (a cache of its own, like the translucent light volume's). */
export interface ProbeOptions {
  shape?: BounceShape
  surfaceMarks?: boolean
  /** A pass that follows each update of the probe cache's maps (`AfterUpdate`): the diffuse grid's maps. */
  afterUpdate?: AfterUpdate
  /** A pass that runs before the probes queued are traced (`createProbeCache`'s `before`): the diffuse grid's move of its probes. */
  beforeUpdate?: AfterUpdate
  /** Whether the cells take adaptive probes where the pixels miss the interpolation (`diffuseGridAdaptivePlacement`): the diffuse grid's cache alone. */
  adaptive?: boolean
  /** Whether the pool takes its slots and its budget in order (`PoolParts.ordered`): in reference mode, for an image that repeats. */
  ordered?: boolean
  /** The image's noise phase, read at each encode (`lightingPhase`): the rays, the marks and the cache's dither turn on it, so that a
   *  view at rest holds the noise of its canonical phase whatever image the probes were rigged at; the pool's own image count, which
   *  started at the rig, where none is named. */
  phase?: () => number
}

/**
 * What the probes are made of: the levels around the eye, the cell table and the levels' uniform, the pool and the probe cache's
 * kernels — the storage released whole when one of them fails to build.
 */
async function createProbeRig(
  device: GPUDevice,
  bounds: readonly number[],
  light: LightAtlasFormat,
  { shape = BOUNCE_SETTINGS, surfaceMarks = true, adaptive = false, ordered = false }: ProbeOptions,
) {
  const cascades = createBounceCascades(bounds, shape)
  const extent = tableExtent(cascades.levels.length * cascades.cells)
  const queueBytes = cascades.probes * PROBE_QUEUE_WORDS * 4
  const pool = poolShapeOf(cascades)
  ensureBounceFits(device, extent, queueBytes, [
    { name: 'pool slots', bytes: cascades.probes * POOL_SLOT.words * 4 },
    { name: 'pool table', bytes: pool.tableTexels * 16 },
    { name: 'pool work', bytes: poolWorkWords(cascades.probes) * 4 },
    { name: 'marks', bytes: pool.markWords * 4 },
  ])
  const storage = createProbeStorage(device, cascades, queueBytes, extent)
  const { uniform, queue, table, view } = storage
  const release = () => {
    uniform.dispose()
    for (const resource of [queue, table]) resource.destroy()
  }
  // The cache's kernels and the pool compiled side by side, never one waiting for the other's answer;
  // the pool made when the kernels fail is let go with the storage.
  const [kernels, made] = await Promise.allSettled([
    createCacheKernels(device, light),
    createBouncePool(device, cascades, {
      grid: uniform.buffer,
      published: view,
      queue,
      surfaceMarks,
      adaptive,
      ordered,
    }),
  ])
  if (kernels.status === 'rejected' || made.status === 'rejected') {
    if (made.status === 'fulfilled') made.value.dispose()
    release()
    throw kernels.status === 'rejected' ? kernels.reason : (made as PromiseRejectedResult).reason
  }
  const cacheKernels = kernels.value,
    bouncePool = made.value
  return { cascades, uniform, queue, view, extent, pool: bouncePool, cacheKernels, release }
}

/** What the probes answer to the frame: their cascades, their encode, their statistics and their cell table. */
function probeApi(
  rig: Awaited<ReturnType<typeof createProbeRig>>,
  cache: ReturnType<typeof createProbeCache>,
  encoder: ReturnType<typeof createProbeEncoder>,
  follow: ReturnType<typeof createPlacementFollow>,
  settings: () => ViewProbeSettings,
) {
  const { cascades, pool, uniform } = rig
  const stats: PoolStats = pool.stats
  return {
    cascades,
    /** The image's viewpoint and the pre-exposure its light is cached under, taken before anything reads the levels or the cache this
     *  image: the maps made or given back — a closed series finds work when they are made — and the levels re-centred on it. `hit` is the image's hit shading for the cache (`null` where the settings do not light the hits: the cache gives its hit shading back; `undefined` where the image has no information: the cache keeps it). */
    track(viewpoint: ArrayLike<number>, preExposure: number, hit?: CacheHitShading | null) {
      cache.follow(settings(), preExposure, hit)
      encoder.follow(viewpoint)
    },
    /** The image's probe pass, once `track` has taken its viewpoint (`probeEncode.ts`). */
    encode: encoder.encode,
    restart: encoder.restart,
    inputsMoved: encoder.inputsMoved,
    inputsSettling: encoder.inputsSettling,
    viewDrawn: pool.viewDrawn,
    viewLeft: pool.viewLeft,
    viewAwaited: pool.viewAwaited,
    workingFor: pool.workingFor,
    discard: encoder.discard,
    resume: encoder.resume,
    get working() {
      return encoder.working
    },
    /** The probes the last pass that came back queued (the statistics come back a few images late). */
    get lastProbes() {
      return pool.stats.queued
    },
    /** The placements moved or arrived: the series restarted (`probeSync.ts`), whether any did; `placements`: how many held a box then. */
    sync: follow.sync,
    placements: () => follow.boxes.placements,
    /** The pool's last statistics that came back: probes alive, those holding nothing yet — zero once every cell the image reads
     *  holds a map —, those that still refine (owing a trace of the first round or of the second since the last change or move), marks refused for want of a probe, probes queued, cells marked (`pool/pool.ts`). */
    stats,
    /** The buffers an adaptive pool's pixels read and write (`BouncePool.adaptive`): the slots, the adaptive probes of each entry and the interpolation misses. */
    adaptive: pool.adaptive,
    uniform: uniform.buffer,
    /** The probe cache: the maps of the light by direction in every probe, which the view probes read. */
    cache,
    /** The cell table, which the passes that look for the probe of a cell read (`../../../lighting/bounce/atlas.ts`). */
    table: rig.view,
    /** What the probes weigh, as the budget funds them: the cell table's bytes. A part (`HeldAllocation`) with `dispose`:
     *  its release retires it whole with them (`retireDisposable`). */
    bytes: tableBytes(rig.extent),
    /** After the image's submit: its pool statistics. */
    submitted: () => pool.submitted(),
    /** The pool statistics in flight, landed (`BouncePool.settled`): what a flush waits for. */
    settled: () => pool.settled(),
    /** Destroys the pool, the cache and the cell table at once. */
    dispose: () => (pool.dispose(), cache.dispose(), rig.release()),
  }
}

/** The levels of probes around the eye, a pool of probes for the cells the image reads, a bounded count traced each image: the
 *  probe cache's maps, traced through the scene's world field, the light of their hits the surface atlas's. */
export async function createGpuBounceProbes(
  device: GPUDevice,
  /** The extent of the scene's placements: three lower bounds then three upper. */
  bounds: readonly number[],
  scene: ProbeScene,
  /** The declared-light buffer, read at each encode: it is replaced when the scene outgrows it. */
  lights: () => GPUBuffer,
  /** The settings the probe cache follows (the view probes', or a cache of its own), read at each image. */
  settings: () => ViewProbeSettings = defaultViewProbes,
  options: ProbeOptions = {},
) {
  const light = lightAtlasFormat(settings().cache.light, device.features)
  const rig = await createProbeRig(device, bounds, light, options)
  const { cascades, uniform } = rig
  const restartCache = { remade: () => undefined as void }
  const cache = createProbeCache(
    device,
    { light, kernels: rig.cacheKernels },
    {
      grid: uniform.buffer,
      table: rig.view,
      queue: rig.queue,
      slots: cascades.probes,
      offsets: rig.pool.adaptive.slots,
    },
    () => restartCache.remade(),
    options.afterUpdate,
    options.beforeUpdate,
  )
  const parts: ProbeParts = { cascades, pool: rig.pool, uniform, cache }
  const encoder = createProbeEncoder(parts, lights, settings, options.phase)
  restartCache.remade = encoder.discard
  const follow = createPlacementFollow({
    boxes: () => scene.boxes(),
    restart: encoder.restart,
  })
  return probeApi(rig, cache, encoder, follow, settings)
}
