import { clamp } from '../../../../math/src/scalar/reals.ts'

/** Actual active allocations admitted by the existing global split. Shadow bytes
 * include static/request storage once, plus held batch buffers. Frame
 * targets include the other live views and the proposed replacement of this view.
 * Minima come from the existing poolFor(1) rules, including vertex/live storage: the texture
 * pool's lies within its budget, the geometry pool's beside it (`geometryMinimum`). */
export interface ActiveGpuMemory {
  frameTargets: number
  /** The frame's share of a default total (`defaultGpuBudget`): the drawn view's targets at the
   *  render scale's maximum — their history and display layers with them — and the other views'
   *  as they hold them, measured by the functions that allocate them. */
  frameShare: number
  shadowPool: number
  /** Shadows still to be made, the first set of the paged shadow maps (`pagedShadowReserveBytes`): taken
   *  from the pools' room before they are granted, never under their floors — the set is drawn
   *  within what is left, smaller when it is short, and the frame is never refused for it. */
  shadowReserve: number
  bounceProbes: number
  effectTargets: number
  /** What the geometry pool holds beside the streaming slots its budget pays for
   *  (`geometryPoolFor`): the pool at its least — its root region, or the whole catalogue a pool
   *  of its root grains holds — and the vertex storage. */
  geometryMinimum: number
  textureMinimum: number
  /** The camera cut's tables, as they hold them and as the allocation in hand asks
   *  (`../../geometry/dag/resources.ts`): funded before the pools, as the frame's share is, at most
   *  `CUT_TABLE_BYTES` (`cutTableBytes.ts`). */
  cutTables?: number
  /** The largest geometry budget the device holds whole, past the pool's root region
   *  (`geometryBudgetCeiling`); absent where the device names no limit. */
  geometryCeiling?: number
}

/** The world's existing budget supplies this transaction to its rendering session. */
export type AdmitGpuMemory = ((active: ActiveGpuMemory) => {
  geometryPoolBytes: number
  texturePoolBytes: number
}) & {
  /** The ceiling on the session's live bytes, read immediately before each GPU allocation: the
   *  GPU total the page set, none while it set none (`sessionPools`). */
  readonly limit?: () => number | undefined
}

export function validateActiveMemory(active: ActiveGpuMemory) {
  for (const [name, bytes] of Object.entries(active))
    if (!Number.isSafeInteger(bytes) || bytes < 0)
      throw new Error(`INVALID_GPU_RESERVATION: ${name}=${bytes}`)
}

/** Divide only the unreserved bytes, honoring irreducible coverage before equal
 * shares. A minimum is never silently raised after this admission decision. A `reserve` takes
 * what the pools would hold above their floors — a byte each at least, the least budget a pool
 * takes —, never more. The geometry pool's share holds what it holds beside its budget
 * (`ActiveGpuMemory.geometryMinimum`) and the streaming slots of its budget, at most
 * `geometryCeiling` of them; its budget is that share less what lies beside, a byte at least —
 * the floor counted once, where a budget raised to it held it twice, once its streaming slots'
 * and once beside them. The texture pool's floor lies within its budget. */
export function admittedPools(
  available: number,
  geometryMinimum: number,
  textureMinimum: number,
  geometryCeiling: number,
  textureCeiling: number,
  reserve = 0,
) {
  const required = geometryMinimum + textureMinimum
  if (available < required)
    throw new Error(`GPU_BUDGET_UNDER_MINIMUM: available=${available}, required=${required}`)
  const floors = Math.max(1, geometryMinimum) + Math.max(1, textureMinimum)
  available = clamp(available - reserve, floors, available)
  const geometryMax = geometryMinimum + geometryCeiling
  const textureMax = Math.max(textureMinimum, textureCeiling)
  let geometryPool = clamp(Math.floor(available / 2), geometryMinimum, geometryMax)
  let texturePool = clamp(available - geometryPool, textureMinimum, textureMax)
  geometryPool = Math.min(geometryMax, available - texturePool)
  texturePool = Math.min(textureMax, available - geometryPool)
  return { geometryPool: Math.max(1, geometryPool - geometryMinimum), texturePool }
}
