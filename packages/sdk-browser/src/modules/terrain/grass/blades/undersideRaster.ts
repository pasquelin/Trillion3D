import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { length2 } from '../../../../../../math/src/vector/vector.ts'
import { segmentDistance2 } from '../../../../../../math/src/geometry/planarDistance.ts'
import { multiplyMatrix4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { UNDERSIDE_EDGE, UNDERSIDE_NONE, UNDERSIDE_SIDE } from './undersideWgsl.ts'

/**
 * THE UNDERSIDES DRAWN FROM BELOW ON THE PROCESSOR, ORTHOGRAPHIC: the texels of one level of the
 * map (`undersideWgsl.ts`) over a rectangle, from the triangles of the objects that clear
 * the grass, in the terrain's local metres. Drawn only when an object or the window changed
 * (`underside.ts`), a chunk at a time and over several images where it is long (`drawUnderside`). A texel's square takes the lowest height of every triangle
 * that meets it — the triangle's plane at the square's corners, never below the triangle's own
 * lowest point: a lower bound of what lies over the square —; its centre the exact distance to the
 * triangles, seen from above, 0 within one. Then:
 *  - an object thinner than a texel, covering no centre, is never lost: a texel it meets whose
 *    centre and eight neighbours' are all uncovered is taken as covered, half a texel deep, so a
 *    rail, a post or a stone smaller than a texel clears the texel that holds it and no more;
 *  - a covered centre's distance is how far it lies within the outline: the least, over its
 *    uncovered neighbours, of their distance between centres less their own distance to the
 *    triangles — exact along a straight edge, so the outline read bilinearly lies where the
 *    triangles' edge does, not at a texel's border.
 * No allocation once its lists hold the largest object's vertices.
 */

/** One object as the map draws it: its triangles — three floats a vertex, three ranks a triangle,
 *  in its own frame —, their box there, and the world matrices it stands at (`count` of them,
 *  sixteen numbers each, column-major): a model's own world, or each copy's. */
export interface UndersideShape {
  readonly positions: ArrayLike<number>
  readonly indices: ArrayLike<number>
  readonly box: ArrayLike<number>
  readonly placements: Float64Array
  readonly count: number
}

/** Texels about the area a raster answers for that it reads: the neighbours a distance within
 *  reads, theirs a thin object's mark reads. */
const MARGIN = 2
/** Texels a side of the largest area drawn at once: a window's side and the margin about it. */
const CAP = UNDERSIDE_SIDE + 2 * MARGIN
const E = UNDERSIDE_EDGE

/**
 * A raster that may be drawn over several calls (`beginUnderside`, `drawUnderside`,
 * `endUnderside`): its area, `CAP`² at most — the lowest heights, the distance to the triangles,
 * and the mark of each texel (0 none, 1 covered, 2 a thin object's) —, the level texels it answers
 * for and their size, and where its drawing stands: the shape, placement and triangle it goes on
 * from.
 */
export type UndersideRaster = {
  readonly lows: Float64Array
  readonly distances: Float64Array
  readonly marks: Uint8Array
  s: number
  u0: number
  v0: number
  u1: number
  v1: number
  shape: number
  placement: number
  triangle: number
}

/** A raster of nothing yet: 1.2 MB of lists. */
export const createUndersideRaster = (): UndersideRaster => ({
  lows: new Float64Array(CAP * CAP),
  distances: new Float64Array(CAP * CAP),
  marks: new Uint8Array(CAP * CAP),
  s: 0,
  u0: 0,
  v0: 0,
  u1: 0,
  v1: 0,
  shape: 0,
  placement: 0,
  triangle: 0,
})

/** The lists of the raster being drawn (`drawUnderside`, `endUnderside`), read by the loops
 *  below. */
let lows: UndersideRaster['lows'] = new Float64Array(0),
  distances: UndersideRaster['distances'] = new Float64Array(0),
  marks: UndersideRaster['marks'] = new Uint8Array(0)
/** Triangles drawn between two looks at the clock (`drawUnderside`). */
const TRIANGLES_A_LOOK = 32
/** A placement's matrix into the terrain, and its vertices there. */
const local = new Float64Array(16)
let vertices = new Float64Array(3 * 1024)

/** What a raster answers (`endUnderside`), read before the next: the texels of the area,
 *  `width` × `depth` from its least corner. */
export const undersideArea = {
  width: 0,
  depth: 0,
  heights: new Float32Array(UNDERSIDE_SIDE * UNDERSIDE_SIDE),
  edges: new Int8Array(UNDERSIDE_SIDE * UNDERSIDE_SIDE),
}

/** Whether the triangle's projection `(ax, az)`, `(bx, bz)`, `(cx, cz)` and the square of centre
 *  `(sx, sz)` and half side `h` are not apart along the normal of the edge `(px, pz)` to
 *  `(qx, qz)` (the axes x and z tested by the caller): a degenerate edge parts nothing. */
function overlapsAlong(
  px: number,
  pz: number,
  qx: number,
  qz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  sx: number,
  sz: number,
  h: number,
) {
  const nx = pz - qz,
    nz = qx - px
  if (nx === 0 && nz === 0) return true
  const a = nx * ax + nz * az,
    b = nx * bx + nz * bz,
    c = nx * cx + nz * cz
  const low = Math.min(a, b, c),
    high = Math.max(a, b, c),
    centre = nx * sx + nz * sz,
    reach = (Math.abs(nx) + Math.abs(nz)) * h
  return centre + reach >= low && centre - reach <= high
}

/** The area of `r` before a drawing: `[u0, u1) × [v0, v1)` of `s` metres, a window's side at
 *  most, from its first shape. */
export function beginUnderside(
  r: UndersideRaster,
  s: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
) {
  r.s = s
  r.u0 = u0
  r.v0 = v0
  r.u1 = u1
  r.v1 = v1
  r.shape = r.placement = r.triangle = 0
  const cells = (u1 - u0 + 2 * MARGIN) * (v1 - v0 + 2 * MARGIN)
  r.lows.fill(UNDERSIDE_NONE, 0, cells)
  r.distances.fill(E * s, 0, cells)
  r.marks.fill(0, 0, cells)
}

/**
 * The triangles of `shapes`, placed by `toLocal` times each of their matrices (`toLocal` the
 * world to the terrain's local metres), drawn into `r`'s area from where it stands, until
 * `deadline` (`performance.now()`) passed — the clock read each `TRIANGLES_A_LOOK` triangles, so
 * some are drawn at each call —: whether every one was. `boxes` holds each shape's box in the
 * terrain's local metres along x and z, `[x0, z0, x1, z1]`, then each placement's: a placement
 * whose box does not come within a texel of the area is passed by whole, a triangle as well.
 */
export function drawUnderside(
  r: UndersideRaster,
  shapes: readonly UndersideShape[],
  boxes: readonly ArrayLike<number>[],
  toLocal: Float64Array,
  deadline: number,
) {
  ;({ lows, distances, marks } = r)
  const { s, u0, v0, u1, v1 } = r,
    cu = u0 - MARGIN,
    cv = v0 - MARGIN,
    width = u1 - u0 + 2 * MARGIN,
    depth = v1 - v0 + 2 * MARGIN,
    reach = E * s
  // The area's metres, and the reach of a centre's distance past them.
  const xLow = cu * s - reach,
    xHigh = (cu + width) * s + reach,
    zLow = cv * s - reach,
    zHigh = (cv + depth) * s + reach
  let drawn = 0
  for (; r.shape < shapes.length; r.shape++, r.placement = 0) {
    const shape = shapes[r.shape],
      box = boxes[r.shape]
    const { positions, indices, placements } = shape
    const n = positions.length / 3
    for (; r.placement < shape.count; r.placement++, r.triangle = 0) {
      const p = r.placement,
        q = 4 + 4 * p
      if (box[q + 2] < xLow || box[q] > xHigh || box[q + 3] < zLow || box[q + 1] > zHigh) continue
      // Placed again at each call: another raster may have drawn between.
      multiplyMatrix4(local, toLocal, placements.subarray(16 * p, 16 * p + 16))
      if (vertices.length < 3 * n) vertices = new Float64Array(3 * n)
      for (let k = 0; k < n; k++) {
        const x = positions[3 * k],
          y = positions[3 * k + 1],
          z = positions[3 * k + 2]
        for (let a = 0; a < 3; a++)
          vertices[3 * k + a] = local[a] * x + local[4 + a] * y + local[8 + a] * z + local[12 + a]
      }
      for (; r.triangle < indices.length; r.triangle += 3) {
        if (++drawn % TRIANGLES_A_LOOK === 0 && performance.now() >= deadline) return false
        const t = r.triangle
        drawTriangle(
          3 * indices[t],
          3 * indices[t + 1],
          3 * indices[t + 2],
          s,
          cu,
          cv,
          width,
          depth,
        )
      }
    }
  }
  return true
}

/** `r`'s area, drawn whole, answered into `undersideArea`: the thin objects marked, each texel's
 *  edge found. */
export function endUnderside(r: UndersideRaster) {
  ;({ lows, distances, marks } = r)
  const { s, u0, v0, u1, v1 } = r,
    cu = u0 - MARGIN,
    cv = v0 - MARGIN,
    width = u1 - u0 + 2 * MARGIN,
    depth = v1 - v0 + 2 * MARGIN
  markThin(width, depth)
  answer(s, u0, v0, u1, v1, cu, cv, width)
}

/** The triangle being drawn (`drawTriangle`), written in place: its corners, its box, its signed
 *  area along x and z, and its plane's normal, `flat` where it has one — none for a triangle seen
 *  edge-on from below. */
const tri = {
  ax: 0,
  ay: 0,
  az: 0,
  bx: 0,
  by: 0,
  bz: 0,
  cx: 0,
  cy: 0,
  cz: 0,
  minX: 0,
  maxX: 0,
  minZ: 0,
  maxZ: 0,
  minY: 0,
  area: 0,
  nx: 0,
  ny: 0,
  nz: 0,
  flat: false,
}

/** The triangle of vertices at `a`, `b`, `c` of `vertices` drawn into the area from texel
 *  `(cu, cv)`, `width` × `depth`. */
function drawTriangle(
  a: number,
  b: number,
  c: number,
  s: number,
  cu: number,
  cv: number,
  width: number,
  depth: number,
) {
  readTriangle(a, b, c)
  // The centres within a texel's reach of the triangle, within the area.
  const tu0 = Math.max(cu, Math.floor(tri.minX / s - 0.5 - E)),
    tu1 = Math.min(cu + width - 1, Math.ceil(tri.maxX / s - 0.5 + E)),
    tv0 = Math.max(cv, Math.floor(tri.minZ / s - 0.5 - E)),
    tv1 = Math.min(cv + depth - 1, Math.ceil(tri.maxZ / s - 0.5 + E))
  if (tu0 > tu1 || tv0 > tv1) return
  coverTexels(s, cu, cv, width, tu0, tu1, tv0, tv1)
}

/** The triangle of vertices at `a`, `b`, `c` of `vertices` read into `tri`. */
function readTriangle(a: number, b: number, c: number) {
  const t = tri
  const ax = (t.ax = vertices[a]),
    ay = (t.ay = vertices[a + 1]),
    az = (t.az = vertices[a + 2]),
    bx = (t.bx = vertices[b]),
    by = (t.by = vertices[b + 1]),
    bz = (t.bz = vertices[b + 2]),
    cx = (t.cx = vertices[c]),
    cy = (t.cy = vertices[c + 1]),
    cz = (t.cz = vertices[c + 2])
  t.minX = Math.min(ax, bx, cx)
  t.maxX = Math.max(ax, bx, cx)
  t.minZ = Math.min(az, bz, cz)
  t.maxZ = Math.max(az, bz, cz)
  t.minY = Math.min(ay, by, cy)
  t.area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
  // Its plane, none for a triangle seen edge-on from below.
  const e1x = bx - ax,
    e1y = by - ay,
    e1z = bz - az,
    e2x = cx - ax,
    e2y = cy - ay,
    e2z = cz - az
  const nx = (t.nx = e1y * e2z - e1z * e2y),
    ny = (t.ny = e1z * e2x - e1x * e2z),
    nz = (t.nz = e1x * e2y - e1y * e2x)
  t.flat = Math.abs(ny) > 1e-9 * (Math.abs(nx) + Math.abs(ny) + Math.abs(nz))
}

/** The centres `[tu0, tu1] × [tv0, tv1]` of the area from texel `(cu, cv)`, `width` a row, given
 *  what the triangle `tri` holds of them: their distance to it, whether it covers them, and the
 *  lowest it lies over their squares. */
function coverTexels(
  s: number,
  cu: number,
  cv: number,
  width: number,
  tu0: number,
  tu1: number,
  tv0: number,
  tv1: number,
) {
  const t = tri
  // The squares the triangle's box meets.
  const su0 = Math.floor(t.minX / s),
    su1 = Math.floor(t.maxX / s),
    sv0 = Math.floor(t.minZ / s),
    sv1 = Math.floor(t.maxZ / s)
  const half = s / 2
  for (let v = tv0; v <= tv1; v++) {
    const pz = (v + 0.5) * s,
      row = (v - cv) * width - cu
    for (let u = tu0; u <= tu1; u++) {
      const px = (u + 0.5) * s,
        at = row + u
      // A centre the triangle's box lies no nearer than what it holds, and a square it does not
      // meet: nothing to take from it.
      const gx = px < t.minX ? t.minX - px : px > t.maxX ? px - t.maxX : 0,
        gz = pz < t.minZ ? t.minZ - pz : pz > t.maxZ ? pz - t.maxZ : 0,
        apart = u < su0 || u > su1 || v < sv0 || v > sv1
      if (apart && gx * gx + gz * gz >= distances[at] * distances[at]) continue
      nearCentre(at, px, pz)
      if (!apart) underSquare(at, px, pz, half)
    }
  }
}

/** The centre `(px, pz)` of texel `at` marked covered where the triangle `tri` holds it, else
 *  brought as near as its edges are. */
function nearCentre(at: number, px: number, pz: number) {
  const { ax, az, bx, bz, cx, cz } = tri
  const w0 = (bx - ax) * (pz - az) - (bz - az) * (px - ax),
    w1 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx),
    w2 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx)
  const inside =
    tri.area !== 0 && ((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0))
  if (inside) {
    marks[at] = 1
    distances[at] = 0
  } else {
    const d = Math.min(
      segmentDistance2(px, pz, ax, az, bx, bz),
      segmentDistance2(px, pz, bx, bz, cx, cz),
      segmentDistance2(px, pz, cx, cz, ax, az),
    )
    if (d < distances[at]) distances[at] = d
  }
}

/** Texel `at`'s lowest brought down to the triangle `tri` over its square, of centre `(px, pz)`
 *  and `half` its half side, where the triangle meets it: the plane's least over the square's
 *  corners, never below the triangle's lowest point. */
function underSquare(at: number, px: number, pz: number, half: number) {
  const { ax, ay, az, bx, bz, cx, cz, nx, ny, nz, minY } = tri
  if (
    !overlapsAlong(ax, az, bx, bz, ax, az, bx, bz, cx, cz, px, pz, half) ||
    !overlapsAlong(bx, bz, cx, cz, ax, az, bx, bz, cx, cz, px, pz, half) ||
    !overlapsAlong(cx, cz, ax, az, ax, az, bx, bz, cx, cz, px, pz, half)
  )
    return
  let low = minY
  if (tri.flat) {
    // The plane's least over the square's corners, never below the triangle's lowest point.
    const at00 = ay - (nx * (px - half - ax) + nz * (pz - half - az)) / ny,
      at10 = ay - (nx * (px + half - ax) + nz * (pz - half - az)) / ny,
      at01 = ay - (nx * (px - half - ax) + nz * (pz + half - az)) / ny,
      at11 = ay - (nx * (px + half - ax) + nz * (pz + half - az)) / ny
    low = Math.max(minY, Math.min(at00, at10, at01, at11))
  }
  if (low < lows[at]) lows[at] = low
}

/** The texels a thin object met — its lowest point over them, no centre covered there nor about
 *  them — marked covered (2), within a texel of the area's edge. */
function markThin(width: number, depth: number) {
  for (let y = 1; y < depth - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const at = y * width + x
      if (marks[at] !== 0 || lows[at] >= UNDERSIDE_NONE) continue
      let near = false
      for (let dy = -1; dy <= 1 && !near; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (marks[at + dy * width + dx] === 1) {
            near = true
            break
          }
      if (!near) marks[at] = 2
    }
}

/** A signed distance in metres as its edge byte: `E` texels of `s` metres, 127 a side, never 0. */
const edgeByte = (d: number, s: number, inside: boolean) => {
  const q = Math.round((d / (E * s)) * 127)
  return inside ? clamp(-q, -127, -1) : clamp(q, 1, 127)
}

/** The area's texels `[u0, u1) × [v0, v1)` written into `undersideArea`, from the drawn area
 *  from `(cu, cv)` of `width` a row. */
function answer(
  s: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  cu: number,
  cv: number,
  width: number,
) {
  const area = undersideArea,
    across = u1 - u0,
    down = v1 - v0
  area.width = across
  area.depth = down
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      const at = (v0 + y - cv) * width + (u0 + x - cu),
        to = y * across + x
      area.heights[to] = lows[at]
      const mark = marks[at]
      if (mark === 0) area.edges[to] = edgeByte(distances[at], s, false)
      else if (mark === 2) area.edges[to] = edgeByte(s / 2, s, true)
      else {
        // How far the centre lies within: the least, over its uncovered neighbours, of their
        // distance between centres less their own distance to the triangles.
        let within = E * s
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const o = at + dy * width + dx
            if (marks[o] !== 0) continue
            const between = length2(dx, dy) * s - distances[o]
            if (between < within) within = between
          }
        area.edges[to] = edgeByte(Math.max(within, 0), s, true)
      }
    }
}
