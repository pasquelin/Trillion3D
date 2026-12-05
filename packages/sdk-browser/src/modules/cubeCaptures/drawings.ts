import type { ResolvedCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import { reaches, untouched, type Touched } from './reach.ts'
import type { CaptureHeld } from './schedule.ts'
import type { Seen } from './seen.ts'

/**
 * THE DRAWINGS OF A CAPTURE AND WHAT CHANGED WHILE THEY WERE DRAWN (`schedule.ts`): each drawing,
 * whole or a face per image, is numbered as it begins; what changes from then on is kept
 * (`unseen`) till its sight lands (`seenRead.ts`), and looked at again with that sight, which the one
 * before may not have seen. A drawing that begins before the sight of the one before landed carries
 * that one's changes apart (`carried`): it draws them, so its own sight looks at its own changes
 * alone, and the carried ones are looked at again only where it is refused for good.
 */

/** The boxes a drawing keeps of what changed meanwhile, past which it keeps the whole world. */
const UNSEEN_BOXES = 64

/** A drawing begun: the look it began at and its number (`CaptureHeld.drawing`). */
export interface Begun {
  readonly look: number
  readonly drawing: number
}

/** `t` kept into `kept`, the whole world past `UNSEEN_BOXES`. */
function keepInto(kept: Touched, t: Touched) {
  if (kept.all) return
  if (t.all || kept.boxes.length + t.boxes.length > UNSEEN_BOXES * 6) kept.all = true
  else for (const bound of t.boxes) kept.boxes.push(bound)
}

/** The change `t` kept by the drawing under way of `at` (`beginDrawing`). */
export function keepUnseen(at: CaptureHeld, t: Touched) {
  if (at.unseen) keepInto(at.unseen, t)
}

/** `at`, reached at look `look`: stale, behind those stale before it. */
export function markStale(at: CaptureHeld, look: number) {
  at.touchedAt = look
  if (!at.stale) at.staleSince = look
  at.stale = true
}

/** The drawing of `at` begins at look `look`: what changes from now on is kept till its sight
 *  lands, what the one before kept carried apart; its number. */
export function beginDrawing(at: CaptureHeld, look = 0): Begun {
  if (at.unseen) keepInto((at.carried ??= untouched()), at.unseen)
  at.unseen = untouched()
  return { look, drawing: ++at.drawing }
}

/** `at` was drawn, its drawing begun at look `begun`: no longer stale, unless a change reached it
 *  since, which keeps it stale behind the captures waiting longer. */
export function settleDrawn(at: CaptureHeld, begun: number) {
  if (at.touchedAt <= begun) at.stale = false
  else at.staleSince = at.touchedAt
}

/** The cube of `at`'s drawing `begun` written: settled (`settleDrawn`), and what the drawings
 *  before it carried is in it. */
export function cubeMade(at: CaptureHeld, begun: Begun) {
  settleDrawn(at, begun.look)
  at.carried = undefined
}

/** The sight of drawing `drawing` of `capture`, held as `at`, landed at look `look`: kept, and, that
 *  drawing still the last begun, what changed while it was drawn and read back asks it again where it
 *  reaches by that sight (`reaches`, among `captures`), however the sight before saw it. A drawing
 *  begun since keeps its changes for its own sight. */
export function sightLanded(
  at: CaptureHeld,
  seen: Seen | undefined,
  look: number,
  capture: ResolvedCubeCapture,
  captures: readonly ResolvedCubeCapture[],
  drawing = at.drawing,
) {
  at.seen = seen
  if (drawing !== at.drawing) return
  const kept = at.unseen
  at.unseen = at.carried = undefined
  if (kept && reaches(capture, kept, seen, captures)) markStale(at, look)
}

/** Drawing `drawing` of `capture`, held as `at`, refused for good at look `look`: what changed while
 *  it and the drawings it carried were drawn asks it again where it reaches by the sight it holds,
 *  else its reach (`reaches`, among `captures`). */
export function drawingRefused(
  at: CaptureHeld,
  look: number,
  capture: ResolvedCubeCapture,
  captures: readonly ResolvedCubeCapture[],
  drawing: number,
) {
  if (drawing !== at.drawing) return
  const kept = at.carried ?? untouched()
  if (at.unseen) keepInto(kept, at.unseen)
  at.unseen = at.carried = undefined
  if (reaches(capture, kept, at.seen, captures)) markStale(at, look)
}
