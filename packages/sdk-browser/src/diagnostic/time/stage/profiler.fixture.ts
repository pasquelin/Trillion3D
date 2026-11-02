// The stage profiler the profile's tests file images through (`profilerStages.test.ts`,
// `profilerWindows.test.ts`): two bounds, each depositing onto a stage of its own.
import { createStageProfiler, cpuStepTable } from './profiler.ts'
import { createRowRing, fileRow, float64Rows } from '../../rowRing.ts'

const TWO = cpuStepTable([
  ['aMs', 'lights'],
  ['bMs', 'geometry'],
] as const)
/** The indices of the two stages the profiles below publish. */
export const LIGHTS = 0,
  GEOMETRY = 1

/** A profiler whose two bounds deposit onto \`lights\` and \`geometry\`, staged unless told not to,
 *  and the ring its frames file their bound rows into, \`stepCapacity\` deep (256 by default):
 *  \`openWindow\` opens a window over it, as the engine's over its record of the frame's time. */
export const profilerOf = (
  options: { staged?: boolean; window?: number; stepCapacity?: number; worst?: number } = {},
) => {
  const profiler = createStageProfiler({
    backend: 'webgpu',
    steps: TWO,
    stages: options.staged === false ? undefined : ['lights', 'geometry'],
    gpuMethod: null,
    window: options.window,
    worst: options.worst,
  })
  const rows = {
    ring: createRowRing(float64Rows, TWO.names.length, options.stepCapacity ?? 256),
    at: 0,
  }
  return { ...profiler, rows, openWindow: () => profiler.openWindow(rows) }
}

/** Files one image whose bounds are \`a\` and \`b\`: ranked, then its row filed, as its frame
 *  files it. */
export function file(profiler: ReturnType<typeof profilerOf>, frame: number, a: number, b: number) {
  profiler.row[0] = a
  profiler.row[1] = b
  profiler.record(frame, a)
  const { ring } = profiler.rows,
    at = fileRow(ring)
  ring.rows!.set(profiler.row, at)
}
