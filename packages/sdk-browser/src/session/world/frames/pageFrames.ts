/** The milliseconds without a frame asked after which a page draws nothing: three images at 30 a second. */
const IDLE_MS = 100
/** The most a slow page is waited for, in milliseconds: one that asked frames further apart draws none in a row. */
const LONGEST_IDLE_MS = 1000

/** The frame the page asks itself (`render`, `world.render`), and whether it asks no more (`pageIdle`): three of its last gap without one, between
 *  `IDLE_MS` and `LONGEST_IDLE_MS`, so a heavy page's own frames, far apart, are not taken for a page that stopped. */
export function pageFrames<T>(render: (ahead?: () => void) => T) {
  let last = -Infinity,
    gap = Infinity
  return {
    render(ahead?: () => void) {
      const now = performance.now()
      gap = now - last
      last = now
      return render(ahead)
    },
    /** Whether the page has stopped, `since` the start of a wait at the earliest. */
    pageIdle(since: number) {
      const held = gap < LONGEST_IDLE_MS ? Math.min(LONGEST_IDLE_MS, 3 * gap) : 0
      return performance.now() - Math.max(last, since) >= Math.max(IDLE_MS, held)
    },
  }
}
