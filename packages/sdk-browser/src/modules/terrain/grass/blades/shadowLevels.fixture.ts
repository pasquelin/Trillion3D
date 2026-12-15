// What the shadow levels' tests tell the maps by (`shadowLevels.test.ts` and its sibling): a list of the
// changes told, a sun overhead and an image of the view.

/** A list of the changes told: each box and whether it holds the moving casters alone. */
export function changesList() {
  const boxes: { lo: number[]; hi: number[]; moving: boolean }[] = []
  return {
    boxes,
    worldChanged(lo: ArrayLike<number>, hi: ArrayLike<number>, moving = false) {
      boxes.push({ lo: Array.from(lo), hi: Array.from(hi), moving })
    },
  }
}

/** A sun overhead whose clipmaps are centred on `origin`. */
export const overhead = (origin: number[]) => ({
  originWorld: origin,
  lightDirection: [0, -1, 0],
  levelBias: 0,
})
export const EVERYWHERE = [-1e6, -1e6, 1e6, 1e6]
export const IMAGE = (origin: number[], key: number[]) => ({
  suns: [overhead(origin)],
  sunCount: 1,
  low: -2,
  high: 5,
  extent: EVERYWHERE,
  reach: 0.61,
  key,
})
