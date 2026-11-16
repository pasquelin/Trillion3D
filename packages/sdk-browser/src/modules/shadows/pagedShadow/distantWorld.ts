/**
 * WHAT THE DISTANT LAMPS' MAPS ARE DRAWN FROM, AS THE LAST PLAN READ IT. A distant lamp
 * (`distantLights.ts`) is drawn once and kept, whatever moves — the casters' invalidations leave it
 * alone —, and drawn again on its turn in the schedule. That turn draws only where what the map
 * would draw changed since it was drawn (`PagedShadowLightCache.drawnSince`): the world, here, or the lamp's
 * own record (`PagedShadowLightCache.noteRecord`). A still world's turn draws nothing, counts no page and is
 * no cause of the maps' settle, so a still view rests; a world that changes keeps the schedule as it
 * was, every lamp drawn on its turn until one turn has drawn it since the last change, and a lamp
 * of the plan owed its turn till then is a cause (`PagedShadowLightCache.owesTurn`). A change
 * missed would leave a lamp's shadow stale, worse than a page drawn: when in doubt the world moves.
 */
import { copyInto, sameValues } from '../../../../../math/src/matrix/matrixElements.ts'

/** The world the plans read, and when it last changed. */
export class PagedShadowWorldWatch {
  /** The stamp of the plan the world last changed for (`PagedShadowCacheManager.frameStamp`): a map drawn
   *  by an earlier plan may draw otherwise now. */
  changedAt = 0
  /** What the last plan read that every view reads alike. */
  private readonly held: number[] = []
  /** What each view's last plan read of the view's own — its view revision, its camera —, by the
   *  view's name. */
  private readonly views = new Map<string, number[]>()

  /** The plan of stamp `next`, of the view `view`, reads the world as the numbers `shared`, which
   *  every view reads alike, `own`, the view's own, and `moved`, what changed beside them: where
   *  `moved` holds, or anything differs from what the last plan read — of the view's own, the last
   *  plan of the view —, the world changed for that plan. A view's first plan reads numbers of its
   *  own none held: a change. */
  note(
    next: number,
    shared: ArrayLike<number>,
    view: string,
    own: ArrayLike<number>,
    moved: boolean,
  ) {
    let held = this.views.get(view)
    if (!held) this.views.set(view, (held = []))
    const same = sameValues(shared, this.held) && sameValues(own, held)
    copyInto(this.held, shared)
    copyInto(held, own)
    if (moved || !same) this.changedAt = next
  }

  /** `view` is no longer drawn: what it read goes with it. */
  dropView(view: string) {
    this.views.delete(view)
  }
}
