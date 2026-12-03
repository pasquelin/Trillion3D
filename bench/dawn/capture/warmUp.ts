// The bench's warm-up: frames drawn until the pipelines are compiled and the pages resident, the
// engine's own GPU timer the judge.
import { runFrames, type BenchClock, type FrameRig } from './frames.ts'
import { sessionFailure } from './sessionFailure.ts'

/** Draws frames until `settle` of them are images the GPU timer measured, `timeoutMs` at most:
 *  the pipelines compiled and the pages resident. One reader of the engine's frame time stays open
 *  across them, timing every image, so a sample that lands between two frames counts too. Returns
 *  the frames it took, or throws. */
export async function warmUp(rig: FrameRig, clock: BenchClock, timeoutMs: number, settle: number) {
  const start = performance.now()
  const held = {}
  const time = await rig.world.diagnostic.time.open({ every: 1 })
  let frames = 0,
    timed = 0
  try {
    while (timed < settle) {
      if (performance.now() - start > timeoutMs)
        throw new Error(
          `BENCH_WARMUP: no timed image after ${(timeoutMs / 1000).toFixed(0)} s (${frames} frames)`,
        )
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
