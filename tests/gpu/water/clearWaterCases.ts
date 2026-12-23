// What the proof of clear water draws: shared by its page, which builds the worlds, and the test, which holds the image
// through the water to the one without it.

/** The display, and the depth of the still, clear water over its bed, in metres. */
export const CANVAS = [480, 360] as const
export const DEPTH = 0.5

/** The bed's light (linear) under the pebbles, and theirs: each one's own channel, so that its place is that channel's. */
export const BED = [0.02, 0.02, 0.02] as const
export const PEBBLES = [
  { color: [0.8, 0.02, 0.02], at: [-1.2, 0.01, 0.8] },
  { color: [0.02, 0.8, 0.02], at: [0, 0.01, 0] },
  { color: [0.02, 0.02, 0.8], at: [1.2, 0.01, -1] },
] as const
/** A pebble's side, in metres. */
export const PEBBLE = 0.3

/** The bed of the straight edges, and the bar laid on it that makes them: from `at` metres of the middle, across and down. */
export const PALE = [0.6, 0.5, 0.4] as const
export const BAR = { color: [0.1, 0.1, 0.1] as const, at: 1.03, thick: 0.6 }

/** What each view shows: the bar's two edges seen straight down, or the pebbles seen from 45° above. */
export type Scene = 'edges' | 'pebbles'

/** The worlds: each scene at the scales it is drawn at, dry, then under water for each downsample of the copy. */
export interface ClearWaterCase {
  scene: Scene
  scale: number
  factor: 1 | 2
}
export const DRY: readonly Omit<ClearWaterCase, 'factor'>[] = [
  { scene: 'edges', scale: 1 },
  { scene: 'pebbles', scale: 1 },
  { scene: 'pebbles', scale: 0.5 },
]
export const CASES: readonly ClearWaterCase[] = DRY.flatMap((dry) =>
  ([1, 2] as const).map((factor) => ({ ...dry, factor })),
)

/** How far an edge may stand from its dry place, in display pixels: less than the half pixel a misplaced read of the copy
 *  moves it by; how far a pebble may; and the display levels a pixel seen through the water at factor 1 may differ by. */
export const TOLERANCE = { edge: 0.25, pebble: 3, levels: 3 }
