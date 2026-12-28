// The bench's warm-up: frames drawn until the pipelines are compiled and the pages resident, the
// engine's own GPU timer the judge.
import { runFrames, type BenchClock, type FrameRig } from './frames.ts'
import { createSceneQuiet, createWaitLimit } from './programWait.ts'
import { sessionFailure } from './sessionFailure.ts'

/** Draws frames until `settle` of them are images the GPU timer measured, `timeoutMs` at most from
 *  the last program that landed: the pipelines compiled and the pages resident. `landed`, given
 *  mid-play: the programs heard of before what the frames settle was written; where one flies or
 *  landed since, or an object joins, the scene is waited for whole too (`createSceneQuiet`), for a
 *  program swapped in holds no frame (#1710). One reader of the engine's frame time stays open
 *  across them, timing every image, so a sample that lands between two frames counts too. Returns
 *  the frames it took, or throws. */
export async function warmUp(
  rig: FrameRig,
  clock: BenchClock,
  timeoutMs: number,
  settle: number,
  landed?: number,
) {
  const { programs } = rig.gpu.answers
  const scene = landed === undefined ? null : createSceneQuiet(programs, rig.settles)
  let frames = 0,
    timed = 0,
    changed = false
  /** Whether what was written mid-play still changes the scene, or did a few images ago. */
  const changing = () => {
    changed ||=
      !!scene && (scene.busy || programs.landed() !== landed || programs.flying().length > 0)
    return changed && !scene!.quiet
  }
  const held = {}
  const holdLimit = createWaitLimit(
    programs,
    timeoutMs,
    (seconds) =>
      `BENCH_WARMUP: ${timed || 'no'} timed image after ${seconds} (${frames} frames${scene ? `, ${scene.text}` : ''})`,
  )
  const time = await rig.world.diagnostic.time.open({ every: 1 })
  try {
    while (timed < settle || changing()) {
      holdLimit()
      const failed = sessionFailure(rig.world, held)
      if (failed) throw new Error(`BENCH_WARMUP: the session failed to open: ${failed}`)
      const [record] = await runFrames(rig, clock, 1, undefined, time)
      frames++
      // The samples landed since the last read: the images the timer measured.
      timed += time.read()?.gpu.frame?.n ?? 0
      if (record.drawn) scene?.push()
      else await new Promise((done) => setTimeout(done, 4)) // a compile on its way
    }
  } finally {
    time.close()
  }
  return frames
}
