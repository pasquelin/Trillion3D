// The stones of the proof of the bed under rippled water (`waterDotsPage.ts`): one a cell of a grid, small enough that no two overlap
// from the proof's eye, each 5 mm at least over the bed and over or under those of the cells beside it.
import { mulberry32 } from '../../../packages/math/src/sequence/random.ts'

/** The light of the darkest stone and of the palest. */
const SHADES = [0.04, 0.45] as const
/** The sides of the stones and of their cells, metres, how far one lies off its cell's middle, across and along the view. */
const SIZES = [0.03, 0.055] as const
const CELL = 0.12
const OFF = [0.01, 0.004] as const
/** The cells, from the middle out and along the view, and the middle of the first. */
const CELLS = [11, 18] as const
const FIRST = [0.1, -1.24] as const
/** The step between the heights of the stones, metres. */
const RISE = 0.005

export interface Stone {
  readonly at: readonly [x: number, y: number, z: number]
  readonly size: readonly [wide: number, long: number]
  readonly turn: number
  readonly shade: number
}

/** The stones of one side of the view. */
export function stonesOf(): Stone[] {
  const random = mulberry32(11)
  const between = (low: number, high: number) => low + (high - low) * random()
  return Array.from({ length: CELLS[0] * CELLS[1] }, (_, k) => {
    const [i, j] = [k % CELLS[0], Math.floor(k / CELLS[0])]
    return {
      at: [
        FIRST[0] + i * CELL + between(-OFF[0], OFF[0]),
        RISE * (1 + (i % 2) + 2 * (j % 2)),
        FIRST[1] + j * CELL + between(-OFF[1], OFF[1]),
      ],
      size: [between(...SIZES), between(...SIZES)],
      turn: between(0, Math.PI),
      shade: between(...SHADES),
    }
  })
}
