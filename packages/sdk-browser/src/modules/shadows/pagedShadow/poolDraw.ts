import { PAGED_SHADOW_POOL_PAGES } from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  pagedShadowLayout,
  type PagedShadowLayout,
  type PagedShadowResourceOptions,
} from '../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowResourceBytes } from '../../../lighting/shadows/pagedShadow/layoutBytes.ts'
import type { ShrunkPool } from '../../../session/memory/outOfMemory.ts'

/** The share of the pool asked that is its floor: no budget draws, and no halving goes, under it. */
const PAGED_SHADOW_POOL_FLOOR_SHARE = 8

/** The fewest pool pages a set of `options` is drawn at: the eighth of the pages asked. */
export const pagedShadowPoolFloor = (options: PagedShadowResourceOptions) =>
  (options.poolPages ?? PAGED_SHADOW_POOL_PAGES) / PAGED_SHADOW_POOL_FLOOR_SHARE

/** A set drawn within a byte budget (`pagedShadowPoolWithin`): its layout, and the bytes it holds. */
type PagedShadowPool = ShrunkPool & { layout: PagedShadowLayout }

/**
 * The set of `options` that `budgetBytes` holds, as a page pool under pressure is
 * held whole and its pages made coarser: the
 * most pool pages among `options.poolPages` (4096 by default) and its halves down to an
 * eighth whose every buffer fits (`pagedShadowResourceBytes`); `undefined` when not even the eighth does.
 * A pool short of the pages asked is `ceiling`, `minimum` at the eighth.
 */
export function pagedShadowPoolWithin(
  budgetBytes: number,
  options: PagedShadowResourceOptions,
): PagedShadowPool | undefined {
  const asked = options.poolPages ?? PAGED_SHADOW_POOL_PAGES
  for (let pages = asked, floor = pagedShadowPoolFloor(options); pages >= floor; pages /= 2) {
    const pool = pagedShadowPoolAt(budgetBytes, options, pages)
    if (pool.allocatedBytes <= budgetBytes) return pool
  }
  return undefined
}

/** The set of `options` at `pages` pool pages, drawn for `budgetBytes`. */
function pagedShadowPoolAt(
  budgetBytes: number,
  options: PagedShadowResourceOptions,
  pages: number,
): PagedShadowPool {
  const asked = options.poolPages ?? PAGED_SHADOW_POOL_PAGES
  const layout = pagedShadowLayout({ ...options, poolPages: pages })
  const clamp =
    pages === asked ? null : pages <= pagedShadowPoolFloor(options) ? 'minimum' : 'ceiling'
  return { layout, budgetBytes, allocatedBytes: pagedShadowResourceBytes(layout), clamp }
}

/** The shadow pool's draw rule, as the one halving rule reads it (`halvedPool`,
 *  `../../../session/memory/outOfMemory.ts`): the set `pagedShadowPoolWithin` draws for a budget, and below the eighth,
 *  the eighth — the floor, which no halving goes under. */
export const pagedShadowPoolDraw =
  (options: PagedShadowResourceOptions) =>
  (budgetBytes: number): PagedShadowPool =>
    pagedShadowPoolWithin(budgetBytes, options) ??
    pagedShadowPoolAt(budgetBytes, options, pagedShadowPoolFloor(options))
