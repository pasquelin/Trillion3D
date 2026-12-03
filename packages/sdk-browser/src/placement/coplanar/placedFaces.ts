import {
  FACE_FLOATS,
  FACE_ORIGIN,
  FACE_SIDE0,
  FACE_SIDE1,
  MASK_SIDE,
  MASK_WORDS,
  type FlatFaces,
} from './flatFaces.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { mixWord } from '../../../../math/src/scalar/integers.ts'
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { grownWords } from './coplanarHeap.ts'

/**
 * THE PLACED FACES: each flat face of a placed primitive (`flatFaces.ts`) taken to the world by its placement's matrix, as the
 * shown side of it faces — a one-sided face once, by the normal its material shows; a two-sided one twice, once each way —, in
 * a pool of entries that grows by the one growth rule and is reused: a placement or a move allocates nothing once the pool
 * holds its faces. An entry holds its parallelogram (`origin`, `side0`, `side1`), its shown unit normal and offset, the inverse
 * of its sides' Gram matrix (a point of its plane to its own coordinates), its box, grid level and offset tolerances, and its
 * mask: what a walk reads is in its words, no number is made on the way.
 *
 * Two entries lie in ONE plane when their normals differ by at most `SAME_NORMAL` on each axis and their offsets by at most
 * the larger of their own tolerances (`sameOffset`) — float rounding of one plane, never two surfaces: a sheet one millimetre
 * above another is another plane. They
 * OVERLAP when a cell centre of one's mask that is set lies inside the other where its mask is set too: two faces that share
 * only an edge never do.
 *
 * The plane map's buckets are cut in space too: a plane holding ten thousand faces — the bottoms of the crates on one floor —
 * is never walked whole. An entry's box takes a level, the smallest grid whose cell is as wide as the box on every axis, and
 * lies in the loose cell of that grid its centre falls in (`home`); a face meeting it is looked for, level by level, in the
 * cells its box reaches (`reach`): a few cells at its own level and the coarser ones. `planeKeys` gives the plane part of the
 * numbers of the buckets an entry lies in or near, `bucketOf` a bucket's number.
 *
 * The entries of one plane at one grid level are listed whole too, a tier (`tierOf`, its number):
 * a face walks a tier's list where it holds fewer entries than the cells the face reaches at that
 * level, and a tier its plane holds none in costs one probe — the fine grids a curved surface's
 * facets fill are never probed cell by cell for a face whose plane holds nothing there.
 */

/** Numbers an entry takes: origin (3), side0 (3), side1 (3), normal (3), offset, inverse Gram (3), its box's low and high
 *  corners (3 each), its grid level, its offset's tolerance (`sameOffset` of it) and its plane cell's reach (`sameOffset` of
 *  it a cell further). */
const ENTRY_FLOATS = 25
const E_ORIGIN = 0,
  E_SIDE0 = 3,
  E_SIDE1 = 6,
  E_NORMAL = 9,
  E_OFFSET = 12,
  E_GRAM = 13,
  E_LOW = 16,
  E_HIGH = 19,
  E_LEVEL = 22,
  E_SAME = 23,
  E_NEAR = 24

/** The grids of the plane map: level `l`'s cells are 2^(l + `LEVEL_FINEST`) metres wide, from a micrometre to past any
 *  world. */
export const GRID_LEVELS = 64
const LEVEL_FINEST = -20
/** One plane: normals within this on each axis, offsets within the larger tolerance of the two (`sameOffset`). */
const SAME_NORMAL = 2 ** -18
/** Offsets of one plane: within this share of their distance from the world's origin, at least a micrometre, at most
 *  `SAME_OFFSET_MOST`, a millimetre. */
const SAME_OFFSET_SHARE = 2 ** -20,
  SAME_OFFSET_MOST = 2 ** -10
/** How far apart two boxes of one plane may lie and still meet: the most two entries of one plane differ by. */
const BOX_REACH = SAME_OFFSET_MOST
/** The plane map's cells: normals by this on each axis, offsets by this many metres. Each is wider than twice the most two
 *  entries of one plane may differ by, so one plane's entries lie in one cell or two neighbours. */
const NORMAL_CELL = 2 ** -10,
  OFFSET_CELL = 2 ** -8

/** The pool of placed faces. */
export function createPlacedFaces() {
  let floats = new Float64Array(0),
    masks = new Uint32Array(0)
  // The entries given back, a typed stack: a list emptied would drop its storage, and take it again at the next release.
  let free = new Int32Array(8),
    freeCount = 0
  let used = 0
  const fit = (count: number) => {
    if (count * ENTRY_FLOATS <= floats.length) return
    const room = grownLength(floats.length / ENTRY_FLOATS, count)
    const f = new Float64Array(room * ENTRY_FLOATS),
      m = new Uint32Array(room * MASK_WORDS)
    f.set(floats)
    m.set(masks)
    floats = f
    masks = m
  }
  /** An entry taken: one freed, else the next. */
  const take = () => {
    const e = freeCount ? free[--freeCount] : used++
    fit(e + 1)
    return e
  }
  return {
    /** Face `k` of `faces` placed by the column-major matrix `m`, shown by its front (`sign` 1) or its back (-1): its entry. */
    place(faces: FlatFaces, k: number, m: ArrayLike<number>, sign: number) {
      const e = take()
      writeEntry(floats, e * ENTRY_FLOATS, faces.planes, k * FACE_FLOATS, m, sign)
      // Word by word: a view of the table would be an object a placement.
      for (let w = 0; w < MASK_WORDS; w++)
        masks[e * MASK_WORDS + w] = faces.masks[k * MASK_WORDS + w]
      return e
    },
    /** Entry `e` given back. */
    release(e: number) {
      free = grownWords(free, freeCount + 1)
      free[freeCount++] = e
    },
    /** Whether entries `a` and `b` lie in one plane, shown the same way. */
    coplanar: (a: number, b: number) => onePlane(floats, a, b),
    /** Whether entries `a` and `b`, of one plane, overlap: their boxes meet, and a covered cell of one lies inside the other's
     *  covered cells. */
    overlap: (a: number, b: number) =>
      boxesMeet(floats, a, b) && (covers(floats, masks, a, b) || covers(floats, masks, b, a)),
    /** The plane part of the bucket numbers entry `e` lies in (`out[0]`) or near, written into `out`; their count. */
    planeKeys: (e: number, out: Uint32Array) => planeKeys(floats, e * ENTRY_FLOATS, out),
    /** Entry `e`'s grid level. */
    level: (e: number) => floats[e * ENTRY_FLOATS + E_LEVEL],
    /** The cell of its own level entry `e`'s centre falls in, into `out[0..2]`; its level. */
    home: (e: number, out: Float64Array) => homeCell(floats, e, out),
    /** The cells of grid `level` whose entries' boxes may meet entry `e`'s, low corner into `out[0..2]` and high corner into
     *  `out[3..5]`; their count. */
    reach: (e: number, level: number, out: Float64Array) => reachedCells(floats, e, level, out),
    get bytes() {
      return floats.byteLength + masks.byteLength
    },
  }
}

export type PlacedFaces = ReturnType<typeof createPlacedFaces>

/** Whether entries `a` and `b` of `f` lie in one plane, shown the same way. */
function onePlane(f: Float64Array, a: number, b: number) {
  const x = a * ENTRY_FLOATS,
    y = b * ENTRY_FLOATS
  for (let i = 0; i < 3; i++)
    if (Math.abs(f[x + E_NORMAL + i] - f[y + E_NORMAL + i]) > SAME_NORMAL) return false
  // `sameOffset` of the farther, which grows with the distance: the larger of the two tolerances.
  return Math.abs(f[x + E_OFFSET] - f[y + E_OFFSET]) <= Math.max(f[x + E_SAME], f[y + E_SAME])
}

/** The cell of its own level entry `e` of `f`'s centre falls in, into `out[0..2]`; its level. */
function homeCell(f: Float64Array, e: number, out: Float64Array) {
  const at = e * ENTRY_FLOATS,
    level = f[at + E_LEVEL],
    size = 2 ** (level + LEVEL_FINEST)
  for (let i = 0; i < 3; i++)
    out[i] = Math.floor((f[at + E_LOW + i] + f[at + E_HIGH + i]) / 2 / size)
  return level
}

/** The cells of grid `level` whose entries' boxes may meet entry `e` of `f`'s, low corner into `out[0..2]` and high corner
 *  into `out[3..5]`; their count. */
function reachedCells(f: Float64Array, e: number, level: number, out: Float64Array) {
  const at = e * ENTRY_FLOATS,
    size = 2 ** (level + LEVEL_FINEST),
    // A box of that level lies within half a cell of its centre, which lies in its cell.
    far = size / 2 + BOX_REACH
  let cells = 1
  for (let i = 0; i < 3; i++) {
    out[i] = Math.floor((f[at + E_LOW + i] - far) / size)
    out[3 + i] = Math.floor((f[at + E_HIGH + i] + far) / size)
    cells *= out[3 + i] - out[i] + 1
  }
  return cells
}

/** Writes into `out` from `to` the point (`w` 1) or vector (`w` 0) at `i` of `planes` placed by `m`. */
function placePoint(
  out: Float64Array,
  to: number,
  planes: Float64Array,
  i: number,
  m: ArrayLike<number>,
  w: number,
) {
  const x = planes[i],
    y = planes[i + 1],
    z = planes[i + 2]
  for (let r = 0; r < 3; r++) out[to + r] = m[r] * x + m[4 + r] * y + m[8 + r] * z + w * m[12 + r]
}

/** The sign of the determinant of the column-major matrix `m`'s linear part: -1 for a mirror. */
const handedness = (m: ArrayLike<number>) =>
  m[0] * (m[5] * m[10] - m[6] * m[9]) -
    m[4] * (m[1] * m[10] - m[2] * m[9]) +
    m[8] * (m[1] * m[6] - m[2] * m[5]) <
  0
    ? -1
    : 1

/** The entry at `at` of `out`: the face at `k` of `planes` placed by `m`, its normal `sign` times its placed front normal. */
function writeEntry(
  out: Float64Array,
  at: number,
  planes: Float64Array,
  k: number,
  m: ArrayLike<number>,
  sign: number,
) {
  placePoint(out, at + E_ORIGIN, planes, k + FACE_ORIGIN, m, 1)
  placePoint(out, at + E_SIDE0, planes, k + FACE_SIDE0, m, 0)
  placePoint(out, at + E_SIDE1, planes, k + FACE_SIDE1, m, 0)
  const ux = out[at + E_SIDE0],
    uy = out[at + E_SIDE0 + 1],
    uz = out[at + E_SIDE0 + 2],
    vx = out[at + E_SIDE1],
    vy = out[at + E_SIDE1 + 1],
    vz = out[at + E_SIDE1 + 2]
  // side0 × side1 is the placed front normal times the matrix's determinant: a mirror keeps its front where it was.
  const nx = uy * vz - uz * vy,
    ny = uz * vx - ux * vz,
    nz = ux * vy - uy * vx
  const s = (sign * handedness(m)) / (length3(nx, ny, nz) || 1)
  out[at + E_NORMAL] = nx * s
  out[at + E_NORMAL + 1] = ny * s
  out[at + E_NORMAL + 2] = nz * s
  out[at + E_OFFSET] =
    out[at + E_NORMAL] * out[at + E_ORIGIN] +
    out[at + E_NORMAL + 1] * out[at + E_ORIGIN + 1] +
    out[at + E_NORMAL + 2] * out[at + E_ORIGIN + 2]
  // The inverse of the Gram matrix [uu uv; uv vv]: a point's dot products with the sides to its coordinates along them.
  const uu = ux * ux + uy * uy + uz * uz,
    uv = ux * vx + uy * vy + uz * vz,
    vv = vx * vx + vy * vy + vz * vz
  const g = 1 / (uu * vv - uv * uv || 1)
  out[at + E_GRAM] = vv * g
  out[at + E_GRAM + 1] = -uv * g
  out[at + E_GRAM + 2] = uu * g
  // Its box, and the finest grid whose cell is as wide as the box on every axis.
  let wide = 0
  for (let i = 0; i < 3; i++) {
    const o = out[at + E_ORIGIN + i],
      u = out[at + E_SIDE0 + i],
      v = out[at + E_SIDE1 + i]
    out[at + E_LOW + i] = o + Math.min(0, u) + Math.min(0, v)
    out[at + E_HIGH + i] = o + Math.max(0, u) + Math.max(0, v)
    wide = Math.max(wide, out[at + E_HIGH + i] - out[at + E_LOW + i])
  }
  out[at + E_LEVEL] = clamp(Math.ceil(Math.log2(wide)) - LEVEL_FINEST, 0, GRID_LEVELS - 1)
  sameOffset(out, at)
}

/** The offset tolerances of the entry at `at` of `f`, written into it: its own (`E_SAME`), and a plane cell further, the reach
 *  of its plane cell (`E_NEAR`). Read from the entry and written into it: no number is passed or handed back, so none is made. */
function sameOffset(f: Float64Array, at: number) {
  const d = Math.abs(f[at + E_OFFSET])
  for (let k = 0; k < 2; k++)
    f[at + E_SAME + k] = Math.min(
      SAME_OFFSET_MOST,
      SAME_OFFSET_SHARE * Math.max(1, d + k * OFFSET_CELL),
    )
}

/** Whether the boxes of entries `a` and `b` meet, within what one plane's entries differ by. */
function boxesMeet(f: Float64Array, a: number, b: number) {
  const x = a * ENTRY_FLOATS,
    y = b * ENTRY_FLOATS
  for (let i = 0; i < 3; i++)
    if (
      f[x + E_LOW + i] - BOX_REACH > f[y + E_HIGH + i] ||
      f[y + E_LOW + i] - BOX_REACH > f[x + E_HIGH + i]
    )
      return false
  return true
}

/** Scratch coordinates: no read allocates. */
const st = new Float64Array(2)

/** The coordinates along entry `e`'s sides (0 to 1 over its rectangle) of the world point `x, y, z`, into `st`. */
function coordinates(f: Float64Array, e: number, x: number, y: number, z: number) {
  const at = e * ENTRY_FLOATS
  const px = x - f[at + E_ORIGIN],
    py = y - f[at + E_ORIGIN + 1],
    pz = z - f[at + E_ORIGIN + 2]
  const a = px * f[at + E_SIDE0] + py * f[at + E_SIDE0 + 1] + pz * f[at + E_SIDE0 + 2]
  const b = px * f[at + E_SIDE1] + py * f[at + E_SIDE1 + 1] + pz * f[at + E_SIDE1 + 2]
  st[0] = f[at + E_GRAM] * a + f[at + E_GRAM + 1] * b
  st[1] = f[at + E_GRAM + 1] * a + f[at + E_GRAM + 2] * b
}

/** Whether mask cell `cell` of entry `e` is set. */
const isSet = (masks: Uint32Array, e: number, cell: number) =>
  (masks[e * MASK_WORDS + (cell >>> 5)] & (1 << (cell & 31))) !== 0

/** The span of entry `b`'s corners along entry `a`'s sides, as the first and last cells of `a`'s mask whose centres lie within
 *  it, into `span` (`i0, i1, j0, j1`): the only cells of `a` that may lie inside `b`. */
const span = new Int32Array(4)
function spanOf(f: Float64Array, a: number, b: number) {
  const bt = b * ENTRY_FLOATS
  let s0 = Infinity,
    s1 = -Infinity,
    t0 = Infinity,
    t1 = -Infinity
  for (let c = 0; c < 4; c++) {
    const u = c & 1,
      v = c >> 1
    coordinates(
      f,
      a,
      f[bt + E_ORIGIN] + u * f[bt + E_SIDE0] + v * f[bt + E_SIDE1],
      f[bt + E_ORIGIN + 1] + u * f[bt + E_SIDE0 + 1] + v * f[bt + E_SIDE1 + 1],
      f[bt + E_ORIGIN + 2] + u * f[bt + E_SIDE0 + 2] + v * f[bt + E_SIDE1 + 2],
    )
    s0 = Math.min(s0, st[0])
    s1 = Math.max(s1, st[0])
    t0 = Math.min(t0, st[1])
    t1 = Math.max(t1, st[1])
  }
  // A cell's centre (i + 0.5) / MASK_SIDE lies within [s0, s1] for i from s0·MASK_SIDE − 0.5 to s1·MASK_SIDE − 0.5.
  span[0] = Math.max(0, Math.ceil(s0 * MASK_SIDE - 0.5))
  span[1] = Math.min(MASK_SIDE - 1, Math.floor(s1 * MASK_SIDE - 0.5))
  span[2] = Math.max(0, Math.ceil(t0 * MASK_SIDE - 0.5))
  span[3] = Math.min(MASK_SIDE - 1, Math.floor(t1 * MASK_SIDE - 0.5))
}

/** Whether a set cell of entry `a` has its centre inside entry `b`, on a set cell of `b`: only the cells of `a` within `b`'s
 *  span are looked at — none for two faces that share an edge. */
function covers(f: Float64Array, masks: Uint32Array, a: number, b: number) {
  const at = a * ENTRY_FLOATS
  spanOf(f, a, b)
  const i0 = span[0],
    i1 = span[1],
    j1 = span[3]
  for (let j = span[2]; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      if (!isSet(masks, a, j * MASK_SIDE + i)) continue
      const s = (i + 0.5) / MASK_SIDE,
        t = (j + 0.5) / MASK_SIDE
      coordinates(
        f,
        b,
        f[at + E_ORIGIN] + s * f[at + E_SIDE0] + t * f[at + E_SIDE1],
        f[at + E_ORIGIN + 1] + s * f[at + E_SIDE0 + 1] + t * f[at + E_SIDE1 + 1],
        f[at + E_ORIGIN + 2] + s * f[at + E_SIDE0 + 2] + t * f[at + E_SIDE1 + 2],
      )
      if (!(st[0] > 0 && st[0] < 1 && st[1] > 0 && st[1] < 1)) continue
      const ci = Math.min(MASK_SIDE - 1, Math.floor(st[0] * MASK_SIDE)),
        cj = Math.min(MASK_SIDE - 1, Math.floor(st[1] * MASK_SIDE))
      if (isSet(masks, b, cj * MASK_SIDE + ci)) return true
    }
  return false
}

/** The four cells of the entry at `at` (three normal axes, the offset), and for each whether it lies near its next or its
 *  previous cell (-1, 0 or 1): the buckets it is looked for in. */
const cells = new Int32Array(4),
  near = new Int8Array(4)
/** Each axis's cell width and reach (the offset's is the entry's own, `E_NEAR`), read from words: a number that is sometimes a
 *  constant and sometimes read would be boxed. */
const cellOf = Float64Array.of(NORMAL_CELL, NORMAL_CELL, NORMAL_CELL, OFFSET_CELL),
  reachOf = Float64Array.of(SAME_NORMAL, SAME_NORMAL, SAME_NORMAL, 0)

/** The plane parts of the bucket numbers of the entry at `at` of `f`: its own first, then those of the neighbour cells it lies
 *  near, into `out`; their count (one to sixteen). */
function planeKeys(f: Float64Array, at: number, out: Uint32Array) {
  reachOf[3] = f[at + E_NEAR]
  for (let a = 0; a < 4; a++) {
    const value = f[at + (a < 3 ? E_NORMAL + a : E_OFFSET)],
      cell = cellOf[a],
      reach = reachOf[a]
    // Half a cell over: a value a plane often holds exactly — an axis, a whole metre — lies in a cell's middle. The cells are
    // whole words: the hash takes small integers.
    const q = value / cell + 0.5
    cells[a] = Math.floor(q)
    const frac = q - Math.floor(q)
    // A value on an edge lies in the cell above it: one a reach under that edge is near it too.
    near[a] = frac < reach / cell ? -1 : frac >= 1 - reach / cell ? 1 : 0
  }
  let count = 0
  for (let pick = 0; pick < 16; pick++) {
    let skip = false
    for (let a = 0; a < 4; a++) if (pick & (1 << a) && !near[a]) skip = true
    if (skip) continue
    out[count++] = keyOf(
      cells[0] + (pick & 1 ? near[0] : 0),
      cells[1] + (pick & 2 ? near[1] : 0),
      cells[2] + (pick & 4 ? near[2] : 0),
      cells[3] + (pick & 8 ? near[3] : 0),
    )
  }
  return count
}

/** The hashes' words: thirty bits, a small integer the engine never boxes as it passes one from call to call. */
const HASH_BITS = 0x3fffffff

/** A plane's number for its four cells: a hash; two planes sharing one are told apart by `coplanar`. */
const keyOf = (a: number, b: number, c: number, d: number) =>
  mixWord(mixWord(mixWord(mixWord(a) ^ b) ^ c) ^ d) & HASH_BITS

/** The number of the bucket of plane `plane` (`planeKeys`), grid `level` and cell `x, y, z`: a hash, a non-negative word;
 *  two buckets sharing one are told apart by what is met in them (`coplanar`, `overlap`). */
export const bucketOf = (plane: number, level: number, x: number, y: number, z: number) =>
  mixWord(mixWord(mixWord(mixWord(plane ^ level) ^ x) ^ y) ^ z) & HASH_BITS

/** The number of the tier of plane `plane` (`planeKeys`) and grid `level`: a hash, a non-negative
 *  word; two tiers sharing one are told apart by what is met in them (`coplanar`, `overlap`). */
export const tierOf = (plane: number, level: number) => mixWord(mixWord(plane) ^ level) & HASH_BITS
