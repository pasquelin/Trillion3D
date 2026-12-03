// A frame of a runtime entered for a test's asks of the material graph's compiler, left after them
// whatever they threw (`enterGraphFrame`, `leaveGraphFrame`): no test leaves a runtime under way.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { enterGraphFrame, leaveGraphFrame } from './graphCompiler.ts'

/** `work` run inside a frame of `rt`, left after it whatever it threw; answers what it answered. */
export function inFrame<T>(rt: WebgpuPagesRuntime, work: () => T): T {
  const within = enterGraphFrame(rt)
  try {
    return work()
  } finally {
    leaveGraphFrame(within)
  }
}
