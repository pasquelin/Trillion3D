// What the proof of clear water draws: shared by its page, which builds the worlds, and the test, which holds the image
// through the water to the one without it.

import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'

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

/** What a view shows: the bar's two edges seen straight down, or the pebbles seen from 45° above, in perspective or in an
 *  orthographic view; and the scale it is drawn at. */
export interface ClearWaterView {
  scene: 'edges' | 'pebbles'
  scale: number
  flat?: boolean
}
/** A view under water: its index of refraction and the downsample of the copy. */
export interface ClearWaterCase extends ClearWaterView {
  index: number
  factor: 1 | 2
}
export const DRY: readonly ClearWaterView[] = [
  { scene: 'edges', scale: 1 },
  { scene: 'pebbles', scale: 1 },
  { scene: 'pebbles', scale: 0.5 },
  { scene: 'pebbles', scale: 1, flat: true },
]
/** An index of one bends nothing: the bed as it is dry. */
export const CASES: readonly ClearWaterCase[] = DRY.flatMap((dry) =>
  [1, 1.33].flatMap((index) => ([1, 2] as const).map((factor) => ({ ...dry, index, factor }))),
)

/** Where the camera stands, looking at the origin; its field in degrees; the height an orthographic one shows. */
export const EYES = { edges: [0, 4, 0], pebbles: [0, 4, 4] } as const
export const FIELD = 50
export const TALL = 5

/** The most a place may differ from the one expected, in display pixels: an edge and a pebble under an index of one, less
 *  than the half pixel a misplaced read of the copy moves them by; and under a bending one, whose image is no copy of the dry one. The
 *  display levels a pixel may differ by at factor 1 under an index of one. */
export const TOLERANCE = { edge: 0.25, pebble: 0.4, bent: 1.5, levels: 3 }

type Point = readonly number[]

/** The place in the display, in pixels from its middle (right, down), of the world point `point` in the view `view`. */
function placeOf({ scene, flat }: ClearWaterView, point: Point) {
  const from = point.map((c, i) => c - EYES[scene][i]!),
    lean = scene === 'edges' ? 0 : Math.SQRT1_2,
    fall = scene === 'edges' ? 1 : Math.SQRT1_2
  // The view's axes, looking down by the slope of the eye: forward (0, −fall, −lean), up (0, lean, −fall).
  const ahead = -fall * from[1]! - lean * from[2]!,
    up = lean * from[1]! - fall * from[2]!,
    focal = CANVAS[1] / 2 / perspectiveSlope(FIELD)
  const scale = flat ? CANVAS[1] / TALL : focal / ahead
  return [from[0]! * scale, -up * scale]
}

/** How far the water of index `index` moves what stands at `point` in the view, in display pixels (right, down): Snell's law, by
 *  the point of the surface whose bent ray reaches it. */
export function shiftOf(view: ClearWaterView, index: number, point: Point) {
  const under = DEPTH - point[1]!,
    bent = (sine: number) => under * Math.tan(Math.asin(sine / index))
  let surface: number[]
  if (view.flat) surface = [point[0]!, DEPTH, point[2]! + bent(Math.SQRT1_2)]
  else {
    const eye = EYES[view.scene],
      over = eye[1] - DEPTH,
      away = [point[0]! - eye[0], point[2]! - eye[2]],
      far = length2(away[0]!, away[1]!)
    // The ray's distance at the surface grows with what it reaches at the bed: halved down to it.
    let [low, high] = [0, far]
    for (let k = 0; k < 50; k++) {
      const at = (low + high) / 2
      if (at + bent(at / length2(at, over)) < far) low = at
      else high = at
    }
    surface = [eye[0] + (away[0]! * low) / far, DEPTH, eye[2] + (away[1]! * low) / far]
  }
  const [wet, dry] = [placeOf(view, surface), placeOf(view, point)]
  return wet.map((c, i) => c - dry[i]!)
}
