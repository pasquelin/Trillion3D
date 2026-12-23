import { log } from '../../diagnostic/events/log.ts'
import { nothing } from '../../../../sdk-core/src/runtime/nothing.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { isCancelled } from '../../session/engine/common.ts'
import { retryAfter } from '../../lighting/deferred/compileLedger.ts'
import {
  shadowsAsked,
  shadowsLanded,
} from '../../lighting/shadows/pagedShadow/frame/pagedShadowGates.ts'

/** Milliseconds after which the maps' programs still not all answered are said. */
const PROGRAMS_LATE_MS = 10_000

/** What is said then. */
const PROGRAMS_LATE = `shadows: after ${PROGRAMS_LATE_MS / 1000} s, the device has not answered for every program of the shadow maps. No light casts a shadow until it does, and a first image not shown yet waits for it.`

/**
 * The wait of the session `rt` on its maps' programs, which has no limit of its own: late, it is
 * said once, where the open session may draw a shadow (`shadowsAsked`) and has none yet — at the
 * hour, or at the image that asks the shadows again after it (`say`). `over` ends it. Kept by its
 * holder alone: the timer holds it weakly, and nothing of the session with it.
 */
export function programWait(rt: Pick<WebgpuPagesRuntime, 'context' | 'run' | 'lights' | 'signal'>) {
  const wait = {
    late: false,
    over: false,
    pass() {
      wait.late = true
      wait.say()
    },
    say() {
      if (!wait.late || wait.over || isCancelled(rt.signal)) return
      if (shadowsLanded(rt.lights) || !shadowsAsked(rt)) return
      wait.over = true
      log.warn(PROGRAMS_LATE)
    },
  }
  retryAfter(wait.pass, PROGRAMS_LATE_MS, nothing)
  return wait
}
