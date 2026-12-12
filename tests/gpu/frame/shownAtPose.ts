// A world's image of its camera's pose put on the canvas, drawn again till it is (`poseShown.ts`): what the mirror
// proofs read after a pose they did not hold (`mirrorPillarsPage.ts`, `mirrorResizePage.ts`).
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { ProofWorld } from './referenceWorld.ts'
import { shownAtItsPose } from './poseShown.ts'

/** Frames a pose is drawn again for while its image is not put on the canvas. */
const SHOWN_TRIES = 30

/** One image of `made` of its camera's pose on the canvas (`shownAtItsPose`): drawn again at the
 *  same pose while the engine withholds it — a load blocking on streaming after a jump — or holds
 *  an image of another pose, which the capture would read; refused by name past `SHOWN_TRIES`.
 *  `before` runs before each frame. Where it took more than one frame, the verdicts are said,
 *  `pose` naming it. */
export async function shownAtPose(made: ProofWorld, pose: string, before = () => {}) {
  const verdicts: (string | null)[] = []
  for (let k = 0; k < SHOWN_TRIES; k++) {
    before()
    made.world.render()
    await sessionOf(made.world).engine.flush({ image: false })
    verdicts.push(made.frames.at(-1)?.verdict ?? null)
    if (shownAtItsPose(made.frames)) {
      if (k > 0) console.log(`[${pose}]: shown after ${verdicts.join(', ')}`)
      return
    }
  }
  throw new Error(
    `SHOWN_AT_POSE: no image shown at ${pose} in ${SHOWN_TRIES} frames: ${verdicts.join(', ')}`,
  )
}
