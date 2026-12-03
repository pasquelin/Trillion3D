import type { PhysicsBudget } from '../../../sdk-core/src/physics/options.ts'
import { besideModule, startModuleWorker } from '../session/host/besideModule.ts'
import { stepThreads } from './joltThreads.ts'
import { PHYSICS_LAYOUT_VERSION } from '../../../sdk-core/src/physics/layout.ts'
import { resultWords } from './protocol.ts'
import type { PhysicsTiming } from './worldPhysicsOptions.ts'

/** The physics worker, started on the module that fits the page (threaded when it can share
 *  memory) with the budget, the fixed step of `step` seconds, the restitution threshold, the
 *  penetration slop and its two result buffers. Both the worker and its WebAssembly are named
 *  beside this module: it lies with them. */
export function startPhysicsWorker(
  budget: PhysicsBudget,
  { step, restitutionThreshold, penetrationSlop }: Readonly<PhysicsTiming>,
) {
  const worker = startModuleWorker(besideModule('physicsWorker', import.meta.url))
  const threads = stepThreads(budget.threads)
  const bytes = resultWords(budget) * 4
  const buffers = [new ArrayBuffer(bytes), new ArrayBuffer(bytes)]
  worker.postMessage(
    {
      type: 'start',
      protocol: PHYSICS_LAYOUT_VERSION,
      // One literal URL each: a bundler emits a file it names only so.
      wasm: (threads > 1
        ? new URL('./joltPhysicsThreads.wasm', import.meta.url)
        : new URL('./joltPhysics.wasm', import.meta.url)
      ).href,
      budget,
      threads,
      step,
      restitutionThreshold,
      penetrationSlop,
      buffers,
    },
    buffers,
  )
  return worker
}
