/** THE SHADOW MAPS' OVERFLOWS, AS THE HOST SEES THEM: what a frame could not hold, read back with the
 *  pool's status (`feedbackReadback.ts`) — the bits of `PAGED_SHADOW_OVERFLOW_*`. Each kind is logged once, when it
 *  is first seen, and the time it was last seen is kept for the stats to report the kinds of the last
 *  10 seconds. */
import {
  PAGED_SHADOW_OVERFLOW_KINDS,
  PAGED_SHADOW_OVERFLOW_MAP_SLOTS,
  PAGED_SHADOW_OVERFLOW_ONE_PASS_MAX_LIGHTS,
  PAGED_SHADOW_OVERFLOW_PAGE_POOL,
  PAGED_SHADOW_OVERFLOW_RECORDS,
  PAGED_SHADOW_OVERFLOW_LISTED_PAGES,
  PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES,
} from '../../../lighting/shadows/pagedShadow/constants.ts'

/** Milliseconds an overflow stays reported after it was last seen. */
const REPORT_MS = 10_000

/** The log line of the overflow `flag`; `pagesShort` the page requests the pool did not serve. */
function overflowMessage(flag: number, pagesShort: number) {
  switch (flag) {
    case PAGED_SHADOW_OVERFLOW_ONE_PASS_MAX_LIGHTS:
      return '[paged shadow map] More shadowed local lights than the one-pass projection keeps in a pixel. If shadow artifacts show, put fewer local lights on a pixel or raise shadowOnePassProjectionMaxLightsPerPixel.'
    case PAGED_SHADOW_OVERFLOW_PAGE_POOL:
      return `[PAGED_SHADOW] The page pool overflowed (${pagesShort} page requests were not served): the shadow is missing where they fell. Raise the page pool or reduce the resolution bias.`
    case PAGED_SHADOW_OVERFLOW_VISIBLE_INSTANCES:
      return "[paged shadow map] The casters' list overflowed past the most it may hold — the clusters past cutMaxCandidateClusters, one storage binding of the device or the GPU budget: the shadow is missing for the casters past it. Raise cutMaxCandidateClusters or the GPU budget."
    case PAGED_SHADOW_OVERFLOW_LISTED_PAGES:
      return "[paged shadow map] The shadow views' list of clusters overflowed past cutMaxCandidateClusters: the shadow is missing for the clusters past it. Raise cutMaxCandidateClusters."
    case PAGED_SHADOW_OVERFLOW_MAP_SLOTS:
      return '[paged shadow map] More shadow maps than the set has slots for: the farthest lights cast no shadow this frame while the slots grow.'
    case PAGED_SHADOW_OVERFLOW_RECORDS:
      return "[paged shadow map] The raster's records list overflowed: the shadow is missing for the page windows past its room. Raise shadowRasterIndirectionMultiplier."
    default:
      return '[paged shadow map] Unknown overflow'
  }
}

/** The overflows a set of shadow maps saw: the kinds logged, the time each was last seen and the lines
 *  not yet said (`drain`). */
export class PagedShadowOverflowLog {
  private logged = 0
  private readonly seen = new Float64Array(PAGED_SHADOW_OVERFLOW_KINDS).fill(-Infinity)
  private readonly unsaid: string[] = []

  /** Records the kinds of `flags` seen at `now` (ms); `pagesShort` the page requests the pool did not
   *  serve in the frame the flags are of. */
  note(flags: number, now: number, pagesShort = 0) {
    if (flags === 0) return
    for (let kind = 0; kind < PAGED_SHADOW_OVERFLOW_KINDS; kind++) {
      const flag = 1 << kind
      if ((flags & flag) === 0) continue
      this.seen[kind] = now
      if ((this.logged & flag) !== 0) continue
      this.logged |= flag
      this.unsaid.push(overflowMessage(flag, pagesShort))
    }
  }

  /** The pool serves every request again: its next overflow is logged anew. */
  poolServed() {
    this.logged &= ~PAGED_SHADOW_OVERFLOW_PAGE_POOL
  }

  /** The kinds seen in the last 10 seconds before `now` (ms), as bits. */
  recent(now: number) {
    let flags = 0
    for (let kind = 0; kind < PAGED_SHADOW_OVERFLOW_KINDS; kind++)
      if (now - this.seen[kind] < REPORT_MS) flags |= 1 << kind
    return flags
  }

  /** Hands the lines not yet said to `say`, once each. */
  drain(say: (line: string) => void) {
    for (const line of this.unsaid) say(line)
    this.unsaid.length = 0
  }
}
