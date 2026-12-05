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
// pose before's and the frame stays unpaired. An image the frame pace puts on the canvas a refresh or
// more after its frame (`drawnOwed`) pairs nothing at its frame: its number is kept with the pose it
// was drawn at, and the frame that puts it on tells it (`FrameMetrics.owedShown`) — the canvas then
// holds that pose's image, whatever the pose of the frame that told it. A frame not drawn
// (`notDrawn`) pairs nothing, even at the pose the canvas holds. Pure: `play.ts` hooks it to the
// world.
import { Buffer } from 'node:buffer'
import {
  SHOWN_FRAME_VERDICTS,
  type FrameVerdict,
} from '../../../../packages/sdk-core/src/contracts/metrics.ts'

/** What an engine frame tells of its image as it ends (`world.onFrame`'s metrics): its verdict, its
 *  number in the world, and the number of a paced image the frame put on the canvas. */
export type FrameEnding = {
  frameVerdict?: FrameVerdict | null
  image?: number | null
  owedShown?: number | null
}

/** The verdicts whose image is drawn at the frame's pose; held ones that leave the canvas as it is. */
const DRAWN = new Set<FrameVerdict>([...SHOWN_FRAME_VERDICTS, 'drawnOwed'])
const KEPT = new Set<FrameVerdict>(['still', 'heldOnAnswer', 'targetsAwaited', 'withheld'])
/** The paced images kept at most, waiting to be told shown: past it the oldest is given up. */
const OWED_MOST = 64

/** The pose of the path's frame the engine is to draw (`want`), the one its frame under way was
 *  posed with, and the one the image on the canvas was drawn with (`shown`, -1 none yet); two
 *  frames stand at the very same pose where `samePose` says so. */
export function createPairing(samePose: (a: number, b: number) => boolean = (a, b) => a === b) {
  const state = { want: 0, posing: -1, shown: -1, count: 0 }
  /** Each paced image not yet told shown, by its number, with the pose it was drawn at. */
  const posesOf = new Map<number, number>()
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
    /** An engine frame ended (`onFrame`): a paced image it tells shown is the pose's it was drawn
     *  at; its own image, shown, is its pose's; paced, kept until told; held, its pose's too where
     *  that is the very pose the canvas image was drawn with; not drawn, nothing. */
    ended({ frameVerdict: verdict, image, owedShown }: FrameEnding) {
      // A paced image put on at this refresh: the canvas holds the pose it was drawn at.
      const owed = owedShown ?? undefined
      const pose = owed === undefined ? undefined : posesOf.get(owed)
      if (pose !== undefined) {
        posesOf.delete(owed!)
        state.shown = pose
        state.count++
      }
      if (!verdict) return
      if (verdict === 'drawnOwed' && typeof image === 'number') {
        posesOf.set(image, state.posing)
        if (posesOf.size > OWED_MOST) posesOf.delete(posesOf.keys().next().value!)
      } else if (DRAWN.has(verdict)) {
        state.shown = state.posing
        state.count++
      } else if (KEPT.has(verdict) && state.shown >= 0 && samePose(state.shown, state.posing))
        state.shown = state.posing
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
 *  judged before (`was`) to the byte though its pose was another and the scene seen from it is
 *  another — its brute-force reference `reference` names other objects at other pixels than the
 *  one of the pose before (`was.reference`): the canvas presenting a stale image. Two poses that see
 *  the same — a still eye, an eye past the scene's end seeing nothing — rightly show one image.
 *  None after a frame left unjudged (`was.last` null): the image before it is not the one next to
 *  this. */
export const staleImage = (
  was: { last: Uint8Array | null; pose: number; reference: Uint16Array | null },
  rgba: Uint8Array,
  frame: number,
  reference: Uint16Array,
) =>
  was.pose !== frame &&
  !!was.last &&
  !!was.reference &&
  Buffer.compare(was.last, rgba) === 0 &&
  Buffer.compare(
    new Uint8Array(was.reference.buffer, was.reference.byteOffset, was.reference.byteLength),
    new Uint8Array(reference.buffer, reference.byteOffset, reference.byteLength),
  ) !== 0
