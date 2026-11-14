// The image measures of the reference matrix (#1598), on one engine's captures: how much a picture
// moved from one capture to another, read by region — the whole image and twelve tiles, four across
// and three down —, the pixels of the moving objects left out where a still view's noise is read,
// or alone where the trail a moving object leaves is read. A pixel's move is the largest of its
// three colour channels' (alpha is not read), in levels of 255.
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import type { Picture } from '../ghost/judge.ts'

/** A rectangle of the image as shares of its width and height, y down: x0, y0, x1, y1. */
export type Share = readonly [number, number, number, number]
/** A rectangle of pixels, half open: x0, y0 inclusive, x1, y1 exclusive. */
type Rect = readonly [number, number, number, number]

/** The tiles a frame is read in, across and down. */
const TILE_COLUMNS = 4
const TILE_ROWS = 3

/** The levels a pixel's move is counted above. */
const STEPS = [8, 16] as const

/** What moved between two pictures over the pixels read: how many were read, the share whose move
 *  passed 8 and 16 levels, and the mean move. */
export type Change = { pixels: number; over8: number; over16: number; mean: number }

/** `share` in pixels of a `width` × `height` image, inside it; an empty rectangle where it falls outside. */
export function toPixels([x0, y0, x1, y1]: Share, width: number, height: number): Rect {
  const rect = [
    Math.max(0, Math.floor(x0 * width)),
    Math.max(0, Math.floor(y0 * height)),
    Math.min(width, Math.ceil(x1 * width)),
    Math.min(height, Math.ceil(y1 * height)),
  ] as const
  return rect[2] > rect[0] && rect[3] > rect[1] ? rect : [0, 0, 0, 0]
}

/** A mask of `width` × `height` (1 read, 0 not): the pixels of `inside` (all where `null`) less
 *  those of every rectangle of `outside`. */
export function regionMask(
  width: number,
  height: number,
  inside: Rect | null,
  outside: readonly Rect[] = [],
) {
  const mask = new Uint8Array(width * height)
  const [x0, y0, x1, y1] = inside ?? [0, 0, width, height]
  for (let y = y0; y < y1; y++) mask.fill(1, y * width + x0, y * width + x1)
  for (const [a, b, c, d] of outside)
    for (let y = b; y < d; y++) mask.fill(0, y * width + a, y * width + c)
  return mask
}

/** Refuses two pictures, or a picture and a mask, of different sizes. */
function sameSize(a: Picture, b: Picture, mask?: Uint8Array) {
  if (a.width !== b.width || a.height !== b.height || (mask && mask.length !== a.width * a.height))
    throw new Error(`BENCH_PARITY_SIZE: ${a.width}×${a.height} against ${b.width}×${b.height}`)
}

/** The move of pixel `p` (an index into the RGBA bytes) from `a` to `b`. */
const moveAt = (a: Uint8Array, b: Uint8Array, p: number) =>
  Math.max(Math.abs(a[p] - b[p]), Math.abs(a[p + 1] - b[p + 1]), Math.abs(a[p + 2] - b[p + 2]))

/** Counts a move into a tally: pixels, over 8, over 16, sum. */
function tally(into: Float64Array, at: number, move: number) {
  into[at]++
  if (move > STEPS[0]) into[at + 1]++
  if (move > STEPS[1]) into[at + 2]++
  into[at + 3] += move
}

const changeOf = (t: Float64Array, at: number): Change => {
  const pixels = t[at]
  return pixels
    ? { pixels, over8: t[at + 1] / pixels, over16: t[at + 2] / pixels, mean: t[at + 3] / pixels }
    : { pixels: 0, over8: 0, over16: 0, mean: 0 }
}

/** What moved from `a` to `b` over the pixels `mask` reads. */
export function change(a: Picture, b: Picture, mask: Uint8Array): Change {
  sameSize(a, b, mask)
  const t = new Float64Array(4)
  for (let i = 0; i < mask.length; i++) if (mask[i]) tally(t, 0, moveAt(a.rgba, b.rgba, i * 4))
  return changeOf(t, 0)
}

/** The name of the tile at column `c`, row `r`. */
const tileName = (r: number, c: number) => `r${r}c${c}`

/** What moved from `a` to `b` over the whole image (`all`) and each tile, only the pixels `read`
 *  marks (1) read in all of them, every one where it is `null`: one pass. */
export function changeByTile(a: Picture, b: Picture, read: Uint8Array | null) {
  sameSize(a, b, read ?? undefined)
  const { width, height } = a
  const tiles = TILE_COLUMNS * TILE_ROWS
  const t = new Float64Array((tiles + 1) * 4)
  for (let y = 0; y < height; y++) {
    const row = Math.min(TILE_ROWS - 1, Math.floor((y * TILE_ROWS) / height))
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (read && !read[i]) continue
      const column = Math.min(TILE_COLUMNS - 1, Math.floor((x * TILE_COLUMNS) / width))
      const move = moveAt(a.rgba, b.rgba, i * 4)
      tally(t, 0, move)
      tally(t, 4 * (1 + row * TILE_COLUMNS + column), move)
    }
  }
  const out: Record<string, Change> = { all: changeOf(t, 0) }
  for (let r = 0; r < TILE_ROWS; r++)
    for (let c = 0; c < TILE_COLUMNS; c++)
      out[tileName(r, c)] = changeOf(t, 4 * (1 + r * TILE_COLUMNS + c))
  return out
}

/** The mean of several changes, each weighed by the pixels it read. */
export function meanChange(changes: readonly Change[]): Change {
  const pixels = changes.reduce((sum, c) => sum + c.pixels, 0)
  if (!pixels) return { pixels: 0, over8: 0, over16: 0, mean: 0 }
  const of = (key: 'over8' | 'over16' | 'mean') =>
    changes.reduce((sum, c) => sum + c[key] * c.pixels, 0) / pixels
  return { pixels, over8: of('over8'), over16: of('over16'), mean: of('mean') }
}

/** `picture` shrunk `factor` times each way, each pixel the mean of the block it covers (a box
 *  filter; the last row and column of blocks cover what is left). */
export function shrink(picture: Picture, factor: number): Picture {
  const width = Math.max(1, Math.floor(picture.width / factor))
  const height = Math.max(1, Math.floor(picture.height / factor))
  const rgba = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [ys, ye] = [y * factor, y === height - 1 ? picture.height : (y + 1) * factor]
      const [xs, xe] = [x * factor, x === width - 1 ? picture.width : (x + 1) * factor]
      const sum = [0, 0, 0]
      for (let v = ys; v < ye; v++)
        for (let u = xs; u < xe; u++) {
          const p = (v * picture.width + u) * 4
          for (let k = 0; k < 3; k++) sum[k] += picture.rgba[p + k]
        }
      const n = (ye - ys) * (xe - xs)
      for (let k = 0; k < 3; k++) rgba[(y * width + x) * 4 + k] = Math.round(sum[k] / n)
      rgba[(y * width + x) * 4 + 3] = 255
    }
  return { width, height, rgba }
}

/** The pixels of `rect` out of `picture`, opaque. */
export function cut(picture: Picture, [x0, y0, x1, y1]: Rect): Picture {
  const [width, height] = [x1 - x0, y1 - y0]
  const rgba = new Uint8Array(Math.max(0, width * height * 4))
  for (let y = 0; y < height; y++)
    rgba.set(
      picture.rgba.subarray(
        ((y0 + y) * picture.width + x0) * 4,
        ((y0 + y) * picture.width + x1) * 4,
      ),
      y * width * 4,
    )
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
  return { width, height, rgba }
}

/** A rectangle of `width` × `height` pixels centred on `share`'s centre, moved inside the image. */
export function around(share: Share, width: number, height: number, image: Picture): Rect {
  const [w, h] = [Math.min(width, image.width), Math.min(height, image.height)]
  const cx = ((share[0] + share[2]) / 2) * image.width
  const cy = ((share[1] + share[3]) / 2) * image.height
  const x0 = clamp(Math.round(cx - w / 2), 0, image.width - w)
  const y0 = clamp(Math.round(cy - h / 2), 0, image.height - h)
  return [x0, y0, x0 + w, y0 + h]
}

/** Two pictures side by side, `left` then `right`, on the taller one's height (black below the shorter). */
export function sideBySide(left: Picture, right: Picture, gap = 8): Picture {
  const width = left.width + gap + right.width
  const height = Math.max(left.height, right.height)
  const rgba = new Uint8Array(width * height * 4)
  for (const [picture, x0] of [
    [left, 0],
    [right, left.width + gap],
  ] as const)
    for (let y = 0; y < picture.height; y++)
      rgba.set(
        picture.rgba.subarray(y * picture.width * 4, (y + 1) * picture.width * 4),
        (y * width + x0) * 4,
      )
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
  return { width, height, rgba }
}
