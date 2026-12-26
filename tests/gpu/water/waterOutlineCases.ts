// The scene of the proof of what stands in clear water or before it (`waterOutlinePage.ts`), and where its plates lie in the image.

import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { alternates } from '../../kit/dots.ts'

export const CANVAS = [640, 480] as const
export const FOV = 45
export const EYE = [0, 1.25, 1.4] as const
/** How far below the horizon the eye looks, at the bed's middle. */
export const LOOK_DOWN = Math.atan2(EYE[1], EYE[2])

/** The bed's paint and how it is seen: plain, striped, striped by an eye that leans its head, striped under strong ripples that run. */
export type Bed = 'plain' | 'striped' | 'rolled' | 'rippled' | 'rushed' | 'unfollowed'
/** How far the head leans, and the ripples' height, as the slope of the normal. */
export const ROLL = 0.6
export const RIPPLES = 0.2
/** How many times faster than the others' the ripples of the beds `rushed` and `unfollowed` run: by calculation, not measured, the bed's
 *  history then slides some two rendered pixels an image. The rejection hides most of it here: a version whose layers slid with the bed
 *  past its tile passes too, and `outlineOverWater.test.ts` alone is red for it. The history of `unfollowed` follows the surface alone. */
export const RUSH = 8

/** A clear glass of index 1.5 over the bed, turned about its upright so that it bends what lies behind, and the pixels well within it
 *  (`boxOf`). */
export const LENS = { away: 0.6, at: [0, 0.12], side: 0.1, turn: 0.5, ior: 1.5 } as const
export const LENS_BOX = [290, 350, 92, 156] as const

/** How a plate is painted: opaque, or a layer over the water that covers it, adds its light, multiplies it or takes light away, or a glass
 *  that lets one colour of it through more than the others. */
export type Paint = 'opaque' | 'normal' | 'additive' | 'multiply' | 'subtractive' | 'glass'

/** The plates: how far from the eye along its axis, where across it and up, their side, metres, the angle they lean by in the image, their
 *  colour and how it is painted. */
export const PLATES: readonly {
  name: string
  away: number
  at: readonly [number, number]
  side: number
  lean: number
  color: readonly [number, number, number]
  paint: Paint
}[] = [
  {
    name: 'rock',
    away: 1.05,
    at: [0, -0.1],
    side: 0.2,
    lean: 0.07,
    color: [0.5, 0.5, 0.5],
    paint: 'opaque',
  },
  {
    name: 'board',
    away: 0.6,
    at: [0.14, 0.1],
    side: 0.13,
    lean: -0.06,
    color: [0.5, 0.5, 0.5],
    paint: 'opaque',
  },
  {
    name: 'pane',
    away: 0.6,
    at: [-0.14, 0.1],
    side: 0.13,
    lean: 0.05,
    color: [0.8, 0.8, 0.8],
    paint: 'normal',
  },
  {
    name: 'glow',
    away: 0.6,
    at: [-0.24, -0.1],
    side: 0.1,
    lean: 0.06,
    color: [0.4, 0.4, 0.4],
    paint: 'additive',
  },
  {
    name: 'filter',
    away: 0.6,
    at: [0.24, -0.1],
    side: 0.1,
    lean: -0.05,
    color: [0.05, 0.05, 0.05],
    paint: 'multiply',
  },
  {
    name: 'shade',
    away: 0.6,
    at: [0.11, -0.17],
    side: 0.1,
    lean: 0.07,
    color: [0.95, 0.95, 0.95],
    paint: 'subtractive',
  },
  {
    name: 'glass',
    away: 0.6,
    at: [-0.11, -0.17],
    side: 0.1,
    lean: -0.07,
    color: [0.9, 0.05, 0.05],
    paint: 'glass',
  },
]

/** Where the ray the water bends aims at bed that a plate hides, in display pixels of an image whose first row is the top one: the columns, then
 *  the rows. Beside the plate the bed next to it stands for it, a band along each side; behind it, the bed back along the ray, the fold. */
export const HIDDEN: Record<string, readonly [number, number, number, number]> = {
  'rock, left band': [252, 270, 185, 240],
  'rock, right band': [368, 385, 190, 300],
  'rock, fold': [272, 365, 190, 240],
  'board, left band': [396, 412, 10, 75],
  'board, right band': [522, 545, 20, 120],
  'board, fold': [412, 520, 15, 75],
}

/** The pixels of a box, by index in an image whose first row is the bottom one: turned by `roll` about the image's middle, as an eye that leans
 *  its head by it sees them. */
export function boxOf(
  [left, right, top, bottom]: readonly [number, number, number, number],
  roll = 0,
) {
  const [width, height] = CANVAS
  const [cos, sin] = [Math.cos(roll), Math.sin(roll)]
  const pixels: number[] = []
  for (let y = 2; y < height - 2; y++)
    for (let x = 2; x < width - 2; x++) {
      const [dx, dy] = [x + 0.5 - width / 2, y + 0.5 - height / 2]
      const [column, row] = [width / 2 + dx * cos + dy * sin, height / 2 + dy * cos - dx * sin]
      if (column > left && column < right && row > top && row < bottom)
        pixels.push((height - 1 - y) * width + x)
    }
  return pixels
}

/** The levels a place that alternates stands off both its neighbours by. */
const DOT_LEVELS = 8
/** How many of `pixels` alternate with their neighbours in `image` (RGBA), along its rows or its columns. */
export function dotsIn(image: ArrayLike<number>, pixels: readonly number[]) {
  const green = (i: number) => image[i * 4 + 1]!
  return pixels.filter(
    (i) =>
      alternates((k) => green(i + k), DOT_LEVELS) ||
      alternates((k) => green(i + k * CANVAS[0]), DOT_LEVELS),
  ).length
}

export const SIDES = ['left', 'right', 'top', 'bottom'] as const
type SideName = (typeof SIDES)[number]

/** How far up from the rock's middle its sides are clear of the water, metres. */
const ABOVE_WATER = 0.05

/** How many display pixels a metre spans at `away` from the eye. */
const scaleAt = (away: number) => CANVAS[1] / 2 / Math.tan((FOV / 2) * DEG2RAD) / away

/** The pixels, by index in an image whose first row is the bottom one, from `from` to `to` pixels outside each side of `plate`, the corners
 *  left out. The rock's lower half is under the water: its bottom is no side of the image, and its left and right are read above the water
 *  alone. */
export function bandsOf(plate: (typeof PLATES)[number], from: number, to: number) {
  const scale = scaleAt(plate.away)
  const half = (plate.side / 2) * scale
  const [cos, sin] = [Math.cos(plate.lean), Math.sin(plate.lean)]
  const bands: Record<SideName, number[]> = { left: [], right: [], top: [], bottom: [] }
  const [width, height] = CANVAS
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const dx = x + 0.5 - width / 2 - plate.at[0] * scale
      const dy = y + 0.5 - height / 2 - plate.at[1] * scale
      const [right, up] = [dx * cos + dy * sin, dy * cos - dx * sin]
      const within = (out: number, along: number) =>
        out - half >= from && out - half < to && Math.abs(along) < half - 8
      const i = y * width + x
      const read = plate.name !== 'rock' || up > ABOVE_WATER * scale
      if (read && within(right, up)) bands.right.push(i)
      else if (read && within(-right, up)) bands.left.push(i)
      else if (within(up, right)) bands.top.push(i)
      else if (within(-up, right)) bands.bottom.push(i)
    }
  return bands
}
