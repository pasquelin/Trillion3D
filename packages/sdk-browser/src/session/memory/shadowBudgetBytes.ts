import { BOUNCE_SETTINGS } from '../../../../sdk-core/src/bounce/contracts.ts'
import { tableBytes, tableExtent } from '../../lighting/bounce/atlas.ts'
import {
  pagedShadowCoverModeOfSettings,
  pagedShadowLayout,
} from '../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowResourceBytes } from '../../lighting/shadows/pagedShadow/layoutBytes.ts'
import {
  PAGED_SHADOW_RENDER_RECORD_BYTES,
  pagedShadowRecordCapacity,
} from '../../lighting/shadows/pagedShadow/constants.ts'
import { readSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SHADOW_RULES } from '../../../../sdk-core/src/contracts/shadowOptions.ts'
import { cutListCaps } from '../../geometry/dag/lists/cutListCaps.ts'
import { MIB } from '../../../../math/src/constants.ts'
import { alignUp } from '../../../../math/src/scalar/integers.ts'

/**
 * The paged shadow maps of one sun at the default pool — `pagedShadowLayout({ coverMode: 'suns',
 * fullMapCapacity: 63, sunMapCapacity: 18 })`, one page-table row (`fullMapsFor`) and 4096 pool
 * pages in two
 * slices; a device whose binding holds fewer draws a smaller pool, a higher level asks the budget's
 * room for its pool (`ActiveGpuMemory.shadowReserve`) —, its receiver cover the one the default settings make,
 * the suns' alone (`shadowUseReceiverMaskDirectional` on, `shadowUseReceiverMaskLocal` off; a higher level
 * that asks every map's asks the room, as it asks its pool): every buffer of the set
 * (`pagedShadowResourceBytes`, `../../lighting/shadows/pagedShadow/layoutBytes.ts`), the raster's two record lists
 * — the cull's and the same sorted by tier — at the records its rule gives them
 * (`pagedShadowRecordCapacity`, `../../lighting/shadows/pagedShadow/constants.ts`): the cut's cap of visible clusters
 * times the raster's indirection multiplier, both at their defaults.
 *
 * The projection's mask, sized by the canvas, is a frame target. Only the shadows' size modules,
 * never a pass: the core holds this budget, and no shadow pass (`scripts/build/not-in-core.ts`).
 */
function oneSunShadowMaps() {
  const coverMode = pagedShadowCoverModeOfSettings((key) => readSetting(SHADOW_RULES, {}, key))
  const layout = pagedShadowLayout({ coverMode, fullMapCapacity: 63, sunMapCapacity: 18 })
  const records = pagedShadowRecordCapacity(
    cutListCaps().visible,
    readSetting(SHADOW_RULES, {}, 'shadowRasterIndirectionMultiplier'),
  )
  const lists = records * 2 * PAGED_SHADOW_RENDER_RECORD_BYTES
  return { layout, bytes: pagedShadowResourceBytes(layout) + lists }
}

/**
 * THE SHADOWS' GPU SHARE: the paged shadow maps of one sun at the default pool
 * (`oneSunShadowMaps`), rounded up to whole MiB. Derived from the maps' own sizes, so it
 * cannot drift from them; `session/world/budget.test.ts` holds it, within a MiB, to the same maps
 * summed again from their parts (`budget.fixture.ts`).
 */
export const SHADOW_POOL_BYTES = alignUp(oneSunShadowMaps().bytes, MIB)

/**
 * GPU bytes of the bounce probes' table, the one that names the probe each cell of the levels holds. Fixed
 * whatever the scene.
 */
export const BOUNCE_PROBE_BYTES = tableBytes(
  tableExtent(BOUNCE_SETTINGS.cascadeLevels * BOUNCE_SETTINGS.cascadeSize ** 3),
)
