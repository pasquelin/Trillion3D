// What the proofs of an object standing in thin water draw (`water-reflection.gpu.ts`, `water-pole.gpu.ts`): shared by their page,
// which builds the worlds, and the tests, which work out where to look.
import { perspectiveSlope } from '../../../packages/math/src/projection/camera.ts'
import { length2 } from '../../../packages/math/src/vector/vector.ts'

type Rgb = readonly [number, number, number]
type Point = readonly [number, number, number]

/** The display, the camera's field in degrees and the depth of the still water, whose surface lies at height zero, metres. */
export const CANVAS = [480, 360] as const
export const FIELD = 50
export const DEPTH = 0.5

/** The bed's light (linear), dark so that what the surface adds is read. */
export const BED: Rgb = [0.05, 0.05, 0.05]

/** The red box that stands on the bed, its front face the plane z = `front`; the wall behind it in the wide view, whose reflection
 *  reaches the top of the image, where the screen's answer to a ray fades out. */
export const BOX = { color: [0.8, 0.02, 0.02] as Rgb, half: 0.5, top: 1.5, front: -0.5 }
export const WALL = { color: [0.8, 0.02, 0.02] as Rgb, half: 12, top: 9, front: -6 }

/** The pole that leans to the right as it goes down, blue above the water and green under it: its foot on the bed, its turn about the view's
 *  axis in radians, its half width and how far it stands out along itself. */
export const POLE = {
  above: [0.02, 0.02, 0.8] as Rgb,
  under: [0.02, 0.8, 0.02] as Rgb,
  foot: [0.15, -DEPTH, 0] as Point,
  turn: 0.3,
  half: 0.025,
  out: 1,
}

/** Each view: what stands in the water, where the camera stands and what it looks at. */
export const VIEWS = {
  box: { eye: [0, 1.2, 5], at: [0, 0, 0] },
  wall: { eye: [0, 1.6, 5], at: [0, 0, -2] },
  pole: { eye: [0, 2, 3.4], at: [0, 0, 0] },
} as const
export type PlantedView = keyof typeof VIEWS

/** The place in the display, in pixels from its top left corner, of the world point `point` in the view `view`. */
export function placeOf(view: PlantedView, [x, y, z]: Point) {
  const { eye, at } = VIEWS[view],
    [down, away] = [at[1] - eye[1], at[2] - eye[2]],
    long = length2(down, away),
    [sine, cosine] = [down / long, -away / long]
  const [up, back] = [y - eye[1], eye[2] - z],
    ahead = up * sine + back * cosine,
    focal = CANVAS[1] / 2 / perspectiveSlope(FIELD)
  return [
    CANVAS[0] / 2 + (x * focal) / ahead,
    CANVAS[1] / 2 - ((up * cosine - back * sine) * focal) / ahead,
  ]
}
