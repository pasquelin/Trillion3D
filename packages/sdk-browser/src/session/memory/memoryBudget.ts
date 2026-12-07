import { checkBudget } from './pools.ts'
import {
  DEFAULT_GEOMETRY_POOL_BUDGET,
  DEFAULT_TEXTURE_POOL_BUDGET,
} from '../../../../sdk-core/src/contracts/poolBudgets.ts'
import { effectChainBytesAt } from '../../modules/effects/world/engine.ts'
import { admittedPools, validateActiveMemory, type ActiveGpuMemory } from './activeMemory.ts'
import { SHADOW_POOL_BYTES, BOUNCE_PROBE_BYTES } from './shadowBudgetBytes.ts'
import { effectTargetReserve } from './effectReserve.ts'

/** The largest canvas a budget declares: the effect chain's targets are reserved at its size. */
export interface BudgetCanvas {
  /** Width in pixels of the drawing buffer. */
  readonly width: number
  /** Height in pixels of the drawing buffer. */
  readonly height: number
}

/** The largest canvas a budget declares by default, in pixels of the drawing buffer: 3840 × 2160. */
export const DEFAULT_BUDGET_CANVAS: BudgetCanvas = Object.freeze({ width: 3840, height: 2160 })
/**
 * Bytes by which a chain's targets on a `width × height` image pass the reserve of the declared
 * `canvas`, by the same rule; 0 within it. The chain still draws the whole image: the excess is
 * only said (`effect-targets-over-budget`).
 */
export const effectTargetExcess = (width: number, height: number, canvas: BudgetCanvas) =>
  Math.max(0, effectChainBytesAt(width, height) - effectTargetReserve(canvas))
/** What no session holds yet: the default total is then its fixed shares and pools alone. */
export const NOTHING_HELD: ActiveGpuMemory = Object.freeze({
  frameTargets: 0,
  frameShare: 0,
  shadowPool: 0,
  shadowReserve: 0,
  bounceProbes: 0,
  effectTargets: 0,
  geometryMinimum: 0,
  textureMinimum: 0,
})
/**
 * The GPU total by default for a declared canvas: the fixed shares — the shadows
 * (`SHADOW_POOL_BYTES`), the bounce probes, the effect chain's targets on the declared canvas —, then
 * the two pools at their defaults, the geometry pool at the one the page asks (`geometryPool`).
 * Once a session said what it holds (`active`), each fixed share
 * is at least what it holds or reserves — the shadows still to be made (`shadowReserve`), a chain
 * on a canvas past the declared one —, the frame's share at the render scale's maximum on the real
 * canvas is added (`ActiveGpuMemory.frameShare`), so are the camera cut's tables
 * (`ActiveGpuMemory.cutTables`), the texture pool is at its floor where a scene's passes its
 * default — a pool is raised to its floor by its own rule (`admittedPools`) —, and the geometry
 * pool holds its default's streaming slots beside what it holds at its least
 * (`ActiveGpuMemory.geometryMinimum`, `geometryPoolFor`), each counted once. The frame at full
 * resolution is thus never what the pools leave: it is funded
 * before them, on any canvas, and follows it; so is what else is live beside them past that share
 * (`ActiveGpuMemory.frameTargets`): the total by default never falls under what the session holds,
 * so the pools stay at their defaults. It divides the pools and is never a ceiling on what the
 * session allocates (`sessionPools`): only a total the page sets presses the pools, and refuses.
 */
export function defaultGpuBudget(
  canvas: BudgetCanvas = DEFAULT_BUDGET_CANVAS,
  active: ActiveGpuMemory = NOTHING_HELD,
  geometryPool = DEFAULT_GEOMETRY_POOL_BUDGET,
) {
  return (
    Math.max(SHADOW_POOL_BYTES, active.shadowPool + active.shadowReserve) +
    BOUNCE_PROBE_BYTES +
    (active.cutTables ?? 0) +
    Math.max(effectTargetReserve(canvas), active.effectTargets) +
    Math.max(active.frameShare, active.frameTargets) +
    geometryPool +
    active.geometryMinimum +
    Math.max(DEFAULT_TEXTURE_POOL_BUDGET, active.textureMinimum)
  )
}

/**
 * One memory budget, split by a fixed rule — never by what the machine says it has:
 * - GPU: the shadows first (`SHADOW_POOL_BYTES`), what the paged shadow maps of one sun take at
 *   the default pool — their buffers and the raster's lists at their ceiling; then the bounce
 *   probes at their largest
 *   (`BOUNCE_PROBE_BYTES`), then the effect chain's targets on the declared `canvas`
 *   (`effectTargetReserve`, 3840 × 2160 by default); the rest in two halves, the geometry pool
 *   and the texture pool, each no larger than its ceiling: the texture pool's default, and the
 *   geometry pool the page asks (`geometryPool`, the default when it asks none), which the device's
 *   one storage binding holds (`geometryPoolCeiling`, `geometryPoolFor`). The three fixed shares never shrink: a total under them is
 *   refused by name. A total that leaves the other two less than their floors — the
 *   root cover, the texture tails — leaves them at those floors, which the pools' own clamps name.
 * - CPU: the decoded-page cache takes it all (`pageCache.ts`), the session's manifest tables and
 *   transfer queue reserved off it.
 *   The cut's host tables — the GPU cut publication's host mirrors: group closure, the rule's
 *   readiness, the residency sets and the cut's differences, sized by what the view asks for and
 *   the pool holds — are held in the cache's share too: the session reserves their bytes there
 *   (`hostTableBytes`, the streamer's `reserve`), told by each frame, and the cache's entries keep
 *   the rest: the decoded pages and texture levels under one budget.
 * With a session's `active` memory, each share is what it holds — the frame's targets with what
 * else is live beside the pools (`frameTargets`) —, without one what it reserves (`fixedShares`),
 * and the two pools the rest, less the shadows still to be made (`shadowReserve`), within their
 * floors and ceilings (`admittedPools`). At a canvas's default total (`defaultGpuBudget`), which funds the
 * frame at full resolution before the pools, the split gives each pool its own default while what
 * else is live fits in what the shares leave unused.
 */
export function splitMemoryBudget(
  gpu: number,
  cpu: number,
  canvas: BudgetCanvas = DEFAULT_BUDGET_CANVAS,
  active?: ActiveGpuMemory,
  geometryPool = DEFAULT_GEOMETRY_POOL_BUDGET,
) {
  checkBudget(gpu, 'INVALID_GPU_BUDGET')
  checkBudget(cpu, 'INVALID_CPU_BUDGET')
  checkBudget(canvas.width, 'INVALID_BUDGET_CANVAS')
  checkBudget(canvas.height, 'INVALID_BUDGET_CANVAS')
  if (active) validateActiveMemory(active)
  const { held, ...shares } = fixedShares(canvas, active)
  // The fixed shares never shrink: a total under them is refused by name.
  if (gpu < shares.fixed) throw new Error('GPU_BUDGET_UNDER_SHADOW_POOL')
  return {
    ...shares,
    ...admittedPools(
      gpu - shares.fixed,
      held.geometryMinimum,
      held.textureMinimum,
      geometryPool,
      DEFAULT_TEXTURE_POOL_BUDGET,
      held.shadowReserve,
    ),
    pageCache: cpu,
  }
}

/**
 * The shares a split funds before the pools, and their sum (`fixed`): what a session holds
 * (`active`), else what one reserves on the declared `canvas` — the shadows (`SHADOW_POOL_BYTES`),
 * the bounce probes, the effect chain's targets, no frame target, no pool floor. One reading for
 * a session and for none: the pools are then the rest, by the one admission rule (`admittedPools`).
 */
function fixedShares(canvas: BudgetCanvas, active?: ActiveGpuMemory) {
  const held = active ?? {
    ...NOTHING_HELD,
    shadowPool: SHADOW_POOL_BYTES,
    bounceProbes: BOUNCE_PROBE_BYTES,
    effectTargets: effectTargetReserve(canvas),
  }
  // The camera cut's tables, as a session holds and asks them (`ActiveGpuMemory.cutTables`).
  const cutTables = held.cutTables ?? 0
  const { shadowPool, bounceProbes, effectTargets, frameTargets } = held
  const fixed = shadowPool + bounceProbes + cutTables + effectTargets + frameTargets
  return { held, shadowPool, bounceProbes, cutTables, effectTargets, frameTargets, fixed }
}
