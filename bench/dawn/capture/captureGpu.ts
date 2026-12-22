// What the page harness reads of the bench's GPU (`../machine/device.ts` `installGpu`, which
// satisfies it): light enough for the site, which reads the harness without the device module.

import type { FrameGpu } from './frameGpu.ts'
import type { Programs } from './programWait.ts'

/** What one frame asked of the GPU: passes (timed or not), copies, bytes written, objects made
 *  (render bundles recorded included). */
export const COUNTS = [
  'submits',
  'renderPasses',
  'computePasses',
  'timedPasses',
  'copies',
  'writes',
  'writtenBytes',
  'clears',
  'clearedBytes',
  'buffersMade',
  'bufferBytesMade',
  'texturesMade',
  'bindGroupsMade',
  'pipelinesMade',
  'bundlesMade',
] as const
export type Counts = Record<(typeof COUNTS)[number], number>

/** The bench's GPU as the frames and the captures read it. `counts`: the frame under way's.
 *  `held.device`: the device whose queue took the last frame's commands. `timer`: the pass timer,
 *  a frame's window opened on that device and closed into its passes. `quiet`: runs the bench's own
 *  commands, which no frame counts. `answers`: the answers the device owes, the asks ever made
 *  and the programs in flight.
 *  `take` and `takeAsked`: the frame's counts and the labels of the programs it asked, the next
 *  frame's from none. */
export type CaptureGpu = {
  counts: Counts
  held: { device: GPUDevice | null }
  timer: { open(on: GPUDevice): void; close(): Promise<FrameGpu | null> }
  quiet<T>(work: () => T): T
  answers: { owed(): number; asked(): number; programs: Programs }
  take(): Counts
  takeAsked(): string[]
}
