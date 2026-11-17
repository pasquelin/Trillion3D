import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { families } from '../../session/host/families.ts'
import { DEFAULT_PAGE_WORKERS } from '../../session/engine/common.ts'
import { sha256Hex } from '../streaming/sha256Hex.ts'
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

/** Drawn triangles, packed by `packDrawn`, cut into pages (`cut`), or the roots and placements
 *  `packAssembly` packed, assembled (`assemble`) (`patientTask`); a `transient` cut — a dynamic
 *  geometry's — asks no store (`cutStore.ts`). **The caller yields its buffer.** */
export async function cutPagesOffThread(
  op: 'cut' | 'assemble',
  packed: ArrayBuffer,
  transient = false,
): Promise<PageCutPayload> {
  return onPool((code, asked) => code.cutPagesOffThread(op, packed, transient, asked))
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

/** How many long tasks — a mesh's coarser levels being cut (`../../session/world/cuts.ts`) — may
 *  hold the pool's workers at once: every worker but one, which stays free for the tasks a frame
 *  waits on, and one at least — a pool of one worker, or none, its tasks then on the main thread. */
export const longTaskSlots = () => Math.max(1, (arrivedWork()?.poolWorkers() ?? 1) - 1)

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
