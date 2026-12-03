// When the compute throttle runs (`throttle.ts`): the settings that ask it, and the stats sections
// that show the clusters it counts — rules the debug views' row reads whatever the maps do.
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { debugViewsDrawn } from '../../../modules/instruments/world/engine.ts'

/** Whether the settings ask the throttle: a time budget or a load budget above 0. */
export const pagedShadowThrottled = (shadows: ShadowValues) =>
  shadows.shadowDynamicResolutionTimeBudgetMs > 0 || shadows.shadowDynamicResolutionLoadBudget > 0

/** The sections that hold every one (`all` or `1`), and a list naming the clusters', read without
 *  regard to case or the blanks round a name: tested without making a string, as the debug views'
 *  row reads them at every frame's entry. */
const EVERY_SECTION = /^\s*(?:all|1)\s*$/i
const CLUSTERS_SECTION = /(?:^|,)\s*clusters\s*(?:,|$)/i

/**
 * Whether the stats sections `sections` (`shadowShowStats`) hold the clusters': `all` or `1` every section, `basic` the basic ones alone, else a comma-separated list of section
 * names, read without regard to case: the throttle's (`pagedShadowCountsClusters`, which the clusters table drawn over the image reads too, `debug/clusterStats.ts`) and the debug views' row's.
 */
export const showsClusterStats = (sections: string) =>
  EVERY_SECTION.test(sections) || CLUSTERS_SECTION.test(sections)

/** Whether the settings show the clusters each map draws (`shadowShowStats`) where the instruments
 *  module runs (`debugViewsDrawn`), whose table they fill: the throttle's buffers then count them,
 *  its kernels running only when it is asked. The module off, nothing counts them for no table. */
export const pagedShadowCountsClusters = (
  rt: Pick<WebgpuPagesRuntime, 'context'>,
  shadows: Pick<ShadowValues, 'shadowShowStats'>,
) => debugViewsDrawn(rt) && showsClusterStats(shadows.shadowShowStats)
