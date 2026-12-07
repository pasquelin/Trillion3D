import type { EngineCamera } from '../../camera/engineCamera.ts'
import { breakHeldFrame, type WebgpuView } from '../../frame/backend/state/view.ts'
import type { LentJitter } from '../../frame/backend/state/viewOverrides.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { taaRenderProjection } from '../../post/taa/frame.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/**
 * THE JITTER A MIRRORED VIEW FOLLOWS. A mirrored view is drawn steady, as in every play; while the main view is lent a
 * jitter (`ViewOverrides.jitter`, a reference capture's sample offset), its mirrored view takes the same offset in its own
 * pixels, so a reflected edge is drawn at its coverage as the same edge seen directly is, and the composite reads its image
 * through the projection that offset shifted.
 */

/** What a mirrored view follows the main view's lent jitter with: the jitter it is drawn with (`ViewOverrides.jitter`)
 *  and the view whose held image a move breaks. */
export interface MirrorJitter {
  readonly jitter: LentJitter
  readonly view: WebgpuView
}

/**
 * The jitter the main view's owner lends it given to the mirrored view of `held` drawn at `drawnWidth × drawnHeight`: the
 * same offset in the mirrored view's own pixels, its horizontal turned as its image is (`mirror.ts`, read flipped back by
 * the composite); none where the main view is drawn steady. A move draws the mirrored view again, never its held image.
 */
export function followMainJitter(
  rt: WebgpuPagesRuntime,
  held: MirrorJitter,
  drawnWidth: number,
  drawnHeight: number,
) {
  const lent = rt.views.main.overrides.jitter
  const { offset, grid } = held.jitter
  // None lent nor followed, as in every play: nothing to do.
  if (!lent && !grid[0]) return
  const lends = !!lent && lent.grid[0]! > 0
  const x = lends ? -lent.offset[0]! : 0,
    y = lends ? lent.offset[1]! : 0,
    width = lends ? drawnWidth : 0
  if (offset[0] !== x || offset[1] !== y || grid[0] !== width)
    breakHeldFrame(rt, held.view, CAUSE.mirrorJitterMoved)
  offset[0] = x
  offset[1] = y
  grid[0] = width
  grid[1] = lends ? drawnHeight : 0
}

/** The mirrored camera as the prefilter and the composite read it: its world matrix, near and projection. */
export interface DrawnMirrorView {
  world: ArrayLike<number>
  projection: Float64Array
  near: number
}

/**
 * The mirrored camera `cam` as its image is drawn, into `into`: its world matrix and near, and its projection shifted by
 * the jitter the view is lent (`taaRenderProjection`, `followMainJitter`), so the composite reads each point where the
 * image placed it — the unshifted projection would add the image's shift to the one the main view's point already
 * carries. Jitter leaves the projection's scales, which the prefilter reads, as they are. Drawn steady, as in every play,
 * the camera's own.
 */
export function drawnMirrorView(
  rt: WebgpuPagesRuntime,
  cam: EngineCamera,
  jitter: LentJitter,
  into: DrawnMirrorView,
): DrawnMirrorView | EngineCamera {
  if (!(jitter.grid[0]! > 0)) return cam
  into.world = cam.world
  into.near = cam.near
  taaRenderProjection(rt, cam, into.projection)
  return into
}
