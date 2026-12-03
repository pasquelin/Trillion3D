import { Color, type ColorInput } from '../../../../sdk-core/src/world/math/color.ts'
import type { GuidePiece } from './guideObject.ts'
import type { GuideHandle } from './guideSet.ts'

/**
 * The guide of `Guides.lines` or `Guides.points`, rewritten in place: a brush's dots or a mesh's
 * edges following each stroke. A rewrite that keeps the count of vertices writes its instances
 * again where they lie and uploads them alone, never its layer whole; one of another count packs
 * its layer again. Each asks for a frame.
 */
export interface GuideShapeHandle extends GuideHandle {
  setVisible(on: boolean): GuideShapeHandle
  setTransform(matrix: ArrayLike<number> | { elements: ArrayLike<number> }): GuideShapeHandle
  /** Its positions again, three numbers a vertex as `lines` or `points` read them; its colours
   *  per vertex, if any, dropped where the count moved. Refused above the ceiling (`GUIDE_CEILING`),
   *  nothing changed. */
  setPositions(positions: ArrayLike<number>): GuideShapeHandle
  /** Its colours again, one linear `r, g, b` a vertex (`GuideLines.colors`); `null` draws it in its
   *  one colour again. A count that is not one a vertex is refused with a `TypeError`, nothing
   *  changed. */
  setColors(colors: ArrayLike<number> | null): GuideShapeHandle
  /** Its one colour, its colours per vertex dropped. */
  setColor(color: ColorInput): GuideShapeHandle
}

/** What `lines` and `points` draw: segments, or `dots`, of `width` CSS pixels. */
export type GuideShape = { dots: boolean; width: number }

/** The hexadecimal sRGB colour of `color`, white where none. */
export const hexOf = (color: ColorInput | undefined) => new Color(color ?? 0xffffff).getHex()

/** `colors` as a piece of `ends` holds them, three linear numbers a vertex as its ends hold three
 *  numbers each; refused with a `TypeError` naming the counts. */
function linearColours(colors: ArrayLike<number>, ends: Float64Array) {
  if (colors.length !== ends.length)
    throw new TypeError(
      `guide colors: ${colors.length} numbers for ${ends.length / 3} vertices, three a vertex expected`,
    )
  return Float32Array.from(colors)
}

/** The piece of `shape` at `positions` — whole segments, or every dot —, in `color`, or in
 *  `colors`, one a vertex. */
export function shapePiece(
  { dots, width }: GuideShape,
  positions: ArrayLike<number>,
  color: number,
  colors?: ArrayLike<number> | null,
): GuidePiece {
  const ends = Float64Array.from(positions).subarray(
    0,
    positions.length - (positions.length % (dots ? 3 : 6)),
  )
  // Two vertices an instance, a dot's as a segment's: what the ceiling counts (`GUIDE_VERTEX_CEILING`).
  const piece: GuidePiece = {
    ends,
    color,
    width,
    vertices: (2 * ends.length) / (dots ? 3 : 6),
    dots,
  }
  if (colors) piece.colors = linearColours(colors, ends)
  return piece
}

/**
 * `handle` made the handle of a guide `lines` or `points` drew (`GuideShapeHandle`): each rewrite
 * a new piece of `shape`, from the one it draws (`piece`), handed to `rewrite`, which keeps it in
 * place where its count stays.
 */
export function shapeHandle(
  handle: GuideHandle,
  piece: () => GuidePiece,
  shape: GuideShape,
  rewrite: (next: GuidePiece) => void,
): GuideShapeHandle {
  const shaped = handle as GuideShapeHandle
  /** `piece` drawn in place of the one it replaces, the colours `colors` a vertex. */
  const write = (next: GuidePiece, colors?: Float32Array) => {
    rewrite({ ...next, colors, words: undefined })
    return shaped
  }
  return Object.assign(shaped, {
    setPositions(positions: ArrayLike<number>) {
      const { color, colors } = piece()
      const next = shapePiece(shape, positions, color)
      // Colours a vertex stay with a count that stays.
      return write(next, colors?.length === next.ends.length ? colors : undefined)
    },
    setColors: (colors: ArrayLike<number> | null) =>
      write(piece(), colors ? linearColours(colors, piece().ends) : undefined),
    setColor: (color: ColorInput) => write({ ...piece(), color: hexOf(color) }),
  })
}
