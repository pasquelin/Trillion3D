// One display frame given to the page, and the images a deterministic play waits for.
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { PAUSE_MS } from '../../../packages/sdk-browser/src/frame/refreshClock.ts'
import { answerActivity, settleAnswers } from '../../kit/answers.ts'
import { settleDevice } from './settleDevice.ts'
import { fixedStep, settleBefore } from './stand.ts'
import { REFRESH_MS, tickClock, type BenchClock } from './clock.ts'
import type { FrameRig } from './frames.ts'
import { turns } from '../../../tests/kit/turns.ts'

/** The page's answers as a frame waits for them (`settleBefore`). */
export const PAGE = {
  settle: (whole: boolean) => settleAnswers(undefined, whole),
  activity: answerActivity,
}

export const turn = () => turns(1)

/** The display frames a deterministic play gives one image at most (`drawFrame`, `PAUSE_MS`). */
export const LEFT_OUT_MOST = ceilDiv(PAUSE_MS, REFRESH_MS) + 1
/** Gives the page the display frame at the clock's time and waits for its image — the loop may
 *  draw once a promise it waits on settles —, on a deterministic play while the answers its draw
 *  waits on move (`settleBefore`). A deterministic play's frame is one image, one step of its
 *  world: a display frame its loop leaves out — the engine's pace, its cap (`skipsWebgpuFrame`) —
 *  lives none, so the next is given, the clock on, until the image is drawn, `LEFT_OUT_MOST` at
 *  most, none at a standing clock (#1598) nor in a fed run (`fed`). A timed play keeps what its
 *  loop leaves out. */
export async function drawFrame(
  rig: FrameRig,
  clock: BenchClock,
  image: { drew: boolean },
  fed: boolean,
) {
  const { answers } = rig.gpu
  const moved = async () => {
    const before = answerActivity() + (answers.asked?.() ?? 0)
    await settleBefore(answers, true, PAGE, settleDevice)
    return answerActivity() + (answers.asked?.() ?? 0) !== before
  }
  for (let given = 1; ; given++) {
    rig.browser.frame(clock.time)
    for (let wait = 0; !image.drew && wait < 64; wait++) await turn()
    while (!image.drew && fixedStep() && (await moved()))
      for (let wait = 0; !image.drew && wait < 64; wait++) await turn()
    if (image.drew || !fixedStep() || fed || clock.frozen || given >= LEFT_OUT_MOST) return
    tickClock(clock)
  }
}
