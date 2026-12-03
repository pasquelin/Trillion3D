import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { LineOrder } from './fieldLine.ts'

/**
 * WHAT A RUN-TIME FIELD'S BUILD TOOK (`runtimeFields.ts`), told once it ended (`createRuntimeFields`'s `timed`), so a load's fields are
 * read part by part: the workers' queue and its plan, the builds ahead of it on the device, the kernel's program, its chunks, its
 * assembly. Milliseconds, NaN for a part it never ran. One record a build, made as it is asked: nothing an image.
 */
export interface FieldBuildRecord {
  /** The field's number, NaN where the build gave none. */
  mesh: number
  /** The page's time it was asked (`performance.now`, ms): read beside the page's first image, it tells what held its ask — a session
   *  asks the fields of the meshes it opens on as its preparation starts (`sessionFields.ts` `askRuntimeFieldsAhead`), the scene of
   *  fields those of the others at the first image whose cut holds the root, the global field's passes compiled or not (`../scene.ts`
   *  `update`). */
  askedAtMs: number
  /** Its triangles, and the voxels its plan names. */
  triangles: number
  voxels: number
  /** The requests the page's workers held queued when its plan was asked. */
  queued: number
  /** From its plan asked to its answer, and the worker's own time on it: the rest is the wait for a worker and the trips. */
  planMs: number
  planTaskMs: number
  /** From its plan's answer to the device taking it: the builds ahead of it measured. */
  lineMs: number
  /** What the device, once it took it, waited for the kernel's program. */
  programMs: number
  /** From the program to its first chunk landed — the image's share unknown, an image's turn, the read-back —, then from that one to
   *  its last; the chunks landed, and the least and the most voxels one held. */
  firstChunkMs: number
  chunksMs: number
  chunks: number
  smallest: number
  largest: number
  /** The chunks among them landed while the session's first image was not shown: at the load's pace, as the device took them, no image's
   *  turn nor share waited for (`VoxelPace.loading`); the others went one an image, within its share. */
  loadChunks: number
  /** From its assembly asked to its answer, and the worker's own time on it. */
  finishMs: number
  finishTaskMs: number
  /** Whether the workers measured it whole, the device's program not ready (`runtimeFields.ts`, `measureOnCpu`). */
  cpu: boolean
  /** Whether its field was the page's, built before for the same triangles (`fieldCache.ts`): no part of it ran. */
  cached: boolean
  /** From its ask to its end. */
  totalMs: number
}

/** A build's clock: its record, when it was asked, and when the part under way began (`performance.now`). */
export interface BuildClock {
  readonly record: FieldBuildRecord
  readonly asked: number
  mark: number
}

/** The clock of a build asked now. */
export function newBuildClock(): BuildClock {
  const now = performance.now()
  const record: FieldBuildRecord = {
    ...{ mesh: NaN, askedAtMs: now, triangles: NaN, voxels: NaN, queued: NaN },
    ...{ planMs: NaN, planTaskMs: NaN },
    ...{ lineMs: NaN, programMs: NaN, firstChunkMs: NaN, chunksMs: NaN, chunks: 0 },
    ...{ smallest: NaN, largest: NaN, loadChunks: 0 },
    ...{ finishMs: NaN, finishTaskMs: NaN, cpu: false, cached: false, totalMs: NaN },
  }
  return { record, asked: now, mark: now }
}

/** The milliseconds since the part under way on `clock` began, the next one beginning now. */
export function lap(clock: BuildClock) {
  const now = performance.now()
  const ms = now - clock.mark
  clock.mark = now
  return ms
}

/** `kernel`, the chunks it lands told on `clock`: the first's time from the part under way, the time from it to each next, their count,
 *  their least and most voxels, and those landed while the first image was not shown (`order`, none where the line has no order). */
export function countedKernel(
  kernel: VoxelKernel,
  clock: BuildClock,
  order?: Pick<LineOrder, 'loading'>,
): VoxelKernel {
  const { record } = clock
  return (job, land) =>
    kernel(job, (first, results) => {
      const voxels = results.length / 2
      if (record.chunks) record.chunksMs = performance.now() - clock.mark
      else {
        record.firstChunkMs = lap(clock)
        record.chunksMs = 0
      }
      record.smallest = record.chunks ? Math.min(record.smallest, voxels) : voxels
      record.largest = record.chunks ? Math.max(record.largest, voxels) : voxels
      record.chunks++
      if (order?.loading()) record.loadChunks++
      land(first, results)
    })
}
