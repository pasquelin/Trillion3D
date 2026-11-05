import { transformAffinePoint } from '../../../math/src/vector/vector.ts'
import type { GuidePiece } from './guideObject.ts'

/** Floats of one drawn instance: two ends, the packed colour, the width in pixels. */
export const GUIDE_INSTANCE_FLOATS = 8
/** Floats of one corner of a face: its position and the packed colour. */
export const GUIDE_CORNER_FLOATS = 4

/** The end being placed, in double precision, before its anchor is taken off. */
const placed = new Float64Array(3)

/** One guide a page drew: its pieces, what the ceiling counts of it, its pose and visibility, and
 *  whether it is drawn in the foreground (`Guides.add`). */
export interface GuideEntry {
  pieces: GuidePiece[]
  vertices: number
  matrix: Float64Array
  visible: boolean
  foreground?: boolean
}

/** Bytes r, g, b, a in memory order: what `unorm8x4` and `UNSIGNED_BYTE` read. */
const packedColour = (color: number) =>
  ((color >> 16) & 255) | (color & 0xff00) | ((color & 255) << 16) | (255 << 24)

/** Where the pieces are written: the segments' instances and the faces' corners, with their
 *  words, and the next of each. */
type Into = {
  data: Float32Array
  words: Uint32Array
  faces: Float32Array
  faceWords: Uint32Array
  segment: number
  corner: number
}

/** The corners of a face piece, placed by `m`, `anchor` taken off. */
function packFaces(
  m: Float64Array,
  ends: Float64Array,
  colour: number,
  anchor: Float64Array,
  into: Into,
) {
  for (let s = 0; s < ends.length; s += 3) {
    transformAffinePoint(placed, m, ends[s], ends[s + 1], ends[s + 2])
    const o = into.corner++ * GUIDE_CORNER_FLOATS
    for (let c = 0; c < 3; c++) into.faces[o + c] = placed[c] - anchor[c]
    into.faceWords[o + 3] = colour
  }
}

/** The segments of a piece as instances, placed by `m`, `anchor` taken off. */
function packSegments(
  m: Float64Array,
  { ends, width }: GuidePiece,
  colour: number,
  anchor: Float64Array,
  into: Into,
) {
  for (let s = 0; s < ends.length; s += 6) {
    const o = into.segment++ * GUIDE_INSTANCE_FLOATS
    for (let e = 0; e < 6; e += 3) {
      transformAffinePoint(placed, m, ends[s + e], ends[s + e + 1], ends[s + e + 2])
      for (let c = 0; c < 3; c++) into.data[o + e + c] = placed[c] - anchor[c]
    }
    into.words[o + 6] = colour
    into.data[o + 7] = width
  }
}

/**
 * The visible guides of one layer as instances (`GUIDE_INSTANCE_FLOATS` each) and face corners
 * (`GUIDE_CORNER_FLOATS` each): world positions taken relative to `anchor` — the first visible
 * guide's origin — in double precision, so the single-precision upload keeps the detail of a guide
 * far from the world's origin. `count` instances, `corners` corners.
 */
export function packGuides(entries: Iterable<GuideEntry>) {
  const shown = [...entries].filter((entry) => entry.visible)
  let count = 0,
    corners = 0
  for (const entry of shown)
    for (const piece of entry.pieces)
      if (piece.faces) corners += piece.ends.length / 3
      else count += piece.ends.length / 6
  const data = new Float32Array(count * GUIDE_INSTANCE_FLOATS),
    faces = new Float32Array(corners * GUIDE_CORNER_FLOATS)
  const into: Into = {
    data,
    words: new Uint32Array(data.buffer),
    faces,
    faceWords: new Uint32Array(faces.buffer),
    segment: 0,
    corner: 0,
  }
  const anchor = new Float64Array(3)
  if (shown.length) anchor.set(shown[0].matrix.subarray(12, 15))
  for (const { matrix, pieces } of shown)
    for (const piece of pieces) {
      const colour = packedColour(piece.color)
      if (piece.faces) packFaces(matrix, piece.ends, colour, anchor, into)
      else packSegments(matrix, piece, colour, anchor, into)
    }
  return { data, count, faces, corners, anchor }
}
