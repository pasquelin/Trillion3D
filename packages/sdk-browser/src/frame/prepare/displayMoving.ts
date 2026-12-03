import { adoptEntries } from '../../gpu/core/adoptEntries.ts'
import { VIEW_ROLE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { heldTargetGrant } from '../backend/state/gpu.ts'
import { scalesTargets } from '../backend/state/renderScale.ts'
import type { WebgpuView } from '../backend/state/view.ts'
import { frameStart } from '../scheduling.ts'
import { targetsHold } from './targets.ts'

/*
 * THE DISPLAY WHILE IT MOVES. A window's edge or a panel dragged asks a new size at every frame, and
 * each would remake the whole target set — a hundred textures, their first clear on the device — and
 * drop every history with it (`releaseTargets`): the frames fall behind the display and never
 * settle. So while the size moves the targets, their histories and the canvas's drawing buffer stay
 * as they are. The camera follows the box (`../../api/viewportApi.ts`): each image is drawn at the
 * box's shape into the targets in place, and the browser scales the buffer to the box, so the shapes
 * are right, at the targets' resolution, and nothing is allocated. The exact size is made at once
 * (`targetGrant.ts`) at the first move, a resize in one go; once the size rested (`REST_MS`); and
 * when it drifted too far from the targets (`DRIFT`). Only under the session's own loop, whose next
 * frame is sure to come at rest: a page that leads its frames may draw none (`ownLoop`).
 */

/** How long the size stays put to be at rest, ms: a hand pausing on its drag, about ten frames. No
 *  signal says a drag ended. An image between two moves says neither: see `keepsTargets`. */
const REST_MS = 150
/** How far, on either axis, the size may drift from the targets' while it moves: past it the image
 *  would show their resolution, or scale down past what the browser's filter holds. */
const DRIFT = 1.5

/** Whether `asked` is within `DRIFT` of `shown`, on one axis. */
const withinDrift = (asked: number, shown: number) =>
  asked <= shown * DRIFT && shown <= asked * DRIFT

/** A view drawn in the canvas's pixels, or at the shape of the main view's image while it draws —
 *  the marked depth, a mirror, any view but those known not to be —: none is drawn right on targets
 *  kept at another size. A view on a canvas of its own or a face of the sky is not moved by it, nor
 *  one parked. */
const followsTheCanvas = ({ rect, role, parked }: WebgpuView) =>
  !!rect || (!parked && role !== VIEW_ROLE.pageView && role !== VIEW_ROLE.skyFace)

/** Whether a display is drawn at `viewport`: one of nothing, at one pixel (`frameSizeOf`). */
const atViewport = (display: readonly number[], viewport: readonly number[]) =>
  display[0] === Math.max(1, viewport[0]!) && display[1] === Math.max(1, viewport[1]!)

/**
 * Whether the drawn view's targets in place stay while its size moves, its scale's bounds and its
 * history with them: asked at each of its frames, so it allocates nothing and reads no clock on a
 * steady one. The size moves while it moved within `REST_MS`, or moved again at the image after a
 * move: images further apart than that, on the heaviest scenes, are still a drag; and it stays within
 * `DRIFT` of theirs, past which the exact size is asked, nothing asked meanwhile. Only their size
 * differs from what the frame asks: what else they hold fits (`targetsHold`), which a size refused
 * and released leaves none of. A capture, a view that follows the canvas and the engine's own
 * views, sized by it, make the exact size; a grant held, a pyramid refused beside targets in place
 * among them, is asked on: the frames wait on it.
 */
export function keepsTargets(rt: WebgpuPagesRuntime) {
  const {
      gpu,
      views: { active, main },
      context,
      setup: { viewport },
    } = rt,
    { displaySize } = gpu
  if (!context.ownLoop) return false
  if (active !== main && active.role !== VIEW_ROLE.pageView) return false
  const move = (active.displayMove ??= { size: [...viewport], at: -Infinity, again: false })
  const moved = adoptEntries(move.size, viewport),
    again = moved && move.again,
    exact = atViewport(displaySize, viewport)
  move.again = moved
  if (exact && !moved) return false
  const now = frameStart()
  const moving = again || now - move.at < REST_MS
  if (moved) move.at = now
  return (
    moving &&
    !exact &&
    !heldTargetGrant(gpu) &&
    withinDrift(viewport[0], displaySize[0]!) &&
    withinDrift(viewport[1], displaySize[1]!) &&
    drawnAtAnotherSize(rt, scalesTargets(rt))
  )
}

/**
 * Whether the drawn view's image may be drawn at its box's shape in its targets in place although
 * their display size is another, as while the display moves (`keepsTargets`): not for a capture,
 * a view at a rectangle of the canvas, or the main view while a view follows the canvas; and only
 * their size differs from what the frame asks (`targetsHold`, a display colour of its own as `apart`
 * says). Drawn so, the image is the targets' resolution at the box's shape, scaled by the browser.
 */
export function drawnAtAnotherSize(rt: WebgpuPagesRuntime, apart: boolean) {
  const {
    views: { active, main, persistent },
    capture,
  } = rt
  return (
    (active === main || active.role === VIEW_ROLE.pageView) &&
    !capture.capturing &&
    !active.rect &&
    !(active === main && persistent.some(followsTheCanvas)) &&
    targetsHold(rt, apart)
  )
}

/** Whether the drawn view's image is of no shape its size asks, the exact one still to come: its
 *  targets are kept at another size, or drawn at a shape the size has left since, back at theirs. A
 *  frame held meanwhile is not the still one the page waits for, and a capture asks none of it. A
 *  size refused waits for its own answer. */
export function displayOwed({ gpu, setup: { viewport }, views: { active } }: WebgpuPagesRuntime) {
  const drawn = active.displayMove?.size
  return (
    !!gpu.hdrTexture &&
    !heldTargetGrant(gpu) &&
    (!atViewport(gpu.displaySize, viewport) ||
      (!!drawn && (drawn[0] !== viewport[0] || drawn[1] !== viewport[1])))
  )
}

/** The main view's next frame draws its exact size, whatever its size did: an image read back is
 *  asked at the size it is read at. */
export function restDisplay(rt: WebgpuPagesRuntime) {
  rt.views.main.displayMove = undefined
}
