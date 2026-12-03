import { transformAffinePoint } from '../../../../math/src/vector/vector.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { linearToSrgb8 } from '../../../../math/src/color/color.ts'
import { saturate } from '../../../../math/src/scalar/reals.ts'
import type { GuidePiece } from './guideObject.ts'
import type { GuideGroup } from './guideSet.ts'

/** Floats of one drawn instance: two ends, the packed colour of each, the width in pixels. */
export const GUIDE_INSTANCE_FLOATS = 9
/** Floats of one corner of a face: its position and the packed colour. */
export const GUIDE_CORNER_FLOATS = 4

/** The end being placed, in double precision, before its anchor is taken off. */
const placed = new Float64Array(3)

/** One guide a page drew: its pieces, what the ceiling counts of it, its pose and visibility, and
 *  whether it is drawn in the foreground (`Guides.add`); `at`, the instance its segments start at in
 *  its group's last whole packing, where a rewrite in place writes them (`repackGuide`). */
export interface GuideEntry {
  pieces: GuidePiece[]
  vertices: number
  matrix: Float64Array
  visible: boolean
  foreground?: boolean
  at?: number
}

/**
 * One layer's guides as the pass uploads them, written in place by each packing (`packGuides`):
 * the segments' instances (`GUIDE_INSTANCE_FLOATS` each, `count` of them) and the faces' corners
 * (`GUIDE_CORNER_FLOATS` each, `corners` of them, the `opaque` first, the translucent after), the
 * arrays grown when a packing outgrows them, never otherwise; `anchor` the world point they are
 * taken relative to; `stamp` the change of the set it was packed at, its packer's to write: what an
 * upload compares. `packs` counts the whole packings, `dirty` the instances rewritten in place since
 * the last (`repackGuide`, `[from, to)`, empty while `from` is past `to`), `newest` those rewritten
 * at `stamp` alone, over the packing of the stamp it `follows`: an upload that holds that stamp
 * sends `newest` alone — a brush's dot moved after a stroke over a large mesh, its dot —, one that
 * holds an older stamp of the last whole packing sends `dirty`. `shaped`, the change of the set's
 * shapes it was packed whole at (`GuideGroup.shaped`).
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
  shaped: number
  packs: number
  dirty: [from: number, to: number]
  newest: [from: number, to: number]
  follows: number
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
    shaped: 0,
    packs: 0,
    dirty: [0, 0],
    newest: [0, 0],
    follows: -1,
  }
}

/** Bytes r, g, b, a in memory order: what `unorm8x4` and `UNSIGNED_BYTE` read; `opacity` the alpha. */
const packedColour = (color: number, opacity = 1) =>
  ((color >> 16) & 255) |
  (color & 0xff00) |
  ((color & 255) << 16) |
  (Math.round(saturate(opacity) * 255) << 24)

/** @internal The packed colour of the linear `r`, `g`, `b`, opaque, each encoded to its sRGB byte
 *  as `Color.getHex` encodes a colour. */
export const packedLinear = (r: number, g: number, b: number) =>
  (linearToSrgb8(r) | (linearToSrgb8(g) << 8) | (linearToSrgb8(b) << 16) | (255 << 24)) >>> 0

/** The packed colour of each vertex of `piece` where it carries one a vertex (`GuidePiece.colors`),
 *  made at its first packing and kept on it — a rewrite makes a new piece. */
function vertexWords(piece: GuidePiece) {
  const { colors } = piece
  if (!colors || piece.words) return piece.words
  const words = new Uint32Array(colors.length / 3)
  for (let v = 0; v < words.length; v++)
    words[v] = packedLinear(colors[v * 3]!, colors[v * 3 + 1]!, colors[v * 3 + 2]!)
  return (piece.words = words)
}

/** The instances of a piece of segments: one a segment, or one a dot. */
const instancesOf = (piece: GuidePiece) => piece.ends.length / (piece.dots ? 3 : 6)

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

/** The segments of a piece as instances, placed by `m`, `anchor` taken off, from instance `at` on —
 *  a dot a segment of two equal ends —: each end in its vertex's colour where the piece carries one
 *  a vertex, else in `colour`. */
function packSegments(m: Float64Array, piece: GuidePiece, into: GuidePacking, at: number) {
  const { ends, width, dots } = piece,
    { data, words, anchor } = into,
    colour = packedColour(piece.color, piece.opacity),
    own = vertexWords(piece),
    step = dots ? 3 : 6
  for (let s = 0; s < ends.length; s += step) {
    const o = at++ * GUIDE_INSTANCE_FLOATS
    for (let e = 0; e < 6; e += 3) {
      const k = dots ? s : s + e
      transformAffinePoint(placed, m, ends[k], ends[k + 1], ends[k + 2])
      for (let c = 0; c < 3; c++) data[o + e + c] = placed[c] - anchor[c]
    }
    words[o + 6] = own ? own[s / 3]! : colour
    words[o + 7] = own ? own[(dots ? s : s + 3) / 3]! : colour
    data[o + 8] = width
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
 * corners first, the translucent ones after; each guide's first instance kept on it (`at`).
 * Nothing allocated but an array outgrown, or a piece's colours a vertex at its first packing.
 */
function packGuides(entries: Iterable<GuideEntry>, into = createGuidePacking()) {
  let count = 0,
    corners = 0,
    opaque = 0,
    first: GuideEntry | undefined
  for (const entry of entries) {
    if (!entry.visible) continue
    first ??= entry
    for (const piece of entry.pieces)
      if (!piece.faces) count += instancesOf(piece)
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
    entry.at = segment
    for (const piece of entry.pieces) {
      if (!piece.faces) {
        segment = packSegments(entry.matrix, piece, into, segment)
        continue
      }
      const colour = packedColour(piece.color, piece.opacity)
      if (translucent(piece)) clear = packFaces(entry.matrix, piece.ends, colour, into, clear)
      else solid = packFaces(entry.matrix, piece.ends, colour, into, solid)
    }
  }
  into.count = count
  into.corners = corners
  into.opaque = opaque
  into.packs++
  emptied(into.dirty, count)
  emptied(into.newest, count)
  return into
}

/** `range` made empty: its start past its end, `count` the instances it may start at. */
function emptied(range: [number, number], count: number) {
  range[0] = count
  range[1] = 0
}

/** `range` grown to hold `[from, to)`. */
function widened(range: [number, number], from: number, to: number) {
  range[0] = Math.min(range[0], from)
  range[1] = Math.max(range[1], to)
}

/**
 * Rewrites the segments of `entry` — one piece of them, `lines` or `points` — in place in `into`,
 * at the instance its last whole packing put them at, with the count it was packed with: the range
 * marked `newest` and `dirty`, what an upload sends alone, never the layer whole.
 */
function repackGuide(into: GuidePacking, entry: GuideEntry) {
  const from = entry.at!,
    to = packSegments(entry.matrix, entry.pieces[0]!, into, from)
  widened(into.newest, from, to)
  widened(into.dirty, from, to)
}

/** A group's packing that holds nothing: what a camera with no guide of its own reads. */
const NONE = createGuidePacking()

/**
 * `group`'s packing (`GuidePacking`), made at its first read, packed again only when the group
 * changed since (`GuideGroup.stamp`): whole where its shapes changed (`GuideGroup.shaped`), else
 * only the guides rewritten in place since (`GuideGroup.patched`, `repackGuide`), marked as the
 * rewrites that follow the stamp it held (`GuidePacking.newest`, `follows`). `NONE` for no group.
 */
export function packGroup(group: GuideGroup | undefined) {
  if (!group) return NONE
  const packing = (group.packing ??= createGuidePacking())
  if (packing.stamp === group.stamp) return packing
  if (packing.shaped !== group.shaped) packGuides(group.entries, packing)
  else {
    // The rewrites of this stamp alone, over the packing of the one before.
    packing.follows = packing.stamp
    emptied(packing.newest, packing.count)
    for (const entry of group.patched) repackGuide(packing, entry)
  }
  group.patched.clear()
  packing.shaped = group.shaped
  packing.stamp = group.stamp
  return packing
}
