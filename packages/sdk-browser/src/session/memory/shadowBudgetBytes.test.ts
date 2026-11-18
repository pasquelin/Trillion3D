// The GPU shares the core declares (`shadowBudgetBytes.ts`) against what they stand for, summed
// from the shadows' and the bounce's own size modules, which the core does not hold: a layout, a
// record size, a cap or a setting that moves turns a share red here, never the budget silently.
import test from 'node:test'
import assert from 'node:assert/strict'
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
import { BOUNCE_PROBE_BYTES, SHADOW_POOL_BYTES } from './shadowBudgetBytes.ts'

/** The paged shadow maps of one sun at the default pool — one page-table row and 4096 pool pages
 *  in two slices —, its receiver cover the one the default settings make: every buffer of the
 *  set (`pagedShadowResourceBytes`) and the raster's two record lists — the cull's and the same
 *  sorted by tier — at the records its rule gives them, the cut's cap of visible clusters times
 *  the raster's indirection multiplier, both at their defaults. */
function oneSunShadowMapBytes() {
  const coverMode = pagedShadowCoverModeOfSettings((key) => readSetting(SHADOW_RULES, {}, key))
  const layout = pagedShadowLayout({ coverMode, fullMapCapacity: 63, sunMapCapacity: 18 })
  const records = pagedShadowRecordCapacity(
    cutListCaps().visible,
    readSetting(SHADOW_RULES, {}, 'shadowRasterIndirectionMultiplier'),
  )
  return pagedShadowResourceBytes(layout) + records * 2 * PAGED_SHADOW_RENDER_RECORD_BYTES
}

test("the shadows' share is one sun's maps at the default pool, in whole MiB", () => {
  assert.equal(SHADOW_POOL_BYTES, alignUp(oneSunShadowMapBytes(), MIB))
})

test("the bounce probes' share is their table's size at the cascades' settings", () => {
  const cells = BOUNCE_SETTINGS.cascadeLevels * BOUNCE_SETTINGS.cascadeSize ** 3
  assert.equal(BOUNCE_PROBE_BYTES, tableBytes(tableExtent(cells)))
})
