import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { families } from '../../session/host/families.ts'
import { DEFAULT_PAGE_WORKERS } from '../../session/engine/common.ts'
import { sha256Hex } from '../streaming/sha256Hex.ts'
import { LOAD_PRIORITY, loadRank, viewStep } from '../streaming/viewBand.ts'
import type {
  PageCutPayload,
  PageTaskBlocks,
  PageTaskField,
  PageTaskOp,
  PageTaskSidecar,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import type { Measured } from '../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type * as WorkCode from './workCode.ts'

type FieldTaskRun = WorkCode.FieldTaskRun

const counters = { checked: 0, checkMs: 0 }
/** The admission the pool is bounded by: a session's (`configurePageWorkers`), else the one a
 *  session takes by default. A world cuts its meshes before its first session opens and configures
 *  it, and the pool its first cut opens is never resized: bounded by one worker, the first world of
 *  a page cut and refined every mesh of its life one at a time. */
let admissionLimit = DEFAULT_PAGE_WORKERS

/** Bounds the pool to the admission already in force for page transfers. Call before the
 *  first task; a later call does not resize an already-open pool. */
export function configurePageWorkers(limit: number) {
  admissionLimit = limit
}

/** The page tasks' code (`workCode.ts`, the `pageWork` family), arrived — each task is already
 *  asynchronous, so it waits for it here — and told the admission. */
export async function work() {
  const code = await families.pageWork.load()
  code.admit(admissionLimit)
  return code
}

/** The code if it has arrived, else `undefined`; starts no load. */
const arrivedWork = (): typeof WorkCode | undefined =>
  families.pageWork.arrived ? families.pageWork.get() : undefined

/** The pool's epoch a task is asked under, read before it waits for the code (`work`): a
 *  release while it waits (`releasePageWorkers`) — its world closed — leaves it no pool to open,
 *  and it runs on the main thread. None before the code arrived: no release found a pool then. */
const askedEpoch = () => arrivedWork()?.poolEpoch()

/** `task` given the code once arrived (`work`) and the pool's epoch it is asked under, read as it
 *  is asked, before it waits for the code (`askedEpoch`). */
async function onPool<T>(
  task: (code: typeof WorkCode, asked: number | undefined) => T,
): Promise<Awaited<T>> {
  const asked = askedEpoch()
  return await task(await work(), asked)
}

/** The page tasks' code read and its pool's workers started, the SDK module compiled for them
 *  (`WorkCode.warm`), as a world asks to open: its first cut found every worker cold, its code and
 *  module read then. A failure is its first task's to say. */
export function warmPageWorkers() {
  void onPool((code, asked) => code.warm(asked)).catch(() => {})
}
/**
 * SHA-256 digest of freshly read page bytes, taken where they landed: `crypto.subtle` hashes off the
 * main thread, after a copy of the bytes on this one, which a page's size makes nothing and a large
 * file's does not (`rayTracingOffThread`).
 */
export async function verifyPageBytes(source: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const started = cpuNow()
  const sha256 = await sha256Hex(source)
  counters.checked++
  counters.checkMs += msSince(started)
  return sha256
}

/**
 * A task that is never urgent — a `cut`, a partition's `cells` or `cellPage` (#575), a texture
 * tile's `blocks` — in a worker while the pool lives, else by the same task on the main thread.
 * The worker receives a copy of `source`, so a vanished worker leaves it whole for the main
 * thread.
 */
export async function patientTask(
  op: Exclude<PageTaskOp, 'rayTracing'>,
  source: Uint8Array,
  name?: string,
  blocks?: PageTaskBlocks,
  field?: PageTaskField,
) {
  return onPool((code, asked) => code.patientTask(op, source, { name, blocks, field }, asked))
}

/** A tile record's BC blocks decoded to RGBA8 off the main thread (`patientTask`), `width` ×
 *  `height` texels of whole blocks — BC5 when `twoChannel` (`materials/texture/blockDecode.ts`). */
export async function decodeBlocksOffThread(blocks: Uint8Array, surface: PageTaskBlocks) {
  return onPool((code, asked) => code.decodeBlocksOffThread(blocks, surface, asked))
}

/** A world's view the page workers' queue is ordered by: its eye and unit axis. */
export type WorkView = { readonly eye: ArrayLike<number>; readonly axis: ArrayLike<number> }
/** Where a cut stands and how much it matters: its box in the world (min x, y, z, max x, y, z) where
 *  known — read at each rank, so a mesh that joins the cut while it waits widens it —, its
 *  priority on the one scale (`LOAD_PRIORITY`, normal by default), and the view of the world that
 *  asked it, read as a worker frees: each world's cuts by its own camera, whatever other world
 *  opens or closes meanwhile. */
export type CutOrder = {
  box?: ArrayLike<number>
  priority?: number
  view?: (scan: number) => WorkView
  /** Its stand-in is asked, and drawn meanwhile (`session/world/cuts.ts`): it waits for the cuts of
   *  what nothing shows yet. */
  shown?: boolean
}
/** `read`, a world's view, read once per post of the workers' queue: every cut ranked under that
 *  `scan` reads what it wrote (`WorkerLane.rank`), not the camera once per cut queued. */
export function viewPerScan(read: () => WorkView) {
  let at = NaN,
    seen: WorkView
  return (scan: number) => {
    if (scan !== at) {
      at = scan
      seen = read()
    }
    return seen
  }
}
/** What puts the cut of a mesh already shown past every rank of one that is not. */
const SHOWN_RANK = 2 ** 16
/** A cut's load rank as its world's view stands when it is read (`loadRank`): its view band —
 *  ahead, beside, behind, no reach — then its priority; with no box or no view, the first band's,
 *  as prudent as asked. A mesh's own cut ranks past all of those while its `standIn` shows it.
 *  @internal */
export const cutRank =
  (order: CutOrder, standIn = false) =>
  (scan: number) => {
    const { box, priority = LOAD_PRIORITY.normal, view } = order
    const seen = box && view?.(scan)
    const rank = loadRank(seen ? viewStep(seen.eye, seen.axis, box, 0, Infinity) : 0, priority)
    return order.shown && !standIn ? rank + SHOWN_RANK : rank
  }
/** Drawn triangles, packed by `packDrawn`, cut into pages (`cut`), or the roots and placements
 *  `packAssembly` packed, assembled (`assemble`) (`patientTask`), queued by its rank as the view
 *  stands when a worker frees (`cutRank`); a `transient` cut — a dynamic geometry's — asks no
 *  store (`cutStore.ts`), nor does a `standIn`'s: a large mesh's quick cut, made instead
 *  (`task.ts`, `standInCutOf`). **The caller yields its buffer.** */
export async function cutPagesOffThread(
  op: 'cut' | 'assemble',
  packed: ArrayBuffer,
  transient = false,
  order: CutOrder = {},
  standIn = false,
): Promise<PageCutPayload> {
  const rank = cutRank(order, standIn)
  return onPool((code, asked) =>
    code.cutPagesOffThread(op, packed, transient, asked, { rank }, standIn),
  )
}

/** The acceleration structures in `buffer`, checked and parsed off the main thread where a worker lives. **The caller yields its buffer.**
 *  What the task found, or none where the worker vanished with the buffer. */
export async function rayTracingOffThread(buffer: ArrayBuffer, sidecar: PageTaskSidecar) {
  const started = cpuNow()
  const answer = await onPool((code, asked) => code.rayTracingOffThread(buffer, sidecar, asked))
  counters.checked++
  counters.checkMs += msSince(started)
  return answer
}

/** The two CPU halves of a run-time mesh's distance field, in a worker where one lives (`runtimeFields.ts` puts the device between them),
 *  each as `run` says and told what it took (`FieldTaskRun`); the requests the workers hold queued; and how many builds the workers may
 *  measure whole at once while the device cannot (`cpuRoom`): the workers long work takes but one, none where no worker lives — a
 *  build measured whole is never run on the main thread. */
export const fieldTasks = {
  plan: (positions: Float32Array, doubleSided: boolean, run?: FieldTaskRun) =>
    onPool((code, asked) => code.fieldTasks.plan(positions, doubleSided, asked, run)),
  finish: (
    mesh: number,
    positions: Float32Array,
    doubleSided: boolean,
    measured: Measured,
    run?: FieldTaskRun,
  ) =>
    onPool((code, asked) =>
      code.fieldTasks.finish(mesh, positions, doubleSided, measured, asked, run),
    ),
  waiting: () => arrivedWork()?.poolWaiting() ?? 0,
  cpuRoom() {
    const workers = arrivedWork()?.poolWorkers()
    return workers ? Math.max(1, workers - 1) : 0
  },
}

/** Pages checked, their cumulative digest time, and the pool's size (0 once it broke, `null`
 *  before it opened). `null` counts when nothing was checked: an unmeasured metric is not a zero. */
export function pageWorkStats() {
  const workers = arrivedWork()?.poolWorkers() ?? null
  if (!counters.checked) return { checked: null, checkMs: null, workers }
  return { checked: counters.checked, checkMs: counters.checkMs, workers }
}

/** Closes the pool without cutting an in-flight task — a task asked before opens none — and resets
 *  counters to unmeasured. */
export function releasePageWorkers() {
  arrivedWork()?.closePool()
  counters.checked = 0
  counters.checkMs = 0
}
