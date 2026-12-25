// The scene of the proof of what stands in clear water or before it (`waterOutlinePage.ts`), and where its plates lie in the image.

import { DEG2RAD } from '../../../packages/math/src/constants.ts'

export const CANVAS = [640, 480] as const
export const FOV = 45
export const EYE = [0, 1.25, 1.4] as const
/** How far below the horizon the eye looks, at the bed's middle. */
export const LOOK_DOWN = Math.atan2(EYE[1], EYE[2])

export type Bed = 'plain' | 'striped'

/** The plates: how far from the eye along its axis, where across it and up, their side, metres, the angle they lean by in the image, and
 *  their paint, and the lowest of it that is read, up from its middle. The rock's lower half is under the water: its bottom is no side of
 *  the image, and its left and right are read above the water alone. */
export const PLATES = [
  {
    name: 'rock',
    away: 1.05,
    at: [0, -0.1],
    side: 0.2,
    lean: 0.07,
    shade: 0.5,
    opacity: 1,
    from: 0.05,
  },
  {
    name: 'board',
    away: 0.6,
    at: [0.14, 0.1],
    side: 0.13,
    lean: -0.06,
    shade: 0.5,
    opacity: 1,
    from: -1,
  },
  {
    name: 'pane',
    away: 0.6,
    at: [-0.14, 0.1],
    side: 0.13,
    lean: 0.05,
    shade: 0.8,
    opacity: 0.5,
    from: -1,
  },
] as const

export const SIDES = ['left', 'right', 'top', 'bottom'] as const
type SideName = (typeof SIDES)[number]

/** How many display pixels a metre spans at `away` from the eye. */
const scaleAt = (away: number) => CANVAS[1] / 2 / Math.tan((FOV / 2) * DEG2RAD) / away

/** The pixels, by index in an image whose first row is the bottom one, from `from` to `to` pixels outside each side of `plate`, the corners
 *  left out. */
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
      const read = up > plate.from * scale
      if (read && within(right, up)) bands.right.push(i)
      else if (read && within(-right, up)) bands.left.push(i)
      else if (within(up, right)) bands.top.push(i)
      else if (within(-up, right)) bands.bottom.push(i)
    }
  return bands
}
