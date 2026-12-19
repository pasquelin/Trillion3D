import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import {
  checkTexturePoolBudget,
  geometryRoomBytes,
  type GeometryPool,
  type MemoryBudgets,
  type MemoryBudgetsReport,
} from '../../session/memory/pools.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { behind } from '../../gpu/core/behind.ts'
import {
  geometryProbe,
  grantedGeometryPool,
  grantedTexturePool,
  probed,
  sameLayers,
  textureProbe,
} from '../../geometry/residency/poolGrants.ts'
import type { TexturePool } from '../../geometry/residency/memoryBudgets.ts'
import { textureBudgetBeside, textureBytesBeside } from './besidePools.ts'
import { ledgerReplacing } from '../../gpu/core/deviceLedger.ts'
import { queueTableGrowth } from '../prepare/growthQueue.ts'
import { deviceRefusal, refusalNow, retryAt } from '../../gpu/core/refusal.ts'
import { POOL_LANES, type AtlasLanes, type PoolLane } from '../../materials/texture/blockFormats.ts'
import { stopped } from './lost.ts'
import type { GrownPages } from '../../geometry/pages/pool/resize.ts'
import { roundUpToSignificantBits } from '../../../../math/src/scalar/integers.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { texturesStream } from '../../modules/virtualTextures/session/engine.ts'

/**
 * Changes memory pools mid-session without emptying what they hold: pages and tiles that fit in
 * the new pool are copied there on the GPU, only those that no longer fit leave, and the image
 * stays complete throughout the setting. A value that cannot be held is brought back to what can,
 * and the report says why (`clamp`). A pool the device refuses is drawn smaller, and one it refuses
 * even at its floor keeps what it holds (`poolGrants.ts`): out of memory is absorbed here, never
 * handed to the frame. The new pool is probed while the old one lives, and the copy holds both at once
 * (`transientBytes`): that peak is what the device granted, before any page moves.
 */
export async function setWebgpuMemoryBudgets(
  rt: WebgpuPagesRuntime,
  budgets: MemoryBudgets,
  origin: 'host' | 'prepare-targets' = 'host',
): Promise<MemoryBudgetsReport> {
  const { setup, run, diag } = rt
  const started = cpuNow()
  const before = { pages: residentPages(rt), tiles: residentTiles(rt) }
  // A pool is replaced only by one the device grants; none granted, even at its floor, and the pool
  // in place stays.
  const device = rt.gpu.device
  // Tiles first: their copy is synchronous, the pages' waits for in-flight loads.
  const evictedTiles =
    budgets.texturePoolBytes === undefined
      ? 0
      : await setTextureBudget(rt, device, budgets.texturePoolBytes)
  const geometry =
    budgets.geometryPoolBytes === undefined
      ? { evictedPages: 0, transientBytes: 0 }
      : await setGeometryBudget(rt, device, budgets.geometryPoolBytes)
  // Origin of the resource change: what the image holds has changed place or size.
  run.gate.resourcesChanged(CAUSE.memoryBudget)
  // Set while prepare runs, a budget is only recorded: the report waits for prepare, and names the
  // pools the device grants. A prepare that fails reports its own failure.
  if (origin === 'host') await setup.preparing
  const report = {
    geometryPool: setup.geometryPool,
    texturePool: setup.texturePools?.pool ?? null,
    evictedPages: geometry.evictedPages,
    evictedTiles,
    residentPages: { before: before.pages, after: residentPages(rt) },
    residentTiles: { before: before.tiles, after: residentTiles(rt) },
    durationMs: msSince(started),
    transientBytes: geometry.transientBytes,
  }
  diag.engineDiagnostic('memory-budgets', 'Memory pools set', report)
  return report
}

type Device = WebgpuPagesRuntime['gpu']['device']
const residentTiles = ({ vis }: WebgpuPagesRuntime) =>
  vis.textures
    ? [...vis.textures.color.pools, ...vis.textures.data.pools].reduce(
        (total, pool) => total + pool.resident,
        0,
      )
    : 0
const residentPages = ({ gpu }: WebgpuPagesRuntime) => gpu.cache?.stats().residentPages ?? 0

/** Whether `pool` takes a layer off a lane of pages another world's session also sits on. */
function shrinksShared({ setup, vis }: WebgpuPagesRuntime, pool: TexturePool) {
  const held = setup.texturePools?.pool.layers
  if (!held || (vis.textures?.residency?.seats ?? 1) < 2) return false
  return (['color', 'data'] as const).some((kind) =>
    POOL_LANES.some((lane) => pool.layers[kind][lane] < held[kind][lane]),
  )
}

/** The texture pool drawn again for `budget`, its lanes no larger than they are — the budget is
 *  room to grow into (`followTexturePressure`) —; the tiles it evicted. */
async function setTextureBudget(rt: WebgpuPagesRuntime, device: Device, budget: number) {
  const { setup, vis, run, diag } = rt
  checkTexturePoolBudget(budget)
  const pools = setup.texturePools
  // Before prepare nothing is granted yet: the budget is kept, and prepare draws it.
  if (!pools) {
    setup.texturePoolBudget = budget
    return 0
  }
  // A live texture's working texture (#362) is texture memory too: the pool is drawn from what
  // the budget leaves it, the budget recorded staying the one declared.
  const { live, bytes, deducted } = textureBudgetBeside(rt, budget)
  pools.liveBytes = live
  const held = pools.pool.layers,
    drawn = { poolFor: (budgetBytes: number) => pools.poolFor(budgetBytes, held) }
  let pool: TexturePool | undefined = drawn.poolFor(bytes)
  // Pages other worlds sit on (`../prepare/joinTextures.ts`) never shrink for one world's budget:
  // they keep the tiles the others read, the budget recorded is the one declared.
  if (shrinksShared(rt, pool)) {
    setup.texturePoolBudget = budget
    return 0
  }
  if (!sameLayers(pool, pools.pool) && vis.textures && device && !run.lost) {
    const probe = textureProbe(device, pools.encoding)
    pool = await probed(grantedTexturePool(device, bytes, drawn, diag.engineDiagnostic, probe))
  }
  if (!pool) return 0
  const evictedTiles = vis.textures && !run.lost ? vis.textures.resize(pool.layers) : 0
  pools.pool = pool
  // What the device granted, not what was asked: a refusal keeps the budget in place.
  setup.texturePoolBudget = pool.budgetBytes + deducted
  return evictedTiles
}

/** The lanes of each atlas that refused an arrival (`WebgpuTileAtlas.takePressure`). */
type Pressed = Record<'color' | 'data', readonly PoolLane[]>

/**
 * THE TEXTURE POOL GROWS WHERE IT RUNS OUT OF PLACES. The pools are made at their floors
 * (`prepareWebgpuTextures`): the budget is room to grow into, never bytes taken up front. A lane
 * whose arrivals found no place since the last image (`WebgpuTileAtlas.takePressure`: every place
 * of its pool read of late) grows by one layer, the least a pool grows by, within the share the
 * budget gives it — the pool replaced as `setMemoryBudgets` replaces it, tiles kept, out of memory
 * absorbed — and again at each image it is still short. A growth the device or the budget refuses
 * keeps the pool in place and waits as every refusal does (`TexturePools.refusal`). One growth at
 * a time, queued behind the layers' and the lanes' (`queueTableGrowth`). Returns the growth in
 * flight, which a pose barrier waits for (`../../modules/virtualTextures/barrier/converge.ts`). A
 * session that streams nothing (`texturesStream`) grows none, the pressure left to a world on the
 * same pages that streams, and answers the growth begun before it stopped.
 */
export function followTexturePressure(rt: WebgpuPagesRuntime) {
  const { setup, vis, run } = rt,
    pools = setup.texturePools,
    streamer = vis.textures
  if (!pools || !streamer || run.lost) return
  // A growth begun before the stream stopped is still the barrier's to wait for: it resizes the
  // pool.
  if (!texturesStream(rt)) return pools.growing
  const color = streamer.color.takePressure(),
    data = streamer.data.takePressure()
  if (pools.growing || (!color.length && !data.length)) return pools.growing
  if (pools.refusal && refusalNow() < retryAt(pools.refusal)) return
  pools.growing = queueTableGrowth(rt, () => growTexturePool(rt, { color, data }))
    .catch((error) => rt.diag.diagnosticFailure('texture-pool-growth', error))
    .finally(() => (pools.growing = undefined))
  return pools.growing
}

/** `followTexturePressure`'s growth: the pool drawn with each pressed lane one layer larger,
 *  within the budget's share, probed beside the one in place before any tile moves, then put in
 *  place. */
async function growTexturePool(rt: WebgpuPagesRuntime, pressed: Pressed) {
  const { setup, vis, gpu, run, diag } = rt,
    pools = setup.texturePools,
    streamer = vis.textures,
    device = gpu.device
  if (!pools || !streamer || !device || stopped(rt)) return
  const previous = pools.pool,
    budget = setup.texturePoolBudget,
    { bytes } = textureBudgetBeside(rt, budget),
    share = pools.poolFor(bytes).layers,
    held = previous.layers
  const reach: AtlasLanes = { color: { ...held.color }, data: { ...held.data } }
  let grows = false
  for (const kind of ['color', 'data'] as const)
    for (const lane of pressed[kind])
      if (held[kind][lane] < share[kind][lane]) {
        reach[kind][lane] = held[kind][lane] + 1
        grows = true
      }
  if (!grows) return
  const pool = pools.poolFor(bytes, reach),
    refuse = () => (pools.refusal = deviceRefusal(refusalNow(), pools.refusal))
  const granted = await probed(
    grantedTexturePool(
      device,
      0,
      { poolFor: () => pool },
      diag.engineDiagnostic,
      textureProbe(device, pools.encoding),
    ),
  )
  if (stopped(rt)) return
  // A budget or a pool set while the device granted the probe is the later word: asked again by
  // the pressure that remains.
  if (pools.pool !== previous || setup.texturePoolBudget !== budget) return
  if (!granted) return void refuse()
  try {
    streamer.resize(granted.layers)
  } catch (error) {
    refuse()
    throw error
  }
  pools.refusal = undefined
  pools.pool = granted
  run.gate.resourcesChanged(CAUSE.texturePoolGrown)
  diag.engineDiagnostic('texture-pool-grown', 'A texture pool grew where it ran out of places', {
    layers: granted.layers,
    allocatedBytes: granted.allocatedBytes,
    budgetBytes: granted.budgetBytes,
    clamp: granted.clamp,
  })
}

/** Whether the pool drawn as `drawn` lays the cache out anew: other slots, pages joining
 *  (`grown`), or a buffer past `room`, what its budget gives it now (`geometryRoomBytes`). */
const relaid = (rt: WebgpuPagesRuntime, drawn: GeometryPool, room: number, grown?: GrownPages) =>
  drawn.slots !== rt.setup.slots || !!grown || (rt.gpu.cache?.buffer.size ?? 0) > room

/** `drawn` as the session holds it: its bytes its cache's buffer's, room past its layout included —
 *  what the admission and the metrics count (`targetFunding.ts`, `metrics.ts`). */
const heldPool = ({ gpu, run }: WebgpuPagesRuntime, drawn: GeometryPool): GeometryPool =>
  gpu.cache && !run.lost ? { ...drawn, allocatedBytes: gpu.cache.buffer.size } : drawn

/** The geometry pool drawn again for `budget`. The pages that joined the catalogue (`grown`) lay out
 *  its cache anew, in place, whatever the slots: in the buffer it holds where they fit the room its
 *  budget gives it, with no probe and no copy (`resizedBytes`, `geometryRoomBytes`). */
async function setGeometryBudget(
  rt: WebgpuPagesRuntime,
  device: Device,
  budget: number,
  grown?: GrownPages,
) {
  const { setup, gpu, run, diag } = rt
  let evictedPages = 0,
    transientBytes = 0,
    applied = !grown
  // The streaming slots take the whole budget (`../../session/memory/pools.ts`).
  let pool: GeometryPool | undefined = setup.geometryPoolFor(budget)
  const cache = gpu.cache,
    room = (drawn: GeometryPool) => geometryRoomBytes(drawn, device?.limits)
  if (pool && relaid(rt, pool, room(pool), grown) && cache && device && !run.lost) {
    // The buffer a drawn pool lays the cache out in: the probe stands for it beside the one in
    // place (`ledgerReplacing`), and none is asked where the cache keeps its buffer.
    const held = cache.buffer.size,
      next = (drawn: GeometryPool) =>
        cache.resizedBytes(drawn.slots, grown, drawn.roots, room(drawn))
    const bare = geometryProbe(device, next)
    const probe = (drawn: GeometryPool) => ledgerReplacing(device, held, () => bare(drawn))
    if (next(pool) !== held)
      pool = await probed(
        grantedGeometryPool(device, budget, setup.geometryPoolFor, diag.engineDiagnostic, probe),
      )
  }
  if (pool && relaid(rt, pool, room(pool), grown) && gpu.cache && !run.lost) {
    const before = gpu.cache.buffer
    // The root cover keeps its place before any other page, in the root region's grains: the pool
    // never goes below it, and a cut can only be completed from it. The buffer grows into the
    // room the pool's budget gives it.
    const evicted = await gpu.cache.resize(pool.slots, grown, pool.roots, room(pool))
    applied = true
    // The copy holds both buffers at once; a buffer kept holds none beside it.
    if (gpu.cache.buffer !== before) transientBytes = before.size + gpu.cache.buffer.size
    // A pinned page that has just been evicted is told by the cache: the pin step puts it back in
    // the queue if the image still keeps it.
    evictedPages = evicted.length
  }
  if (pool) setup.geometryPool = heldPool(rt, pool)
  return { evictedPages, transientBytes, applied }
}

/**
 * The geometry pool drawn again for the pages that joined the session's catalogue
 * (`catalogueGrowth.ts`): its budget kept, its cache laid out for them in place — every page it
 * holds where it was, or moved on the GPU. True once the cache holds them; false where the device
 * refuses the pool, which keeps the one in place.
 */
export function growWebgpuPagePool(rt: WebgpuPagesRuntime, grown: GrownPages) {
  const queued = waitingGrowth.get(rt)
  if (queued) {
    const { pages } = queued
    pages.pageBytes = Math.max(pages.pageBytes, grown.pageBytes)
    for (const [unit, width] of grown.widths) pages.widths.set(unit, width)
    return queued.done
  }
  const joined = { pageBytes: grown.pageBytes, widths: new Map(grown.widths) }
  const done = behind(rt.run.funding, () => {
    waitingGrowth.delete(rt)
    return setGeometryBudget(rt, rt.gpu.device, rt.setup.geometryPool.budgetBytes, joined).then(
      (report) => report.applied,
    )
  })
  waitingGrowth.set(rt, { pages: joined, done })
  return done
}

/** The growth of each session waiting for its turn (`growWebgpuPagePool`): the joins that ask one
 *  meanwhile add their pages to it. A layout waits for the pool's loads in flight
 *  (`resizeBehind`): one a join would hold each join behind the cover reads of the one before. */
const waitingGrowth = new WeakMap<
  WebgpuPagesRuntime,
  { pages: { pageBytes: number; widths: Map<string, number> }; done: Promise<boolean> }
>()

/**
 * The ROOT REGION grown for `short` root pages more than its grains hold
 * (`../../geometry/pages/pool/placement.ts`): HLOD cells hold more root pages than it has room
 * for. One growth at a
 * time; the pages wait for it. A device that refuses it keeps the region in place, and the region
 * grows no more: the pages it lacks room for wait, said by name.
 */
export function growWebgpuRootRegion(rt: WebgpuPagesRuntime, short: number) {
  const { setup, diag } = rt,
    held = setup.geometryPool.roots.slots
  const grains = Math.min(roundUpToSignificantBits(held + short, 2), setup.rootRegion.most)
  if (setup.rootGrowth || grains <= held) return
  setup.geometryShape.rootPages = grains
  const budget = setup.geometryPool.budgetBytes
  setup.rootGrowth = behind(rt.run.funding, async () => {
    await setGeometryBudget(rt, rt.gpu.device, budget)
    const granted = setup.geometryPool.roots.slots
    if (granted >= grains) return
    setup.geometryShape.rootPages = granted
    setup.rootRegion.most = granted
    diag.engineDiagnostic('root-region-refused', 'The root region could not grow', {
      asked: grains,
      held: granted,
    })
  })
    .catch((error) => diag.diagnosticFailure('root-region-growth', error))
    .finally(() => (setup.rootGrowth = undefined))
}

/**
 * A texture turned live (#362) since the pool was drawn: the pool is drawn again under the same
 * budget, less the bytes held beside it, as
 * `setMemoryBudgets` draws it — tiles kept, out of memory absorbed. Once per change; a still scene
 * reads one number.
 */
export function followLiveTextures(rt: WebgpuPagesRuntime) {
  const pools = rt.setup.texturePools,
    live = textureBytesBeside(rt)
  if (!pools || live === (pools.liveBytes ?? 0)) return
  setWebgpuMemoryBudgets(rt, { texturePoolBytes: rt.setup.texturePoolBudget }).catch((error) =>
    rt.diag.diagnosticFailure('texture-live-budget', error),
  )
}
