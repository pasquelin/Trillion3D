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

/**
 * THE PLACED FACES: each flat face of a placed primitive (`flatFaces.ts`) taken to the world by its placement's matrix, as the
 * shown side of it faces — a one-sided face once, by the normal its material shows; a two-sided one twice, once each way —, in
 * a pool of entries that grows by the one growth rule and is reused: a placement or a move allocates nothing once the pool
 * holds its faces. An entry holds its parallelogram (`origin`, `side0`, `side1`), its shown unit normal and offset, the inverse
 * of its sides' Gram matrix (a point of its plane to its own coordinates) and its mask.
 *
 * Two entries lie in ONE plane when their normals differ by at most `SAME_NORMAL` on each axis and their offsets by at most
 * `sameOffset` — float rounding of one plane, never two surfaces: a sheet one millimetre above another is another plane. They
 * OVERLAP when a cell centre of one's mask that is set lies inside the other where its mask is set too: two faces that share
 * only an edge never do. `planeKeys` gives the numbers of the plane map's buckets an entry lies in or near.
 */

/** Numbers an entry takes: origin (3), side0 (3), side1 (3), normal (3), offset, inverse Gram (3). */
const ENTRY_FLOATS = 16
const E_ORIGIN = 0,
  E_SIDE0 = 3,
  E_SIDE1 = 6,
  E_NORMAL = 9,
  E_OFFSET = 12,
  E_GRAM = 13

/** One plane: normals within this on each axis, offsets within `sameOffset`. */
export const SAME_NORMAL = 2 ** -18
/** Offsets of one plane: a millionth of the distance from the world's origin, at least a micrometre, at most a millimetre. */
export const sameOffset = (d: number) => Math.min(2 ** -10, 2 ** -20 * Math.max(1, Math.abs(d)))
/** The plane map's cells: normals by this on each axis, offsets by this many metres. Each is wider than twice the most two
 *  entries of one plane may differ by, so one plane's entries lie in one cell or two neighbours. */
const NORMAL_CELL = 2 ** -10,
  OFFSET_CELL = 2 ** -8

/** The pool of placed faces. */
export function createPlacedFaces() {
  let floats = new Float64Array(0),
    masks = new Uint32Array(0)
  const free: number[] = []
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
    const e = free.length ? free.pop()! : used++
    fit(e + 1)
    return e
  }
  return {
    /** Face `k` of `faces` placed by the column-major matrix `m`, shown by its front (`sign` 1) or its back (-1): its entry. */
    place(faces: FlatFaces, k: number, m: ArrayLike<number>, sign: number) {
      const e = take()
      writeEntry(floats, e * ENTRY_FLOATS, faces.planes, k * FACE_FLOATS, m, sign)
      masks.set(faces.masks.subarray(k * MASK_WORDS, (k + 1) * MASK_WORDS), e * MASK_WORDS)
      return e
    },
    /** Entry `e` given back. */
    release(e: number) {
      free.push(e)
    },
    /** Whether entries `a` and `b` lie in one plane, shown the same way. */
    coplanar(a: number, b: number) {
      const x = a * ENTRY_FLOATS,
        y = b * ENTRY_FLOATS
      for (let i = 0; i < 3; i++)
        if (Math.abs(floats[x + E_NORMAL + i] - floats[y + E_NORMAL + i]) > SAME_NORMAL)
          return false
      const d = floats[x + E_OFFSET],
        e = floats[y + E_OFFSET]
      return Math.abs(d - e) <= sameOffset(Math.max(Math.abs(d), Math.abs(e)))
    },
    /** Whether entries `a` and `b`, of one plane, overlap: a covered cell of one inside the other's covered cells. */
    overlap: (a: number, b: number) => covers(floats, masks, a, b) || covers(floats, masks, b, a),
    /** The bucket numbers entry `e` lies in (`out[0]`) or near, written into `out`; their count. */
    planeKeys: (e: number, out: Float64Array) => planeKeys(floats, e * ENTRY_FLOATS, out),
    get bytes() {
      return floats.byteLength + masks.byteLength
    },
  }
}

export type PlacedFaces = ReturnType<typeof createPlacedFaces>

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

/** Whether a set cell of entry `a` has its centre inside entry `b`, on a set cell of `b`. */
function covers(f: Float64Array, masks: Uint32Array, a: number, b: number) {
  const at = a * ENTRY_FLOATS
  for (let j = 0; j < MASK_SIDE; j++)
    for (let i = 0; i < MASK_SIDE; i++) {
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
const cells = new Float64Array(4),
  near = new Int8Array(4)

/** The bucket numbers of the entry at `at` of `f`: its own first, then those of the neighbour cells it lies near, into `out`;
 *  their count (one to sixteen). */
function planeKeys(f: Float64Array, at: number, out: Float64Array) {
  const d = f[at + E_OFFSET]
  for (let a = 0; a < 4; a++) {
    const value = a < 3 ? f[at + E_NORMAL + a] : d,
      cell = a < 3 ? NORMAL_CELL : OFFSET_CELL,
      reach = a < 3 ? SAME_NORMAL : sameOffset(Math.abs(d) + OFFSET_CELL)
    // Half a cell over: a value a plane often holds exactly — an axis, a whole metre — lies in a cell's middle.
    const q = value / cell + 0.5
    cells[a] = Math.floor(q)
    const frac = q - cells[a]
    near[a] = frac < reach / cell ? -1 : frac > 1 - reach / cell ? 1 : 0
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

/** A bucket's number for four cells: a hash, exact as a double; two planes sharing one are told apart by `coplanar`. */
function keyOf(a: number, b: number, c: number, d: number) {
  const high =
    (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(c | 0, 83492791)) >>> 0
  const low = (Math.imul(d | 0, 2654435761 | 0) >>> 0) & (2 ** 21 - 1)
  return high * 2 ** 21 + low
}
