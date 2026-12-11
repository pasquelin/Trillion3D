// What the tessellated sheet's proof reads of a world's shadow beside its image (`tessShadowRest.ts`):
// each gate its shadow plan passes, and values of its frame's metrics.
import type { FrameMetrics } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import {
  shadowsLanded,
  shadowsOn,
  shadowsWanted,
} from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'
import { readShadowSetting } from '../../../packages/sdk-core/src/contracts/shadowOptions.ts'
import { castsIntoMaps } from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/frame/pagedShadowCasters.ts'
import { castingLights } from '../../../packages/sdk-browser/src/lighting/shadows/pagedShadow/frame/pagedShadowCastingLights.ts'

/** The values of `keys` in `metrics`, null where it holds none. */
export const picked = (metrics: FrameMetrics, keys: readonly string[]) =>
  Object.fromEntries(
    keys.map((key) => [key, (metrics as unknown as Record<string, unknown>)[key] ?? null]),
  )

/** Why a world holds a paged shadow set or none, each gate the frame's plan passes in its order
 *  (`planPagedShadowFrame`): the module's word and the quality (`shadowsWanted`), the maps' programs
 *  landed (`shadowsLanded`), the gate they make (`shadowsOn`), the page group the preparation
 *  decided, the shadowed lights the store counts, a root that casts (`castsIntoMaps`), the lights
 *  the plan takes (`castingLights`); then the reason its lights read none, the set, its refusal. */
export function shadowSetOf(rt: WebgpuPagesRuntime) {
  const { lights } = rt
  return {
    wanted: shadowsWanted(rt),
    // The two words `shadowsWanted` folds: the world's shadows module, and the quality.
    module: rt.context.shadowsGate?.drawn ?? null,
    quality: readShadowSetting(rt, 'shadowQuality'),
    landed: shadowsLanded(lights),
    on: shadowsOn(rt),
    pageGroup: !!lights.pageLayout,
    suns: lights.store.shadowedSuns,
    locals: lights.store.shadowedLocals,
    unlit: lights.store.unlit,
    roots: rt.layout.selectionRoots.length,
    casts: castsIntoMaps(rt),
    casting: castingLights(rt),
    reason: lights.shadowReason,
    made: !!lights.pagedShadow,
    refusal: lights.pagedShadowRefusal ?? null,
  }
}
