import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { transformPointRow } from '../../../../math/src/vector/vector.ts'
import { FONT_CELLS, glyphRuns } from './debugFont.ts'

/** The floats of a line (`DEBUG_LINE_STRUCT`, `../../modules/hair/debugLines/engine.ts`): the first end and its colour (the bytes r, g, b, a of a word), the second end and the space the ends are in. */
export const DEBUG_LINE_FLOATS = 8
/** The lines the host writes in an image, at most. */
export const DEBUG_CPU_LINES = 16384
/** The space of a line's ends: the world, relative to the eye, or the pixels of the display. */
const SPACE = { world: 0, pixel: 1 } as const
/** A new line's code point. */
const NEW_LINE = 10

/** A colour of linear components in [0, 1] as the bytes r, g, b, a of a word, read signed: the
 *  same bits the lines' words take (`DebugLines.words`), held as a small integer the engine hands
 *  from call to call with no number made — read unsigned, an opaque colour is past the small
 *  integers and each call it crosses boxes it. A program's text writes it unsigned (`>>> 0`). */
export const debugColor = (r: number, g: number, b: number, a = 1) =>
  Math.round(r * 255) |
  (Math.round(g * 255) << 8) |
  (Math.round(b * 255) << 16) |
  (Math.round(a * 255) << 24)

/** The colours of the views: the console's palette the reference prints and draws with. */
export const DEBUG_COLORS = {
  white: debugColor(1, 1, 1),
  red: debugColor(1, 0, 0),
  green: debugColor(0, 1, 0),
  blue: debugColor(0, 0, 1),
  yellow: debugColor(1, 1, 0),
  orange: debugColor(243 / 255, 156 / 255, 18 / 255),
  purple: debugColor(169 / 255, 7 / 255, 228 / 255),
  silver: debugColor(189 / 255, 195 / 255, 199 / 255),
  emerald: debugColor(46 / 255, 204 / 255, 113 / 255),
  frustum: debugColor(0.5, 1, 0),
  lightRed: debugColor(0.75, 0.5, 0.5),
  cyan: debugColor(0, 1, 1),
} as const

/** The corners of a box as its low and high ends' choices, in the order the edges below name them. */
const EDGES = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
] as const

/** The corners of a box (`corners`, eight points of three numbers) from its low and high ends, in the frame whose axes are the rows of `axes` (nine numbers; the world's where none). */
function fillCorners(
  corners: Float64Array,
  low: ArrayLike<number>,
  high: ArrayLike<number>,
  axes: ArrayLike<number> | undefined,
) {
  for (let corner = 0; corner < 8; corner++) {
    const x = corner & 1 ? high[0]! : low[0]!,
      y = corner & 2 ? high[1]! : low[1]!,
      z = corner & 4 ? high[2]! : low[2]!,
      at = corner * 3
    if (!axes) {
      corners[at] = x
      corners[at + 1] = y
      corners[at + 2] = z
    } else
      for (let k = 0; k < 3; k++)
        corners[at + k] = axes[k]! * x + axes[3 + k]! * y + axes[6 + k]! * z
  }
}

/**
 * THE LINES A VIEW DRAWS ITSELF, kept for an image: segments between two points of the world (relative to the eye
 * `begin` was given) or of the display's pixels, each a colour, and the text written as segments (`debugFont.ts`).
 * `data` holds `count` lines of `DEBUG_LINE_FLOATS`; the lines past `DEBUG_CPU_LINES` are dropped. A line is written
 * component by component into `data`, nothing made: a view draws thousands at every image.
 */
export class DebugLines {
  readonly data = new Float32Array(DEBUG_CPU_LINES * DEBUG_LINE_FLOATS)
  count = 0
  private readonly words = new Uint32Array(this.data.buffer)
  private readonly eye = new Float64Array(3)
  private readonly corners = new Float64Array(24)
  private readonly inverse = new Float64Array(16)

  /** Empties the list for an image seen from `from` (the world's points are written relative to it). */
  begin(from: ArrayLike<number>) {
    this.count = 0
    const { eye } = this
    eye[0] = from[0]!
    eye[1] = from[1]!
    eye[2] = from[2]!
  }

  /** The line from (`ax`, `ay`, `az`) to (`bx`, `by`, `bz`) in `space`, of colour `color`. */
  private put(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    color: number,
    space: number,
  ) {
    if (this.count >= DEBUG_CPU_LINES) return
    const { data } = this,
      at = this.count++ * DEBUG_LINE_FLOATS
    data[at] = ax
    data[at + 1] = ay
    data[at + 2] = az
    this.words[at + 3] = color
    data[at + 4] = bx
    data[at + 5] = by
    data[at + 6] = bz
    data[at + 7] = space
  }

  /** A segment of the world between the points of `a` from `from` and of `b` from `to`, relative
   *  to the eye. */
  private span(
    a: ArrayLike<number>,
    from: number,
    b: ArrayLike<number>,
    to: number,
    color: number,
  ) {
    const { eye } = this
    this.put(
      a[from]! - eye[0]!,
      a[from + 1]! - eye[1]!,
      a[from + 2]! - eye[2]!,
      b[to]! - eye[0]!,
      b[to + 1]! - eye[1]!,
      b[to + 2]! - eye[2]!,
      color,
      SPACE.world,
    )
  }

  /** A segment between two points of the world. */
  world(a: ArrayLike<number>, b: ArrayLike<number>, color: number) {
    this.span(a, 0, b, 0, color)
  }

  /** A segment between two pixels of the display. */
  pixel(x0: number, y0: number, x1: number, y1: number, color: number) {
    this.put(x0, y0, 0, x1, y1, 0, color, SPACE.pixel)
  }

  /** The edges of the quad of the pixels (`x0`, `y0`) to (`x1`, `y1`). */
  rect(x0: number, y0: number, x1: number, y1: number, color: number) {
    this.pixel(x0, y0, x1, y0, color)
    this.pixel(x1, y0, x1, y1, color)
    this.pixel(x1, y1, x0, y1, color)
    this.pixel(x0, y1, x0, y0, color)
  }

  /** The quad of the pixels (`x0`, `y0`) to (`x1`, `y1`) filled: one line along its middle as wide as the quad (a colour of less than full alpha is laid over what is drawn). */
  filled(x0: number, y0: number, x1: number, y1: number, color: number) {
    const y = (y0 + y1) / 2
    this.put(x0, y, Math.abs(y1 - y0), x1, y, 0, color, SPACE.pixel)
  }

  /**
   * `text` from the pixel (`x`, `y`), cells of `cell` pixels, each run of lit cells of a glyph one
   * segment from the middle of the cell it starts in to the middle of the cell it ends in
   * (`glyphRuns`), so that a line of width `cell` covers the lit cells exactly; a character
   * `FONT_CELLS.advance` cells after the last, a new line (`\n`) `FONT_CELLS.line` cells down.
   * Read by code point, as a string's iteration reads it — a pair of surrogates one character, a
   * lone one a character of its own —, by index, each segment written here: a text made of the
   * same characters at every image makes nothing.
   */
  text(text: string, x: number, y: number, color: number, cell = 2) {
    let column = 0,
      line = 0
    for (let at = 0; at < text.length; at++) {
      const code = text.codePointAt(at)!
      // A pair of surrogates is one character: its second half is passed.
      if (code > 0xffff) at++
      if (code === NEW_LINE) {
        column = 0
        line++
        continue
      }
      const runs = glyphRuns(code)
      for (let run = 0; run < runs.length; run += 3) {
        const py = y + (line * FONT_CELLS.line + runs[run]! + 0.5) * cell
        const px = x + column * FONT_CELLS.advance * cell
        const x0 = px + (runs[run + 1]! + 0.5) * cell,
          x1 = px + (runs[run + 2]! + 0.5) * cell
        this.put(x0, py, 0, x1, py, 0, color, SPACE.pixel)
      }
      column++
    }
  }

  /** The twelve edges of the eight `corners` already placed. */
  private edges(color: number) {
    const { corners } = this
    for (let edge = 0; edge < EDGES.length; edge++)
      this.span(corners, EDGES[edge]![0] * 3, corners, EDGES[edge]![1] * 3, color)
  }

  /**
   * The twelve edges of the box of the corners `low` and `high`, written in the frame whose axes are the rows of
   * `axes` (nine numbers, the box's own coordinates then taken to the world); the world's axes where none.
   */
  box(low: ArrayLike<number>, high: ArrayLike<number>, color: number, axes?: ArrayLike<number>) {
    fillCorners(this.corners, low, high, axes)
    this.edges(color)
  }

  /** The edges of the volume of the clip box between the depths `near` and `far`, seen through `viewProjection` (clip from the world). */
  frustum(viewProjection: ArrayLike<number>, near: number, far: number, color: number) {
    invertMatrix4(this.inverse, viewProjection)
    this.frustumFrom(this.inverse, near, far, color)
  }

  /** The same edges, from the matrix `inverse` that takes clip space back to the world. */
  frustumFrom(inverse: ArrayLike<number>, near: number, far: number, color: number) {
    const { corners } = this
    for (let corner = 0; corner < 8; corner++) {
      const x = corner & 1 ? 1 : -1,
        y = corner & 2 ? 1 : -1,
        z = corner & 4 ? far : near
      const w = transformPointRow(inverse, 3, x, y, z)
      for (let k = 0; k < 3; k++)
        corners[corner * 3 + k] = transformPointRow(inverse, k, x, y, z) / w
    }
    this.edges(color)
  }
}

/** The lines of a view, none yet. */
export const createDebugLines = () => new DebugLines()
