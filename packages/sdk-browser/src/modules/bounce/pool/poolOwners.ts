/**
 * WHOM A POOL'S OPEN SERIES KEEPS AWAKE (#1773). The probes are the scene's, and any view may trace them; a view waits for the
 * series only where its own image owes it. What the world changed — the lights, a page, a caster — every view waits for (`world`).
 * What a view opened by its own move or turn (`viewDrawn`) that view waits for alone: a view held beside it stands, as nothing its
 * image shows changed. A view that draws while the series is closed holds what that image opens: a cell its jitter reads first.
 *
 * A camera in flight opens a round at each image, so the series never closes under it: what the world changed ends for the other
 * views once the passes read since have traced twice as many probes as are alive.
 */
export function createSeriesOwners(
  stats: Readonly<{ reads: number; queued: number; live: number }>,
) {
  const views = new Set<object>()
  let world = true,
    /** Whether a view moved since the world last changed: the series may then never close. */
    reopened = false,
    /** The probes traced since the world last changed, over the passes read. */
    traced = 0,
    /** The count of reads the first pass that took the world's change is read at; none till one did. */
    from = Infinity,
    seen = 0
  /** The passes read since the last image counted; a world that is traced twice over is the views' own from then. */
  const count = () => {
    if (stats.reads === seen) return
    seen = stats.reads
    if (seen >= from) traced += stats.queued
    if (reopened && traced > 0 && traced >= 2 * stats.live) world = false
  }
  return {
    /** The world changed: every view waits. */
    worldChanged() {
      world = true
      reopened = false
      traced = 0
      from = Infinity
    },
    /** A pass is encoded, whose statistics are read at `read`. */
    encoded(read: number) {
      from = Math.min(from, read)
    },
    /** `view` is drawn, the series `open` or closed before it; `changed`, whether it moved or turned. */
    viewDrawn(view: object, open: boolean, changed: boolean) {
      count()
      if (!open) {
        world = false
        views.clear()
      }
      if (!open || changed) views.add(view)
      reopened ||= changed
    },
    /** Whether `view` waits for the open series. */
    waits: (view: object) => world || views.has(view),
  }
}
