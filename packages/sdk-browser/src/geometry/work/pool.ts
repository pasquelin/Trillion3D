import { besideModule } from '../../session/host/besideModule.ts'
import { workerRefusal } from '../../session/host/pendingAnswers.ts'
import { createWorkerPool, type WorkerLane } from '../../session/host/workerPool.ts'
import type { SharedSdkWasm } from '../../wasm/sdkWasm.ts'
import {
  PAGE_TASK_PROTOCOL,
  type PageTaskAnswer,
  type PageTaskOp,
  type PageTaskRequest,
} from '../../../../sdk-core/src/page/taskContracts.ts'

/** The tasks that may hold a worker long: a mesh cut and an assembly, which a cold store makes again whole, their levels with them. */
const LONG: ReadonlySet<PageTaskOp> = new Set<PageTaskOp>(['cut', 'cutHelp', 'assemble'])

/** What a page worker is posted before its first task: the SDK module compiled on the main thread
 *  (`SharedSdkWasm`), which its cuts instantiate with no read nor compile of their own. */
export type PageWorkerGreeting = { readonly sdkWasm: SharedSdkWasm }

/**
 * The page tasks' pool (`../../session/host/workerPool.ts`): `size` workers, one task at a time each, so
 * a task goes to a worker that is free. A cut or an assembly is long work, unless its caller says
 * otherwise (`WorkerLane`): a field's plan, a cell or a tile never waits behind one. A lost worker
 * answers `PAGE_TASK_WORKER`, and its caller runs the same task on the main thread (`host.ts`).
 *
 * A task's buffers come back by transfer: the main thread receives the worker's own, with no copy
 * on either side (#982). Each worker is greeted (`PageWorkerGreeting`) with `sdkWasm()` once it is known.
 */
export function createPageWorkPool(
  size: number,
  sdkWasm: () => SharedSdkWasm | undefined = () => undefined,
) {
  const pool = createWorkerPool<PageTaskRequest, PageTaskAnswer>({
    source: besideModule('pageWorker', import.meta.url),
    size,
    depth: 1,
    refusal: (id) => workerRefusal(PAGE_TASK_PROTOCOL, 'PAGE_TASK_WORKER', id),
    greeting: (): PageWorkerGreeting | undefined => {
      const shared = sdkWasm()
      return shared && { sdkWasm: shared }
    },
  })
  return {
    get alive() {
      return pool.alive
    },
    get owed() {
      return pool.owed
    },
    get workers() {
      return pool.workers
    },
    get waiting() {
      return pool.waiting
    },
    submit: (
      op: PageTaskOp,
      source: ArrayBuffer,
      carried?: Pick<
        PageTaskRequest,
        'name' | 'blocks' | 'field' | 'sidecar' | 'transient' | 'share' | 'standIn'
      >,
      { long = LONG.has(op), signal, rank }: WorkerLane = {},
    ) =>
      pool.submit(
        { protocol: PAGE_TASK_PROTOCOL, op, source, ...carried },
        [source, ...(carried?.share ?? [])],
        {
          long,
          signal,
          rank,
        },
      ),
    warm: pool.warm,
    greet: pool.greet,
    retire: pool.retire,
  }
}
