import { PAGE_TASK_PROTOCOL, pageWorkerCount } from '../../../../sdk-core/src/page/taskContracts.ts'
import { createPageWorkPool } from './pool.ts'
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import type { WorkerLane } from '../../session/host/workerPool.ts'
import { createWorkerLatch } from '../pages/workerLatch.ts'
import { runPageTask } from './task.ts'
import type { Measured } from '../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { ownBuffer } from '../../../../sdk-core/src/runtime/ownBuffer.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { sharedSdkWasm, type SharedSdkWasm } from '../../wasm/sdkWasm.ts'
import type {
  PageCutPayload,
  PageTaskAnswer,
  PageTaskBlocks,
  PageTaskOp,
  PageTaskRequest,
  PageTaskSidecar,
} from '../../../../sdk-core/src/page/taskContracts.ts'

/**
 * THE PAGE TASKS' CODE, the `pageWork` family (`../../session/host/families.ts`): the worker pool,
 * the tasks the main thread runs when no worker serves, and the CPU kernels they call. The core
 * keeps the light half (`host.ts`: the counters, the admission, the stats) and loads this where
 * a task is first asked, which is already asynchronous. With them, the rest of a geometry its
 * rewrites turned dynamic (`settle`), whose pages these tasks cut, dynamic then static once quiet.
 */
export { settle } from '../../session/world/dynamic/dynamicSettle.ts'

let admissionLimit = 1

/** Bounds the pool to the admission already in force; a later call does not resize an open pool. */
export function admit(limit: number) {
  admissionLimit = limit
}

/** The SDK module compiled on this thread, handed to every worker (`sharedSdkWasm`): `undefined`
 *  until its compile answered, `null` where it cannot be handed — a worker then reads and compiles its own, as it did alone. */
let shared: SharedSdkWasm | null | undefined
let sharing: Promise<void> | undefined
/** The module's compile, asked once: known, it greets the workers already started and starts the
 *  rest (`warm`), each then ready before its first cut. Never rejects. */
const share = () =>
  (sharing ??= sharedSdkWasm().then((made) => {
    shared = made
    // None — a read that failed, a module that cannot run here — is asked again by the next task:
    // the loader keeps what would fail again, so that ask reads nothing twice.
    if (!made) sharing = undefined
    const held = pool.held
    if (held?.alive) held.greet()
    if (held?.alive) held.warm()
  }))
/** The tasks that run the SDK module's kernels (`../runtime/runtimeCut.ts`): they wait for its one
 *  compile, which every other task leaves to its worker. */
const KERNEL_OPS: ReadonlySet<PageTaskOp> = new Set<PageTaskOp>(['cut', 'assemble'])
/** The pool, made by its first task where a `Worker` exists, sized by the cores and the
 *  admission; latched broken once it dies (`createWorkerLatch`). Its workers are started together
 *  once the module is compiled (`share`): each began cold at its first task, its code and module
 *  read then, 100 to 300 ms before that task ran. */
const pool = createWorkerLatch(() => {
  if (typeof Worker === 'undefined') return undefined
  const cores = (globalThis.navigator as { hardwareConcurrency?: number } | undefined)
    ?.hardwareConcurrency
  return createPageWorkPool(pageWorkerCount(cores, admissionLimit), () => shared ?? undefined)
})
/** The pool opened for a task `asked` under its epoch, its module's compile asked for its workers
 *  (`share`). Where no pool opens — no `Worker`, a pool broken — nothing is compiled for them: a
 *  task that runs the kernels on this thread asks the compile itself (`KERNEL_OPS`), and one that
 *  runs none, as the acceleration structures' parse, reads no module. */
function openPool(asked: number | undefined) {
  const open = pool.open(asked)
  if (!open) return open
  void share()
  if (shared !== undefined) open.warm()
  return open
}
/** The pool opened and its workers started as a world asks to open, ahead of its first task — its
 *  meshes' cuts, its cells, its tiles —, the module compiled for them (`share`). */
export function warm(asked?: number) {
  openPool(asked)
}

/** The pool's size: 0 once it broke, `null` before it opened. */
export function poolWorkers() {
  const held = pool.held
  return held?.alive ? held.workers : held || pool.broken ? 0 : null
}

/** The requests the pool holds queued, no worker on them yet: none before it opened or once it broke. */
export const poolWaiting = () => (pool.held?.alive ? pool.held.waiting : 0)

/** Closes the pool without cutting an in-flight task: a task asked before opens none. */
export function closePool() {
  pool.release()
}

/** The pool's epoch, which a task reads as it is asked and opens the pool with (`asked`): one its
 *  world's release overtook makes no worker (`createWorkerLatch`). */
export const poolEpoch = () => pool.epoch

/**
 * A task that is never urgent — a `cut`, a partition's `cells` or `cellPage` (#575), a texture
 * tile's `blocks` — in a worker while the pool lives, else by the same task on the main thread.
 * The worker receives a copy of `source`, so a vanished worker leaves it whole for the main
 * thread. `lane` says whether it is long work and what withdraws it (`WorkerLane`): a task its
 * caller may withdraw is the workers' alone — withdrawn, or no worker to run it, it rejects, never
 * run on the main thread. `queued` runs once it is queued, before its answer.
 */
export async function patientTask(
  op: Exclude<PageTaskOp, 'rayTracing'>,
  source: Uint8Array,
  carried: Pick<
    PageTaskRequest,
    'name' | 'blocks' | 'field' | 'transient' | 'share' | 'standIn'
  > = {},
  asked?: number,
  lane: WorkerLane = {},
  queued: () => void = () => {},
) {
  if (KERNEL_OPS.has(op)) await share()
  const open = openPool(asked)
  const copy = () => source.slice().buffer as ArrayBuffer
  const submitted = open ? open.submit(op, copy(), carried, lane) : null
  queued()
  const answer = submitted ? await submitted : null
  if (answer && !(!answer.ok && answer.code === 'PAGE_TASK_WORKER')) return answer
  if (lane.signal) {
    lane.signal.throwIfAborted()
    throw new Error('PAGE_TASK_WORKER')
  }
  // The main thread leads a cut alone: the ports it was to share it on went with the request.
  const request = { protocol: PAGE_TASK_PROTOCOL, id: 0, op, ...carried, share: undefined }
  return (await runPageTask({ ...request, source: ownBuffer(source) })).answer
}

/** Triangles a worker's help with a shared cut is worth: below, the levels it would reduce are
 *  fewer than what reading the source and cutting level 0 again costs it. */
export const SHARE_TRIANGLES = 32_768

/** The workers that help a cut of `triangles` (`shareableTriangles`, 0 for a cut no worker
 *  shares) on a pool of `workers`: one per `SHARE_TRIANGLES`, every worker but the leader at most —
 *  a cut in one level spreads over one part more than that (`geometry-rust`'s `spread_count`). */
export const cutHelpers = (triangles: number, workers: number) =>
  clampLowWins(Math.floor(triangles / SHARE_TRIANGLES), 0, workers - 1)

/** The helpers of the cut `packed` asks, each a `cutHelp` task queued after the cut in the same
 *  `lane` once it was (`start`) and joined to it by a port each, on which the cut hands it the
 *  source once it starts and asks, while the cut runs — one copy in shared memory for all where the
 *  page shares memory, else a copy each (`leadSharedCut`): the ports the cut leads them on,
 *  returned; none where no pool lives or the cut takes no help. */
async function sharedCut(
  packed: ArrayBuffer,
  asked: number | undefined,
  lane: WorkerLane,
): Promise<{ ports: MessagePort[]; start: () => void }> {
  const { shareableTriangles } = await import('../runtime/runtimePack.ts')
  const triangles = shareableTriangles(packed)
  if (!triangles) return { ports: [], start: () => {} }
  await share()
  const open = openPool(asked)
  const channels = Array.from(
    { length: open ? cutHelpers(triangles, open.workers) : 0 },
    () => new MessageChannel(),
  )
  const start = () => {
    for (const { port2 } of channels)
      void open?.submit('cutHelp', new ArrayBuffer(0), { share: [port2] }, lane).catch(() => {})
  }
  return { ports: channels.map(({ port1 }) => port1), start }
}

/** The error a failed task's caller raises, as the failure contract says (`PageTaskFailed`): its
 *  named refusal again by its code — the browser refusing the SDK module its memory in a worker
 *  stays `MEMORY_REFUSED` on the thread that asked —, any other its words; an answer that holds
 *  nothing it asked for, `PAGE_TASK_FAILED`. */
const taskFailure = (answer: PageTaskAnswer) =>
  answer.ok
    ? new Error('PAGE_TASK_FAILED')
    : answer.refusal
      ? new EngineError(answer.refusal, answer.message)
      : new Error(answer.message)

/** A tile record's BC blocks decoded to RGBA8 off the main thread (`patientTask`), `width` ×
 *  `height` texels of whole blocks — BC5 when `twoChannel` (`materials/texture/blockDecode.ts`). */
export async function decodeBlocksOffThread(
  blocks: Uint8Array,
  surface: PageTaskBlocks,
  asked?: number,
) {
  const answer = await patientTask('blocks', blocks, { blocks: surface }, asked)
  if (!answer.ok || !answer.texels) throw taskFailure(answer)
  return new Uint8Array(answer.texels)
}

/** Drawn triangles cut, or placements assembled, into pages (`patientTask`): `host.ts`'s, in
 *  the order `lane` ranks it; a `transient` cut asks no store, nor does a `standIn`'s, the coarse
 *  version of the triangles cut instead (`../runtime/standIn.ts`). A static surface's levels, or
 *  its one level's spatial parts, are shared by the workers that help it (`sharedCut`). **The caller yields its buffer.** */
export async function cutPagesOffThread(
  op: 'cut' | 'assemble',
  packed: ArrayBuffer,
  transient = false,
  asked?: number,
  lane: WorkerLane = {},
  standIn = false,
): Promise<PageCutPayload> {
  const { ports, start } =
    op === 'cut' && !transient && !standIn
      ? await sharedCut(packed, asked, lane)
      : { ports: [], start() {} }
  const carried = { transient, ...(standIn && { standIn }), ...(ports.length && { share: ports }) }
  // Its helpers queue behind it: of equal rank, the cut takes a worker first.
  const answer = await patientTask(op, new Uint8Array(packed), carried, asked, lane, start)
  if (!answer.ok || !answer.cut) throw taskFailure(answer)
  return answer.cut
}

/**
 * The acceleration structures in `buffer`, which **the caller yields**: in a worker while the pool lives, else on the main thread by the
 * same task. What the task found, or none where the worker vanished with the buffer: the pool is then broken, and the caller's next
 * read runs here.
 */
export async function rayTracingOffThread(
  buffer: ArrayBuffer,
  sidecar: PageTaskSidecar,
  asked?: number,
) {
  const open = openPool(asked)
  const op = 'rayTracing' as const
  const answer = open
    ? await open.submit(op, buffer, { sidecar })
    : (await runPageTask({ protocol: PAGE_TASK_PROTOCOL, id: 0, op, source: buffer, sidecar }))
        .answer
  if (answer.ok) return answer.rayTracing
  if (answer.code === 'PAGE_TASK_WORKER') return undefined
  throw new EngineError(answer.refusal ?? answer.code, answer.message)
}

/** The bytes of `view`, not copied. */
const bytesOf = (view: Float32Array) =>
  new Uint8Array(view.buffer, view.byteOffset, view.byteLength)

/** How a half of a run-time field's build runs, and what it took: the pool's lane (`WorkerLane`), and `taskMs`, the worker's own time
 *  on it, written once it answered — what it waited for a worker is the rest of the time to its answer. */
export interface FieldTaskRun extends WorkerLane {
  taskMs?: number
}

/** A half `op` of a distance field over the triangles `positions`, `field` carried, answered: its
 *  time in the task written on `run`, a failure raised. */
async function fieldTask(
  op: 'fieldPlan' | 'fieldFinish',
  positions: Float32Array,
  field: PageTaskRequest['field'],
  asked: number | undefined,
  run: FieldTaskRun,
) {
  const answer = await patientTask(op, bytesOf(positions), { field }, asked, run)
  if (!answer.ok) throw taskFailure(answer)
  run.taskMs = answer.taskMs
  return answer
}

/** The first CPU half of the distance field of a mesh made at run time (`prepareDistanceField`), in a worker where one lives: `positions`
 *  are its triangles, nine floats each. None for a mesh with no triangle to measure. */
async function planFieldOffThread(
  positions: Float32Array,
  doubleSided: boolean,
  asked?: number,
  run: FieldTaskRun = {},
) {
  const answer = await fieldTask('fieldPlan', positions, { doubleSided }, asked, run)
  return answer.fieldPlan ?? undefined
}

/** The second half (`finishDistanceField`), in a worker where one lives: the device's results `measured`, read there, the triangles the
 *  plan was made of. */
async function finishFieldOffThread(
  mesh: number,
  positions: Float32Array,
  doubleSided: boolean,
  { results }: Measured,
  asked?: number,
  run: FieldTaskRun = {},
) {
  const field = { doubleSided, mesh, results: results.buffer }
  const answer = await fieldTask('fieldFinish', positions, field, asked, run)
  return answer.distanceField ?? undefined
}

/** The two CPU halves of a run-time mesh's distance field, in a worker where one lives (`runtimeFields.ts` puts the device between them). */
export const fieldTasks = { plan: planFieldOffThread, finish: finishFieldOffThread }
