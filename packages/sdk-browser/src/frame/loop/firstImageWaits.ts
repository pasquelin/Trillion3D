import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { DAG_READBACK_SLOTS } from '../../geometry/dag/layout.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { slotsArriving, slotsInView } from '../slots/run.ts'
import { bandOne } from './unsettled.ts'

/** The longest these waits hold the first image, in milliseconds, all of them together: a network
 *  cut off leaves a pass's code neither arrived nor refused (`../../session/host/onDemand.ts`). */
const FIRST_IMAGE_WAITS_MS = 5000
/** The most one gap between two entries counts, in milliseconds: a hidden page enters none, a slow
 *  device one a second at least. */
const ENTRY_MS_MAX = 1000

/** What the waits have taken so far; `ms` is never set back before the first image. */
type Spent = {
  /** Milliseconds waited, and when the wait under way was last read; none while the view loads. */
  ms: number
  at?: number
  /** The images drawn in a row while the roots in place of `cut` were unread. */
  unread: number
  cut?: WebgpuPagesRuntime['run']['gpuSelection']
  /** A pass's code was waited for past the load: its programs are too. */
  code?: boolean
}
const spent = new WeakMap<WebgpuPagesRuntime, Spent>()

/**
 * Whether the session's first image waits still: while its view is `loading` (`viewLoading`), then
 * while that view would be drawn with a part missing (#1745) — the cut over the roots in place not
 * read back, which says how long a list of visible clusters they ask; that list too short; the code
 * of a pass that says this view shows it on its way (`slotsArriving`); a compile under way past that wait, or
 * where a pass says it stands in this view (`slotsInView`). The state is read as it stands, for
 * `FIRST_IMAGE_WAITS_MS` in all, counted between an entry past the load and the next,
 * `ENTRY_MS_MAX` a gap at most. A scene
 * that changes its roots at every image is never read back: that wait lasts the images a readback
 * lands within, and no more — those in flight (`DAG_READBACK_SLOTS`) and the one being encoded —,
 * counted as they are drawn.
 */
export function firstImageWaits(rt: WebgpuPagesRuntime, loading: boolean) {
  let own = spent.get(rt)
  if (!own) spent.set(rt, (own = { ms: 0, unread: 0 }))
  const now = cpuNow()
  if (own.at !== undefined) own.ms += Math.min(now - own.at, ENTRY_MS_MAX)
  own.at = loading ? undefined : now
  const { run, gpu } = rt,
    cut = run.gpuSelection
  // A readback landed, another cut adopted: the count begins again, the next roots have their own.
  if (!cut?.unread || own.cut !== cut) own.unread = 0
  own.cut = cut
  if (loading) return true
  // What the last entry held drew no cut, whose readback would land.
  if (cut?.unread && !run.frameHeld && !run.heldEmpty) own.unread++
  const holds = bandOne(rt),
    arriving = slotsArriving(rt, holds)
  own.code ||= arriving
  const waits =
    (cut?.unread && own.unread <= DAG_READBACK_SLOTS + 1) ||
    (cut && cut.visibleAsked > cut.visibleCap) ||
    arriving ||
    (pipelinesCompiling(gpu.device) && (own.code || slotsInView(rt, holds)))
  if (waits && own.ms < FIRST_IMAGE_WAITS_MS) return true
  spent.delete(rt)
  return false
}
