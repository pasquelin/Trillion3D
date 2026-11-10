import { Color, type ColorInput } from '../../../sdk-core/src/world/math/color.ts'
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

/** What `lines` and `points` draw: segments, or dots — each a segment of two equal ends —, of
 *  `width` CSS pixels. */
export type GuideShape = { dots: boolean; width: number }

/** The hexadecimal sRGB colour of `color`, white where none. */
export const hexOf = (color: ColorInput | undefined) => new Color(color ?? 0xffffff).getHex()

/** `colors` as the piece of `vertices` vertices holds them, three linear numbers a vertex; refused
 *  with a `TypeError` naming the counts. */
function linearColours(colors: ArrayLike<number>, vertices: number) {
  if (colors.length !== vertices * 3)
    throw new TypeError(
      `guide colors: ${colors.length} numbers for ${vertices} vertices, three a vertex expected`,
    )
  return Float32Array.from(colors)
}

/** The piece of `shape` at `positions`, in `color`, or in `colors`, one a vertex: whole segments,
 *  or every dot twice. */
export function shapePiece(
  { dots, width }: GuideShape,
  positions: ArrayLike<number>,
  color: number,
  colors?: ArrayLike<number> | null,
): GuidePiece {
  const n = Math.floor(positions.length / 3)
  const ends = dots
    ? new Float64Array(n * 6)
    : Float64Array.from(positions).subarray(0, positions.length - (positions.length % 6))
  if (dots)
    for (let i = 0; i < n; i++)
      for (let c = 0; c < 3; c++) ends[i * 6 + c] = ends[i * 6 + 3 + c] = positions[i * 3 + c]!
  const vertices = dots ? n : ends.length / 3
  return {
    ends,
    color,
    width,
    vertices,
    colors: colors ? linearColours(colors, vertices) : undefined,
  }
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
  const write = (next: GuidePiece) => {
    rewrite(next)
    return shaped
  }
  return Object.assign(shaped, {
    setPositions(positions: ArrayLike<number>) {
      const { color, colors } = piece()
      const next = shapePiece(shape, positions, color)
      // Colours a vertex stay with a count that stays.
      if (colors?.length === next.vertices * 3) next.colors = colors
      return write(next)
    },
    setColors(colors: ArrayLike<number> | null) {
      const { vertices } = piece()
      const given = colors ? linearColours(colors, vertices) : undefined
      return write({ ...piece(), colors: given, endWords: undefined })
    },
    setColor(color: ColorInput) {
      return write({ ...piece(), color: hexOf(color), colors: undefined, endWords: undefined })
    },
  })
}
