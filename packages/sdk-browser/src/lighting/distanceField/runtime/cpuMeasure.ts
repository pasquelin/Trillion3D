import type { PreparedField } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { FieldTaskRun } from '../../../geometry/work/workCode.ts'
import {
  close,
  finished,
  inWorkers,
  numberOf,
  ready,
  type Build,
  type Fields,
} from './fieldLine.ts'

/**
 * A RUN-TIME FIELD MEASURED WHOLE BY THE WORKERS while the device's kernel program is not ready (`runtimeFields.ts`): the device waits for
 * nothing — on a page's first load of a build, its program compiles behind the session's others (`startProgramsAhead`), and every build
 * idled behind it.
 */

/** Whether the workers take `build` whole: the device's program not ready and they have room (`RuntimeFieldTasks.cpuRoom`), or get it
 *  before the program is, whichever comes first. */
export async function cpuTakes(fields: Fields, build: Build) {
  const room = fields.tasks.cpuRoom?.() ?? 0
  while (room && !ready(fields) && !fields.abort.signal.aborted) {
    if (fields.cpu.size < room) return !fields.cpu.has(build)
    await Promise.race([fields.kernel.program, ...fields.cpu.values()])
  }
  return false
}

/**
 * `build` measured whole by the workers: the results all ones, every voxel dropped, measured again in double precision as the assembly
 * measures those the device dropped (`landVoxels`) — the field the device's results give, to the byte, at some ten to a hundred times its
 * time on a core: long work, withdrawable, never run on the page's thread (`FieldTaskRun`). Its field, landing first, closes it; the
 * device takes it again once its program is ready (`runtimeFields.ts` `nextOf`), its own field landing first withdrawing this one
 * (`close`). Withdrawn with the fields, or with no worker to run it, it goes back to the head of the line.
 */
export function measureOnCpu(fields: Fields, build: Build, prepared: PreparedField) {
  const withdraw = (build.withdraw = new AbortController())
  const stop = () => withdraw.abort()
  fields.abort.signal.addEventListener('abort', stop, { once: true })
  const run: FieldTaskRun = { long: true, signal: withdraw.signal }
  const results = new Uint32Array(prepared.points.length / 2).fill(0xffffffff)
  const { positions, doubleSided } = build
  const began = performance.now()
  const asked = fields.tasks.finish(
    numberOf(fields, build),
    positions!,
    doubleSided,
    { results },
    run,
  )
  const lands = inWorkers(fields, asked).then(
    (field) => {
      if (!field) return
      finished(build, began, run, true)
      close(fields, build, field)
    },
    () => {
      const at = fields.raced.indexOf(build)
      if (build.closed || at < 0) return
      fields.raced.splice(at, 1)
      fields.line.unshift(build)
    },
  )
  const over = lands.finally(() => {
    fields.cpu.delete(build)
    fields.abort.signal.removeEventListener('abort', stop)
    fields.wake?.()
    fields.resume()
  })
  fields.cpu.set(build, over)
  fields.raced.push(build)
}
