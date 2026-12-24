import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { DAG_READBACK_SLOTS } from '../../geometry/dag/layout.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { slotsArriving } from '../slots/run.ts'
import { bandOne } from './unsettled.ts'

/** The longest these waits hold the first image, in milliseconds, all of them together: a network
 *  cut off leaves a pass's code neither arrived nor refused (`../../session/host/onDemand.ts`). */
const FIRST_IMAGE_WAITS_MS = 5000

/** What the waits have taken so far, never set back before the first image. */
type Spent = {
  /** Milliseconds waited, and when the wait under way was last read; none while the view loads. */
  ms: number
  at?: number
  /** The images drawn while the roots in place were unread. */
  unread: number
  /** A pass's code was waited for: its programs are too. */
  code: boolean
}
const spent = new WeakMap<WebgpuPagesRuntime, Spent>()

/**
 * Whether the session's first image waits still: while its view is `loading` (`viewLoading`), then
 * while that view would be drawn with a part missing (#1745) — the cut over the roots in place not
 * read back, which says how long a list of visible clusters they ask; that list too short; the code
 * of a pass this view shows on its way (`slotsArriving`), or the programs it asked. The state is read
 * as it stands, for `FIRST_IMAGE_WAITS_MS` in all. A scene that changes its roots at every image is
 * never read back: that wait lasts the images a readback lands within, and no more — those in flight
 * (`DAG_READBACK_SLOTS`) and the one being encoded —, counted as they are drawn.
 */
export function firstImageWaits(rt: WebgpuPagesRuntime, loading: boolean) {
  let own = spent.get(rt)
  if (!own) spent.set(rt, (own = { ms: 0, unread: 0, code: false }))
  if (loading) {
    own.at = undefined
    return true
  }
  const { run, gpu } = rt,
    cut = run.gpuSelection,
    now = cpuNow()
  own.ms += now - (own.at ?? now)
  own.at = now
  // What the last entry held drew no cut, whose readback would land.
  if (cut?.unread && !run.frameHeld && !run.heldEmpty) own.unread++
  const arriving = slotsArriving(rt, bandOne(rt))
  own.code ||= arriving
  const waits =
    (cut?.unread && own.unread <= DAG_READBACK_SLOTS + 1) ||
    (cut && cut.visibleAsked > cut.visibleCap) ||
    arriving ||
    (own.code && pipelinesCompiling(gpu.device))
  if (waits && own.ms < FIRST_IMAGE_WAITS_MS) return true
  spent.delete(rt)
  return false
}
