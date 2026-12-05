import { rowAt } from '../rowRing.ts'
import { FRAME_WORD, type TimeRecord } from './record.ts'

/** The frame `timed`-th in `time`'s record of the frame's time, `from` its verdict (`VERDICT`),
 *  says `to` from now: an image drawn for its slot (`drawnOwed`) that went on the canvas with the
 *  verdict it was asked with, or was dropped before it (`notDrawn`) — what its windows count as
 *  shown or held (`frameWindow.ts`). Nothing once the row is written over, or with no record. */
export function amendFrameVerdict(
  time: TimeRecord | undefined,
  timed: number,
  from: number,
  to: number,
) {
  const ring = time?.frames
  if (!ring?.rows || timed < 0 || ring.filed - timed > ring.capacity) return
  const at = rowAt(ring, timed) + FRAME_WORD.verdict
  if (ring.rows[at] === from) ring.rows[at] = to
}
