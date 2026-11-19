// Shared setup of the frame log's tests: a sink that keeps the lines, and frames to write.
import type { LineSink } from './frameLog.ts'
import type { FrameGpu, TimedPass } from './frameGpu.ts'
import type { FrameRecord } from './frameRecord.ts'
import type { EngineSample } from './imageNumbers.ts'

/** A sink that keeps the lines. */
export function listSink() {
  const lines: string[] = []
  const sink: LineSink = { write: (line) => void lines.push(line), close() {} }
  return { lines, sink }
}

export const pass = (label: string, ms: number) => ({ label, ms }) as TimedPass

/** A frame's GPU read back: `passes` (label, ms), their union the sum. */
export const frameGpu = (...passes: [string, number][]): FrameGpu => ({
  passes: passes.map(([label, ms]) => pass(label, ms)),
  unionMs: passes.reduce((sum, [, ms]) => sum + ms, 0),
  gapMs: 0,
  windowMs: 40,
  notWhole: null,
})

/** A drawn frame's record, its image `frame`, its GPU `gpu`, the engine's last sample `sample`. */
export const record = (frame: number, gpu: FrameGpu | null, sample: EngineSample | null = null) =>
  ({
    drawn: true,
    frame,
    gpu,
    sample,
    cpuMs: 3,
    wallMs: 41,
    loopMs: 2,
    counts: { submits: 4 },
    heldOn: null,
  }) as unknown as FrameRecord
