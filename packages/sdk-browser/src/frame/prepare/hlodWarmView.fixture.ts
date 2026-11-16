// The drawn view the warm-ups' tests read (`hlodWarmView.ts`): an eye at the origin of a one-pixel
// view whose frustum keeps what lies ahead of it, along -z; and the residency's prefetch they ask.

/** The frustum's planes: what lies ahead along -z kept, the five others rejecting nothing. */
const AHEAD = [0, 0, -1, 0, ...[1, 2, 3, 4, 5].flatMap(() => [0, 0, 0, 1])]

/** The parts of a runtime the drawn view is read from: its size, its eye and its frustum. */
export const viewAhead = () => ({
  setup: { viewport: [1, 1] },
  selectionUniforms: { pixelScale: [1, 1], cameraWorld: [0, 0, 0] },
  gate: { cam: { planesRelative: Float64Array.from(AHEAD) } },
})

/** A residency's prefetch that lists each ask, its pages and updates (`asked`), and each one's
 *  record (`asks`): the updates it has left, as many as asked, 30 at most, as the residency's
 *  (`../../geometry/residency/pageRequests.ts`). */
export function prefetchLog() {
  const asked: [number[], number][] = [],
    asks: { left: number }[] = []
  const prefetch = (pages: number[], updates: number) => {
    const ask = { left: Math.min(updates, 30) }
    asked.push([pages, updates])
    asks.push(ask)
    return ask
  }
  return { asked, asks, prefetch }
}
