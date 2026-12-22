// The bench's warm-up: frames drawn until the pipelines are compiled and the pages resident, the
// engine's own GPU timer the judge.
import { READER_EVERY } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/cadence.ts'
import { runFrames, type BenchClock, type FrameRig } from './frames.ts'
import { PROGRAM_QUIET_IMAGES, createProgramQuiet, createWaitLimit } from './programWait.ts'
import { sessionFailure } from './sessionFailure.ts'

/** Draws frames until `settle` of them are images the GPU timer measured, `timeoutMs` at most
 *  from the last program that landed: the pipelines compiled and the pages resident. One reader of the engine's frame time stays open
 *  across them, timing every image, so a sample that lands between two frames counts too. Returns
 *  the frames it took, or throws. */
export async function warmUp(rig: FrameRig, clock: BenchClock, timeoutMs: number, settle: number) {
  const time = await rig.world.diagnostic.time.open({ every: 1 })
  let frames = 0,
    timed = 0
  const held = {}
  const holdLimit = createWaitLimit(
    rig.gpu.answers.programs,
    timeoutMs,
    (seconds) => `BENCH_WARMUP: no timed image after ${seconds} (${frames} frames)`,
  )
  try {
    while (timed < settle) {
      holdLimit()
      const failed = sessionFailure(rig.world, held)
      if (failed) throw new Error(`BENCH_WARMUP: the session failed to open: ${failed}`)
      const [record] = await runFrames(rig, clock, 1, undefined, time)
      frames++
      // The samples landed since the last read: the images the timer measured.
      timed += time.read()?.gpu.frame?.n ?? 0
      if (!record.drawn) await new Promise((done) => setTimeout(done, 4)) // a compile on its way
    }
  } finally {
    time.close()
  }
  return frames
}

/** Draws frames until no program compiles and none landed for `PROGRAM_QUIET_IMAGES` of them, the
 *  limit counted as `warmUp`'s: what a setting written mid-play compiles swaps in while the frames
 *  draw on without it (#1710). Draws none where no program is in flight. */
export async function settlePrograms(rig: FrameRig, clock: BenchClock, timeoutMs: number) {
  const { programs } = rig.gpu.answers
  if (!programs.flying().length) return
  const quiet = createProgramQuiet(programs)
  const holdLimit = createWaitLimit(
    programs,
    timeoutMs,
    (seconds) => `BENCH_PROGRAMS: programs still asked after ${seconds}`,
  )
  const time = await rig.world.diagnostic.time.open({ every: READER_EVERY })
  try {
    while (quiet.push() < PROGRAM_QUIET_IMAGES) {
      holdLimit()
      await runFrames(rig, clock, 1, undefined, time)
    }
  } finally {
    time.close()
  }
}
