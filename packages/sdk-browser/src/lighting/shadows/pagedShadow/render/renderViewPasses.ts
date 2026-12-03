/**
 * THE RASTER'S VIEW PASSES (`renderPass.ts`): the frame's lights, taken in the order of their map ids,
 * grouped into the passes that each list and cull their own views over the caster rows. A view of
 * the raster is a map and a mip (`pagedShadowRenderViews`), and the cull runs a thread row per
 * listed map on the z axis of one dispatch (`pagedShadowRenderViews`, `pagedShadowRenderCull`): a pass lists at
 * most as many maps as a dispatch has rows, `maxComputeWorkgroupsPerDimension` (65 535 on any
 * device) — a light holds one at least, so a pass holds at most that many lights too —; the ids the records pack
 * are `PAGED_SHADOW_RECORD_MAP_ID_BITS` wide, which no frame passes (`layout.mapSlots`). The limit
 * counts maps, which bound the lights from above and are what the ids number. A light is
 * never split: when the next one would take the pass past what a dispatch carries, the pass closes
 * and a new one opens (`pagedShadowViewPasses`). A frame whose lights fit has one pass, which is what the
 * raster always was; `multipass` off (the setting `shadowMultipassViews`) keeps every light in one
 * pass however many there are.
 */
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { sortStable } from '../../../../../../math/src/sequence/stableSort.ts'
import { groupWidth } from '../../../../gpu/dispatch/grid.ts'
import { PAGED_SHADOW_RECORD_MAP_COUNT } from '../constants.ts'
import {
  pagedShadowLightMaps,
  pagedShadowLightMips,
  type PagedShadowViewLight,
} from '../mapViews.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** @internal The most passes a frame takes on any device: every map id a frame holds (`PAGED_SHADOW_RECORD_MAP_COUNT`)
 *  in passes of the dispatch limit every device guarantees (`groupWidth` without limits). The
 *  timed passes are sized for it (`diagnostic/time/gpu/pagedShadowPasses.ts`). */
export const PAGED_SHADOW_MAX_VIEW_PASSES = ceilDiv(PAGED_SHADOW_RECORD_MAP_COUNT, groupWidth())

/** The maps a view pass takes at most on a device of `limits`: the rows of its dispatch — its
 *  lights are at most its maps —, none past the ids a map takes; unbounded when `multipass` is
 *  off. */
export const pagedShadowViewsPerPass = (
  limits: Parameters<typeof groupWidth>[0],
  multipass: boolean,
) => (multipass ? Math.min(groupWidth(limits), PAGED_SHADOW_RECORD_MAP_COUNT) : Infinity)

/** One view pass: its maps are the ids `first` to `first + maps`, and `mips` the mip views the raster
 *  draws of them (what its lists are sized for). */
export interface PagedShadowViewPass {
  first: number
  maps: number
  mips: number
}

/** The view passes of a frame (`pagedShadowViewPasses`): the passes in order, the first `count` of `list` —
 *  a list never shortened, its records kept for the frames that take more passes again, so read to
 *  `count` —, the maps of all of them, and the most maps and mip views any one pass holds — what the
 *  lists of a pass are sized for, the lists being reused from one pass to the next. */
export interface PagedShadowViewPasses {
  list: PagedShadowViewPass[]
  count: number
  maps: number
  mostMaps: number
  mostMips: number
}

/** The passes' records and the result handed out, rewritten in place by each frame — the records
 *  counted, never cut, so a frame of fewer passes leaves those past them to the next that takes them
 *  again —, and the lights in the order of their ids from the first entry, written by index and never
 *  shortened — a list emptied by `length = 0` gives its store back —, sorted through `sorting`
 *  (`sortStable`: the built-in sort makes its work arrays at each call); both lists let go of their
 *  lights at the frame's end (`letGoViewPassLights`). */
const result: PagedShadowViewPasses = { list: [], count: 0, maps: 0, mostMaps: 0, mostMips: 0 }
const byId: PagedShadowViewLight[] = frameRecord([])
const sorting: PagedShadowViewLight[] = frameRecord([])
const firstIdOrder = (a: PagedShadowViewLight, b: PagedShadowViewLight) => a.firstId! - b.firstId!

/** The lights the frame's passes were taken in, and those the sort left in its scratch, let go at
 *  the frame's end (`endFrameScratch`): written again by the next frame before any reads them, where
 *  they kept the lights of the most a frame drew — their cache entries, clipmaps and local setups —,
 *  lights since removed among them, until a frame drew as many again. Both lists keep their length
 *  and their store. */
export function letGoViewPassLights() {
  for (let k = 0; k < byId.length; k++) byId[k] = undefined as never
  for (let k = 0; k < sorting.length; k++) sorting[k] = undefined as never
}

/**
 * The view passes of the first `count` of `lights` (every one by default), taken in the order of
 * their ids (`allocateLightIds` gives them by class of map, not in the order of the lights): a light
 * joins the open pass, unless the pass holds maps already and the light would take its ids past
 * `limit` (`pagedShadowViewsPerPass`) — then it opens the next.
 * Every light lies in exactly one pass, a pass is a run of consecutive ids (from the first light's
 * `firstId`, else from where the one before ended), and the maps of a pass are that run. The result
 * is rewritten in place by the next call, its passes the first `count` of its list.
 */
export function pagedShadowViewPasses(
  lights: readonly PagedShadowViewLight[],
  limit: number,
  count = lights.length,
): PagedShadowViewPasses {
  const { list } = result
  let used = 0,
    end = 0,
    pass: PagedShadowViewPass | undefined
  result.maps = result.mostMaps = result.mostMips = 0
  // Lights set up have their ids; the lights of the bound, before any map is set up, have none and
  // follow one another.
  let ordered = true
  for (let k = 0; k < count; k++) {
    const light = lights[k]!
    byId[k] = light
    ordered &&= light.firstId !== undefined
  }
  if (ordered) sortStable(byId, count, firstIdOrder, sorting)
  for (let k = 0; k < count; k++) {
    const light = byId[k]!
    const maps = pagedShadowLightMaps(light),
      first = light.firstId ?? end
    if (!pass || (pass.maps > 0 && first + maps - pass.first > limit)) {
      pass = list[used++] ??= { first, maps: 0, mips: 0 }
      pass.first = first
      pass.maps = pass.mips = 0
    }
    end = first + maps
    pass.maps = end - pass.first
    pass.mips += pagedShadowLightMips(light)
    result.maps += maps
    result.mostMaps = Math.max(result.mostMaps, pass.maps)
    result.mostMips = Math.max(result.mostMips, pass.mips)
  }
  result.count = used
  return result
}
