// One frame as the bench's frames (`frames.ts`) record it, and as its reports and its frame log
// (`frameLog.ts`) read it.
import type { Counts } from './captureGpu.ts'
import type { FrameGpu } from './frameGpu.ts'
import type { EngineSample } from './imageNumbers.ts'

/**
 * One frame as the bench saw it. `drawn`: the world drew an image in it. `gpu`: its passes timed on
 * the GPU and their union (`../passes/passTimer.ts`). `cpuMs`: the main thread's busy time over the window —
 * the image, and any long task after it. `wallMs`: the window's length. `loopMs`: from the frame's
 * start to its image. `frame`: the engine's number of the image it drew (`FrameMetrics.frame`),
 * `null` for a frame held or with none. `engine…`: the engine's own numbers of that image, read from
 * its frame time instrument (`world.diagnostic.time`) by its number: its GPU time `null` where its
 * sample had not landed by the read. `sample`: the last image the engine's timer sampled, its
 * passes and the device's idle before it (`EngineSample`).
 */
export type FrameRecord = {
  drawn: boolean
  frame: number | null
  gpu: FrameGpu | null
  cpuMs: number
  wallMs: number
  loopMs: number
  counts: Counts
  engineCpuMs: number | null
  engineGpuMs: number | null
  sample: EngineSample | null
  /** The watched engine counters at the frame's image (`../page/watched.ts`). */
  counters: Record<string, number>
  /** The answer the frame was held empty on (`FrameMetrics.heldOn`), `null` drawn or held still. */
  heldOn: string | null
  /** The labels of the programs (pipelines) the engine asked the device in the frame's window. */
  programs: string[]
}
