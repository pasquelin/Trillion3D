/**
 * THE CONTACT SHEET (#1598): the images of a ghost proof's play laid side by side in their order,
 * as a slide film, so the eye sees each image the engine drew: the last ones of the motion, the
 * stop, the ones after it till the pass should have forgotten the mover
 * (`tests/gpu/ghost/ghostSheet.ts`). Each tile is the crop around the wake at the image's own
 * pixels — never shrunk; a small crop drawn ×2 or ×3 by nearest —, labelled by its place from the
 * stop (−2, −1, 0 the stop, +1 …), the label of the image a check reads in yellow; on it, a
 * one-pixel line where the mover is (yellow) and round all it swept (cyan). A tile stacks its
 * layers — the live image, its reference, their difference eight times over —, laid by one
 * layout (`sheetLayout`), pure.
 *
 * The cap: 12 tiles a row, 36 a sheet, 8192 pixels a side; within it the stop and the five from the
 * one a check reads are kept first, then the last of the motion, then the first ones after the
 * stop (`keptImages`).
 */
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'

const TILES_A_ROW = 12
const MOST_TILES = 36
const MOST_SIDE = 8192
/** The images of the motion a sheet keeps before the stop; the images past the forgetting ones. */
const BEFORE = 8
const PAST = 4
/** The side a crop's zoom aims at, and the largest zoom. */
const ZOOM_AIM = 192
const MOST_ZOOM = 3
const GAP = 4
/** The digits' pixel size, and the label strip's height above a tile. */
const GLYPH = 2
const LABEL = 5 * GLYPH + 4
const DIFFERENCE_GAIN = 8

/** A rectangle of the screen, in pixels, its rows counted from the bottom as a mask's. */
interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** A tile: its place from the stop, whether a check reads it, and its layers' crops, top row first —
 *  the live image, its reference, the mover's mask there. */
export interface Tile {
  place: number
  marked: boolean
  live: Uint8Array
  reference: Uint8Array
  now: Uint8Array
}

/** An image: its size and its pixels, RGBA, top row first, in a buffer of their own. */
export interface Sheet {
  width: number
  height: number
  rgba: Uint8Array<ArrayBuffer>
}

/** The zoom of a crop and the tiles a sheet of `layers` layers holds at most. */
export function sheetFit(crop: Pick<Rect, 'width' | 'height'>, layers: number) {
  const zoom = clamp(Math.floor(ZOOM_AIM / Math.max(crop.width, crop.height)), 1, MOST_ZOOM)
  const cellWidth = crop.width * zoom + GAP,
    cellHeight = LABEL + layers * (crop.height * zoom + GAP)
  const columns = clamp(Math.floor((MOST_SIDE - GAP) / cellWidth), 1, TILES_A_ROW)
  const rows = Math.max(1, Math.floor((MOST_SIDE - GAP) / cellHeight))
  return { zoom, columns, cellWidth, cellHeight, most: Math.min(MOST_TILES, columns * rows) }
}

/** The places a sheet keeps (`Tile.place`) of a play of `motion` images before its stop, whose
 *  pass forgets in `forget` images, at most `most`, in their order. The room goes first to the stop
 *  and the tail — the image a check reads and the `PAST` after it (from the first after the stop
 *  where the pass forgets in none) —, then to the last of the motion, then to the first after the
 *  stop: the stop and the image a check reads are kept wherever `most` holds two. */
export function keptImages(motion: number, forget: number, most: number) {
  const first = Math.max(1, forget)
  const tail = Math.min(forget + PAST - first + 1, most - 1)
  const before = Math.min(BEFORE, motion, most - 1 - tail)
  const head = Math.min(first - 1, most - 1 - tail - before)
  return [
    ...Array.from({ length: before + 1 }, (_, k) => k - before),
    ...Array.from({ length: head }, (_, k) => k + 1),
    ...Array.from({ length: tail }, (_, k) => first + k),
  ]
}

/** Where tile `i` of `count` and its layers stand on a sheet of crops of `crop` (`sheetFit`): the
 *  sheet's size, a layer's top-left corner, the label's. */
export function sheetLayout(crop: Pick<Rect, 'width' | 'height'>, count: number, layers: number) {
  const { zoom, columns: most, cellWidth, cellHeight } = sheetFit(crop, layers)
  const columns = clamp(count, 1, most)
  const rows = ceilDiv(count, columns)
  const corner = (i: number): [number, number] => [
    GAP + (i % columns) * cellWidth,
    GAP + Math.floor(i / columns) * cellHeight,
  ]
  return {
    zoom,
    width: GAP + columns * cellWidth,
    height: GAP + rows * cellHeight,
    tile: { width: crop.width * zoom, height: crop.height * zoom },
    at(i: number, layer: number): [number, number] {
      const [x, y] = corner(i)
      return [x, y + LABEL + layer * (crop.height * zoom + GAP)]
    },
    label: corner,
  }
}

/** The box round a mask's covered pixels, grown by `margin` and held to the screen; the whole
 *  screen where none is. */
export function cropOf(mask: Uint8Array, width: number, height: number, margin = 8): Rect {
  let x0 = width,
    y0 = height,
    x1 = -1,
    y1 = -1
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue
    const x = p % width,
      y = (p - x) / width
    x0 = Math.min(x0, x)
    x1 = Math.max(x1, x)
    y0 = Math.min(y0, y)
    y1 = Math.max(y1, y)
  }
  if (x1 < 0) return { x: 0, y: 0, width, height }
  const [left, bottom] = [Math.max(0, x0 - margin), Math.max(0, y0 - margin)]
  const [right, top] = [Math.min(width - 1, x1 + margin), Math.min(height - 1, y1 + margin)]
  return { x: left, y: bottom, width: right - left + 1, height: top - bottom + 1 }
}

/** The `crop` of an image or a mask of the screen's `width`, `size` bytes a pixel, top row first,
 *  from a `source` that lays its rows from the bottom, as a mask and a GPU read do. */
export function cropped(source: Uint8Array, width: number, crop: Rect, size: number) {
  const out = new Uint8Array(crop.width * crop.height * size)
  for (let r = 0; r < crop.height; r++) {
    const row = crop.y + crop.height - 1 - r
    const start = (row * width + crop.x) * size
    out.set(source.subarray(start, start + crop.width * size), r * crop.width * size)
  }
  return out
}

/** The digits, the minus and the plus, 3 × 5, a row of three bits a line from the top. */
const GLYPHS: Record<string, string> = {
  '0': '111101101101111',
  '1': '010110010010111',
  '2': '111001111100111',
  '3': '111001111001111',
  '4': '101101111001001',
  '5': '111100111001111',
  '6': '111100111101111',
  '7': '111001001001001',
  '8': '111101111101111',
  '9': '111101111001111',
  '-': '000000111000000',
  '+': '000010111010000',
}
const WHITE = [255, 255, 255],
  YELLOW = [255, 212, 0],
  CYAN = [0, 224, 255],
  BACKGROUND = 32

/** The sheet of `tiles`, crops of `crop`'s size, each `layers` high (1: live; 3: live, reference,
 *  difference), `was` the crop of all the mover swept (`Tile`). */
export function composeSheet(
  crop: Pick<Rect, 'width' | 'height'>,
  tiles: readonly Tile[],
  layers: 1 | 3,
  was: Uint8Array,
): Sheet {
  const layout = sheetLayout(crop, tiles.length, layers)
  const { zoom, width, height, tile: size } = layout
  const rgba = new Uint8Array(width * height * 4).fill(BACKGROUND)
  for (let i = 3; i < rgba.length; i += 4) rgba[i] = 255
  const put = (x: number, y: number, rgb: readonly number[]) => rgba.set(rgb, (y * width + x) * 4)
  const inside = (mask: Uint8Array, tx: number, ty: number) =>
    tx >= 0 &&
    ty >= 0 &&
    tx < size.width &&
    ty < size.height &&
    mask[Math.floor(ty / zoom) * crop.width + Math.floor(tx / zoom)] === 1
  // A pixel of the mask with a neighbour off it, at the sheet's pixels: a line one pixel wide.
  const edge = (mask: Uint8Array, tx: number, ty: number) =>
    inside(mask, tx, ty) &&
    !(
      inside(mask, tx - 1, ty) &&
      inside(mask, tx + 1, ty) &&
      inside(mask, tx, ty - 1) &&
      inside(mask, tx, ty + 1)
    )
  // The line of a mask over a tile, a byte a pixel, worked out once a mask: the swept one once a
  // sheet, the mover's once a tile, for all its layers.
  const lineOf = (mask: Uint8Array) => {
    const line = new Uint8Array(size.width * size.height)
    for (let ty = 0; ty < size.height; ty++)
      for (let tx = 0; tx < size.width; tx++)
        line[ty * size.width + tx] = edge(mask, tx, ty) ? 1 : 0
    return line
  }
  // `text` in `ink`, its top-left corner at `x`, `y`: each bit on of a glyph a square of `GLYPH`.
  const write = (text: string, x: number, y: number, ink: readonly number[]) => {
    for (const [c, char] of [...text].entries()) {
      const bits = GLYPHS[char]!
      for (let b = 0; b < bits.length; b++) {
        if (bits[b] !== '1') continue
        const gx = x + (c * 4 + (b % 3)) * GLYPH,
          gy = y + Math.floor(b / 3) * GLYPH
        for (let d = 0; d < GLYPH * GLYPH; d++)
          put(gx + (d % GLYPH), gy + Math.floor(d / GLYPH), ink)
      }
    }
  }
  const swept = lineOf(was)
  tiles.forEach((tile, i) => {
    const text = tile.place > 0 ? `+${tile.place}` : String(tile.place)
    write(text, ...layout.label(i), tile.marked ? YELLOW : WHITE)
    const { live, reference } = tile
    const mover = lineOf(tile.now)
    for (let layer = 0; layer < layers; layer++) {
      const [x0, y0] = layout.at(i, layer)
      const source = layer === 1 ? reference : live
      for (let ty = 0; ty < size.height; ty++)
        for (let tx = 0; tx < size.width; tx++) {
          const p = ty * size.width + tx
          const line = mover[p] ? YELLOW : swept[p] ? CYAN : null
          if (line) {
            put(x0 + tx, y0 + ty, line)
            continue
          }
          const s = (Math.floor(ty / zoom) * crop.width + Math.floor(tx / zoom)) * 4
          const o = ((y0 + ty) * width + x0 + tx) * 4
          for (let k = 0; k < 3; k++)
            rgba[o + k] =
              layer === 2
                ? Math.min(255, DIFFERENCE_GAIN * Math.abs(live[s + k]! - reference[s + k]!))
                : source[s + k]!
        }
    }
  })
  return { width, height, rgba }
}
