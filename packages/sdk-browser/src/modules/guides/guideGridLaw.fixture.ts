// The measures the ground grid's laws read (`guideGridLaw.test.ts`), on the shipped program run
// pixel by pixel (`guideGrid.fixture.ts`): the image as the eye gets it — the premultiplied light
// laid over a ground in light, as the display seen as light blends it —, its gap to the same grid drawn
// finer, its flicker as the camera walks, and the ink along rows towards the horizon.
import { srgbToLinear } from '../../../../math/src/color/color.ts'
import { gridLook } from './guideGrid.ts'
import { gridInk, gridUniform, nearnessAt, rowAhead, type GridCamera } from './guideGrid.fixture.ts'

/** The view the laws are measured on, its pixel ratios (one and two image pixels to the CSS pixel,
 *  the desktop's screen the second), and the ground under the grid (the bottom of the desktop
 *  editor's sky). */
export const VIEW = [320, 180] as const
export const RATIO = 2
export const RATIOS = [1, 2] as const
export const GROUND = [0x8c / 255, 0x9c / 255, 0xb0 / 255]
/** The look measured: the maintainer's step, the axes left out (the grid alone is measured). */
export const LOOK = gridLook({ step: 0.5, axisWidth: 1e-9 })

/** The light the eye gets of a pixel of premultiplied `ink` (light) at `at` laid over the ground,
 *  as the display seen as light blends it: the mean of its three channels. */
export function lightOf(ink: ArrayLike<number>, at: number) {
  let sum = 0
  for (let c = 0; c < 3; c++) sum += ink[at + c]! + srgbToLinear(GROUND[c]!) * (1 - ink[at + 3]!)
  return sum / 3
}

/** The light a line of the look's colour takes off the ground: what a share of the moiré is of. */
export const LINE_CONTRAST = Math.abs(
  lightOf([...[0x45, 0x48, 0x4e].map((v) => srgbToLinear(v / 255)), 1], 0) -
    lightOf([0, 0, 0, 0], 0),
)

/** The rows `from` to `to` of the grid seen by `camera` at `ratio`, `finer` times finer each way —
 *  its widths, pixels of the screen, as many times wider — and brought back to the view's pixels by
 *  a box in light (`finer` 1: as drawn): their light, row by row. */
export function lightRows(
  camera: GridCamera,
  [from, to]: readonly [number, number],
  finer = 1,
  ratio: number = RATIO,
) {
  const [width, height] = VIEW
  const look =
    finer === 1
      ? LOOK
      : gridLook({
          ...LOOK,
          width: LOOK.width * finer,
          majorWidth: LOOK.majorWidth * finer,
          axisWidth: LOOK.axisWidth * finer,
        })
  const u = gridUniform(look, camera, [width * finer, height * finer], ratio * finer)
  const ink = gridInk(u, width * finer, from * finer, to * finer)
  const light = new Float64Array(width * (to - from))
  for (let row = 0; row < (to - from) * finer; row++)
    for (let column = 0; column < width * finer; column++)
      light[Math.floor(row / finer) * width + Math.floor(column / finer)]! +=
        lightOf(ink, (row * width * finer + column) * 4) / (finer * finer)
  return light
}

/** The bands of distance ahead, in heights of the eye: near, middle (to where the haze starts),
 *  far (to two and a half times as far). */
export const BANDS = [
  ['near', 1.5, 5],
  ['middle', 5, 20],
  ['far', 20, 50],
] as const

/** The first of the `rows` rows centred where the plane lies at the middle of the band `band` of
 *  `camera`'s view, none where that row is out of the view. */
export function bandRows(camera: GridCamera, [, near, far]: (typeof BANDS)[number], rows: number) {
  const u = gridUniform(LOOK, camera, VIEW, RATIO)
  const middle = rowAhead(u, VIEW[0] / 2, Math.sqrt(near * far) * camera.height)
  const first = Math.round(middle - rows / 2)
  return first >= 0 && first + rows <= VIEW[1] ? first : undefined
}

/** The moiré of the rows `from` to `from + 16` of `camera`'s view, in shares of a line's contrast:
 *  the gap to the grid drawn four times finer, averaged over blocks of 8 by 8 pixels, the root of
 *  the mean of their squares. */
export function moire(camera: GridCamera, from: number, ratio: number = RATIO) {
  const drawn = lightRows(camera, [from, from + 16], 1, ratio),
    finer = lightRows(camera, [from, from + 16], 4, ratio)
  const [width] = VIEW
  let sum = 0,
    blocks = 0
  for (let block = 0; block < 2; block++)
    for (let left = 0; left < width; left += 8) {
      let gap = 0
      for (let row = 0; row < 8; row++)
        for (let column = left; column < left + 8; column++) {
          const at = (block * 8 + row) * width + column
          gap += drawn[at]! - finer[at]!
        }
      sum += (gap / 64) ** 2
      blocks++
    }
  return Math.sqrt(sum / blocks) / LINE_CONTRAST
}

/** `camera` walked `metres` ahead, along the ground. */
export function walked(camera: GridCamera, metres: number): GridCamera {
  const yaw = (camera.yaw * Math.PI) / 180
  return { ...camera, x: camera.x - Math.sin(yaw) * metres, z: camera.z - Math.cos(yaw) * metres }
}

/** How many pixels the plane at the row `row` in the middle of the view slides by as `camera` walks
 *  a metre: read on the rows, where the plane a given distance ahead lies. */
export function slidePerMetre(camera: GridCamera, row: number) {
  const trial = 0.01
  const u = gridUniform(LOOK, camera, VIEW, RATIO),
    moved = gridUniform(LOOK, walked(camera, trial), VIEW, RATIO)
  const x = VIEW[0] / 2
  const distance = 1 / nearnessAt(u, x, row + 0.5)
  const nearer = trial * Math.cos((camera.pitch * Math.PI) / 180)
  return Math.abs(rowAhead(moved, x, distance - nearer) - (row + 0.5)) / trial
}

/** The flicker of the rows `from` to `from + 8` as `camera` walks `steps` steps of `slide` pixels,
 *  drawn `finer` times finer at `ratio`: the mean square of the second difference of each pixel's light from
 *  one step to the next, in shares of a line's contrast squared. */
export function flicker(
  camera: GridCamera,
  from: number,
  [slide, finer, ratio]: readonly [number, number, number],
  steps = 16,
) {
  const metres = slide / slidePerMetre(camera, from + 4)
  const frames = Array.from({ length: steps }, (_, k) =>
    lightRows(walked(camera, k * metres), [from, from + 8], finer, ratio),
  )
  let sum = 0,
    count = 0
  for (let k = 1; k + 1 < steps; k++)
    for (let at = 0; at < frames[k]!.length; at++) {
      sum += (frames[k + 1]![at]! - 2 * frames[k]![at]! + frames[k - 1]![at]!) ** 2
      count++
    }
  return sum / count / LINE_CONTRAST ** 2
}
