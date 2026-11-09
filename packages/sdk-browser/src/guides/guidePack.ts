import { transformAffinePoint } from '../../../math/src/vector/vector.ts'
import { grownLength } from '../../../math/src/sequence/resized.ts'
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

/**
 * One layer's guides as the pass uploads them, written in place by each packing (`packGuides`):
 * the segments' instances (`GUIDE_INSTANCE_FLOATS` each, `count` of them) and the faces' corners
 * (`GUIDE_CORNER_FLOATS` each, `corners` of them, the `opaque` first, the translucent after), the
 * arrays grown when a packing outgrows them, never otherwise; `anchor` the world point they are
 * taken relative to; `stamp` the change of the set it was packed at, its packer's to write: what an
 * upload compares.
 */
export interface GuidePacking {
  data: Float32Array<ArrayBuffer>
  words: Uint32Array<ArrayBuffer>
  faces: Float32Array<ArrayBuffer>
  faceWords: Uint32Array<ArrayBuffer>
  count: number
  corners: number
  opaque: number
  anchor: Float64Array
  stamp: number
}

/** A packing that holds nothing yet. */
export function createGuidePacking(): GuidePacking {
  const data = new Float32Array(0),
    faces = new Float32Array(0)
  return {
    data,
    words: new Uint32Array(data.buffer),
    faces,
    faceWords: new Uint32Array(faces.buffer),
    count: 0,
    corners: 0,
    opaque: 0,
    anchor: new Float64Array(3),
    stamp: 0,
  }
}

/** Bytes r, g, b, a in memory order: what `unorm8x4` and `UNSIGNED_BYTE` read; `opacity` the alpha. */
const packedColour = (color: number, opacity = 1) =>
  ((color >> 16) & 255) |
  (color & 0xff00) |
  ((color & 255) << 16) |
  (Math.round(Math.min(1, Math.max(0, opacity)) * 255) << 24)

/** Whether a piece of faces is drawn translucent, blended after the opaque ones. */
const translucent = (piece: GuidePiece) => piece.faces === true && (piece.opacity ?? 1) < 1

/** The corners of a face piece, placed by `m`, `anchor` taken off, from corner `at` on. */
function packFaces(
  m: Float64Array,
  ends: Float64Array,
  colour: number,
  into: GuidePacking,
  at: number,
) {
  const { faces, faceWords, anchor } = into
  for (let s = 0; s < ends.length; s += 3) {
    transformAffinePoint(placed, m, ends[s], ends[s + 1], ends[s + 2])
    const o = at++ * GUIDE_CORNER_FLOATS
    for (let c = 0; c < 3; c++) faces[o + c] = placed[c] - anchor[c]
    faceWords[o + 3] = colour
  }
  return at
}

/** The segments of a piece as instances, placed by `m`, `anchor` taken off, from instance `at` on. */
function packSegments(
  m: Float64Array,
  piece: GuidePiece,
  colour: number,
  into: GuidePacking,
  at: number,
) {
  const { ends, width } = piece,
    { data, words, anchor } = into
  for (let s = 0; s < ends.length; s += 6) {
    const o = at++ * GUIDE_INSTANCE_FLOATS
    for (let e = 0; e < 6; e += 3) {
      transformAffinePoint(placed, m, ends[s + e], ends[s + e + 1], ends[s + e + 2])
      for (let c = 0; c < 3; c++) data[o + e + c] = placed[c] - anchor[c]
    }
    words[o + 6] = colour
    data[o + 7] = width
  }
  return at
}

/** `into`'s arrays grown to hold `count` instances and `corners` corners, by the engine's one
 *  growth rule (`grownLength`), never shrunk; what they held is written again, never copied. */
function grow(into: GuidePacking, count: number, corners: number) {
  const floats = count * GUIDE_INSTANCE_FLOATS,
    cornerFloats = corners * GUIDE_CORNER_FLOATS
  if (into.data.length < floats) {
    into.data = new Float32Array(grownLength(into.data.length, floats))
    into.words = new Uint32Array(into.data.buffer)
  }
  if (into.faces.length < cornerFloats) {
    into.faces = new Float32Array(grownLength(into.faces.length, cornerFloats))
    into.faceWords = new Uint32Array(into.faces.buffer)
  }
}

/**
 * The visible guides of one layer packed into `into` (`GuidePacking`): world positions taken
 * relative to `anchor` — the first visible guide's origin — in double precision, so the
 * single-precision upload keeps the detail of a guide far from the world's origin; the opaque faces'
 * corners first, the translucent ones after. Nothing allocated but an array outgrown.
 */
export function packGuides(entries: Iterable<GuideEntry>, into = createGuidePacking()) {
  let count = 0,
    corners = 0,
    opaque = 0,
    first: GuideEntry | undefined
  for (const entry of entries) {
    if (!entry.visible) continue
    first ??= entry
    for (const piece of entry.pieces)
      if (!piece.faces) count += piece.ends.length / 6
      else {
        corners += piece.ends.length / 3
        if (!translucent(piece)) opaque += piece.ends.length / 3
      }
  }
  grow(into, count, corners)
  if (first) into.anchor.set(first.matrix.subarray(12, 15))
  else into.anchor.fill(0)
  let segment = 0,
    solid = 0,
    clear = opaque
  for (const entry of entries) {
    if (!entry.visible) continue
    for (const piece of entry.pieces) {
      const colour = packedColour(piece.color, piece.opacity)
      if (!piece.faces) segment = packSegments(entry.matrix, piece, colour, into, segment)
      else if (translucent(piece)) clear = packFaces(entry.matrix, piece.ends, colour, into, clear)
      else solid = packFaces(entry.matrix, piece.ends, colour, into, solid)
    }
  }
  into.count = count
  into.corners = corners
  into.opaque = opaque
  return into
}
