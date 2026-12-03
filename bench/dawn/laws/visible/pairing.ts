// Which pose the image on the canvas was drawn with (#1618): the visible law judges an image only
// against the pose the engine drew it with, never against the pose the path stands at when it
// reads. A bench frame is no engine image: answers landing while the bench settles may let the
// engine draw an image before the path set its next pose, and the display frame given after may draw
// none — the image read is then the one before, at the pose before (seed 2, fast, frame 61: the
// image of frame 60 to the byte, judged against the pose of 61). So the pose is set in the world's
// own `beforeFrame` hook — run ahead of every frame, the draw then made with what it placed
// (`world.beforeFrame`) — and each image the frame then puts on the canvas (`SHOWN_FRAME_VERDICTS`,
// told by `world.onFrame`) is noted with that pose. A held image (`still`, held on an answer, drawn
// and withheld) leaves the canvas as it was: it is the image of the frame posed now only where that
// frame's pose is exactly the pose the image was drawn with (`samePose`) — a still eye, a session
// reloading at one pose —, the engine then rightly drawing nothing new; else the canvas keeps the
// pose before's and the frame stays unpaired. Pure: `play.ts` hooks it to the world.
import { Buffer } from 'node:buffer'
import {
  SHOWN_FRAME_VERDICTS,
  type FrameVerdict,
} from '../../../../packages/sdk-core/src/contracts/metrics.ts'

/** The pose of the path's frame the engine is to draw (`want`), the one its frame under way was
 *  posed with, and the one the image on the canvas was drawn with (`shown`, -1 none yet); two
 *  frames stand at the very same pose where `samePose` says so. */
export function createPairing(samePose: (a: number, b: number) => boolean = (a, b) => a === b) {
  const state = { want: 0, posing: -1, shown: -1, count: 0 }
  return {
    /** The path's frame whose pose the next engine frames draw. */
    want(frame: number) {
      state.want = frame
    },
    /** An engine frame begins (`beforeFrame`): it is posed with the wanted frame, returned. */
    posed() {
      state.posing = state.want
      return state.want
    },
    /** An engine frame ended (`onFrame`) with `verdict`: an image shown is that pose's; one held
     *  is too, where its pose is the very pose the image on the canvas was drawn with. */
    ended(verdict: FrameVerdict | null | undefined) {
      if (!verdict) return
      if (SHOWN_FRAME_VERDICTS.has(verdict)) {
        state.shown = state.posing
        state.count++
      } else if (state.shown >= 0 && samePose(state.shown, state.posing)) state.shown = state.posing
    },
    /** The path's frame whose pose drew the image on the canvas, -1 none. */
    get shown() {
      return state.shown
    },
    /** The images shown so far: one more is a new image on the canvas, whatever its pose. */
    get count() {
      return state.count
    },
  }
}

/** Whether the image `rgba`, which the engine says it drew with the pose of `frame`, is the image
 *  judged before (`was`) to the byte though its pose was another and the eye moves (`moving`): the
 *  canvas presenting a stale image. None after a frame left unjudged (`was.last` null): the image
 *  before it is not the one next to this. */
export const staleImage = (
  was: { last: Uint8Array | null; pose: number },
  rgba: Uint8Array,
  frame: number,
  moving: boolean,
) => moving && was.pose !== frame && !!was.last && Buffer.compare(was.last, rgba) === 0
