// The geometry pages' pool as the public API names it (`../../../index.ts`): the cache a
// session's pages live in, a resident page, the eviction order, the pages' homes and the holes
// they leave, the pool grown, the roots' slots.
export { createGpuPageCache, type GpuPageCacheOptions } from './pages.ts'
export type { ResidentPage } from './types.ts'
export type { EvictionOrder } from './eviction.ts'
export type { HomeHole, PageHome, PageHomes, PageUnit, PageUnitsOf } from './homes.ts'
export type { GrownPages } from './resize.ts'
export type { RootSlots } from './placement.ts'
