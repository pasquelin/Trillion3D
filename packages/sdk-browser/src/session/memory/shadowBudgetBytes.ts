import { MIB } from '../../../../math/src/constants.ts'

/**
 * THE SHADOWS' GPU SHARE: the paged shadow maps of one sun at the default pool, rounded up to whole
 * MiB — every buffer of the set and the raster's two record lists, its receiver cover the suns'
 * alone, as the default settings make it; a device whose binding holds fewer draws a smaller pool,
 * a higher level asks the budget's room for its pool (`ActiveGpuMemory.shadowReserve`), and the
 * projection's mask, sized by the canvas, is a frame target. Declared, not derived where the core
 * reads it: the maps' layout and size modules are the shadows' own, which the core never holds
 * (`scripts/build/not-in-core.ts`). `shadowBudgetBytes.test.ts` holds it equal to the same maps
 * summed from their layout, so a layout that moves turns it red, never the share silently.
 */
export const SHADOW_POOL_BYTES = 912 * MIB

/**
 * GPU bytes of the bounce probes' table, the one that names the probe each cell of the levels
 * holds: fixed whatever the scene. Declared, as `SHADOW_POOL_BYTES` is, and held by
 * `session/world/budget.test.ts` equal to the table's own size, a city's cascades or a room's.
 */
export const BOUNCE_PROBE_BYTES = 1_769_472
