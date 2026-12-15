import { boxTransform, BOX_VALUES } from '../../../../../../math/src/geometry/box.ts'
import { multiplyMatrix4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { UNDERSIDE_BLOCK, UNDERSIDE_EDGE, UNDERSIDE_NONE, UNDERSIDE_SIDE } from './undersideWgsl.ts'

/**
 * THE UNDERSIDES DRAWN FROM BELOW ON THE PROCESSOR, ORTHOGRAPHIC: the texels of one level of the
 * map (`undersideWgsl.ts`) over a run of whole blocks, from the triangles of the objects that clear
 * the grass, in the terrain's local metres. Drawn only when an object or the window changed
 * (`underside.ts`), never at an image. A texel's square takes the lowest height of every triangle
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

/** Texels about the area a raster answers for that it reads: the ring of its blocks, the
 *  neighbours a distance within reads, theirs a thin object's mark reads. */
const MARGIN = 3
/** Texels a side of the largest area drawn at once: a window's side and the blocks about it. */
const CAP = UNDERSIDE_SIDE + 2 * UNDERSIDE_BLOCK + 2 * MARGIN
const E = UNDERSIDE_EDGE

/** The area drawn, `CAP`² at most: the lowest heights, the distance to the triangles, and the mark
 *  of each texel (0 none, 1 covered, 2 a thin object's). */
const lows = new Float64Array(CAP * CAP),
  distances = new Float64Array(CAP * CAP),
  marks = new Uint8Array(CAP * CAP)
/** A placement's matrix into the terrain, its box there, and its vertices there. */
const local = new Float64Array(16),
  localBox = new Float64Array(BOX_VALUES)
let vertices = new Float64Array(3 * 1024)

/** What a raster answers (`rasterUnderside`), read before the next: the texels of the area and of
 *  the ring about it, `width` × `depth` from `(u, v)`, and the value of each of its blocks. */
export const undersideArea = {
  u: 0,
  v: 0,
  width: 0,
  depth: 0,
  heights: new Float32Array(CAP * CAP),
  edges: new Int8Array(CAP * CAP),
  /** Blocks `blocksAcross` × `blocksDown` from block `(u + 1, v + 1) / UNDERSIDE_BLOCK`. */
  blocks: new Float32Array((CAP / UNDERSIDE_BLOCK) ** 2),
  blocksAcross: 0,
  blocksDown: 0,
}

/** Distance from `(px, pz)` to the segment from `(ax, az)` to `(bx, bz)`. */
function segmentDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax,
    dz = bz - az,
    length = dx * dx + dz * dz
  let t = length > 0 ? ((px - ax) * dx + (pz - az) * dz) / length : 0
  t = t < 0 ? 0 : t > 1 ? 1 : t
  const ex = px - ax - t * dx,
    ez = pz - az - t * dz
  return Math.sqrt(ex * ex + ez * ez)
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

/**
 * The triangles of `shapes`, placed by `toLocal` times each of their matrices (`toLocal` the
 * world to the terrain's local metres), drawn over level texels `[u0, u1) × [v0, v1)` of `s`
 * metres — whole blocks, `u0`, `v0`, `u1`, `v1` multiples of `UNDERSIDE_BLOCK` — into
 * `undersideArea`: their texels and the ring about them, and their blocks. A shape whose box does
 * not come within a texel of the area is passed by whole, a triangle as well.
 */
export function rasterUnderside(
  shapes: readonly UndersideShape[],
  toLocal: Float64Array,
  s: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
) {
  const cu = u0 - MARGIN,
    cv = v0 - MARGIN,
    width = u1 - u0 + 2 * MARGIN,
    depth = v1 - v0 + 2 * MARGIN,
    cells = width * depth,
    reach = E * s
  lows.fill(UNDERSIDE_NONE, 0, cells)
  distances.fill(reach, 0, cells)
  marks.fill(0, 0, cells)
  // The area's metres, and the reach of a centre's distance past them.
  const xLow = cu * s - reach,
    xHigh = (cu + width) * s + reach,
    zLow = cv * s - reach,
    zHigh = (cv + depth) * s + reach
  for (const shape of shapes) {
    const { positions, indices, placements } = shape
    const n = positions.length / 3
    for (let p = 0; p < shape.count; p++) {
      multiplyMatrix4(local, toLocal, placements.subarray(16 * p, 16 * p + 16))
      boxTransform(localBox, 0, shape.box, 0, local)
      if (localBox[3] < xLow || localBox[0] > xHigh || localBox[5] < zLow || localBox[2] > zHigh)
        continue
      if (vertices.length < 3 * n) vertices = new Float64Array(3 * n)
      for (let k = 0; k < n; k++) {
        const x = positions[3 * k],
          y = positions[3 * k + 1],
          z = positions[3 * k + 2]
        for (let r = 0; r < 3; r++)
          vertices[3 * k + r] = local[r] * x + local[4 + r] * y + local[8 + r] * z + local[12 + r]
      }
      for (let t = 0; t < indices.length; t += 3)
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
  markThin(width, depth)
  answer(s, u0, v0, u1, v1, cu, cv, width)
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
  const ax = vertices[a],
    ay = vertices[a + 1],
    az = vertices[a + 2],
    bx = vertices[b],
    by = vertices[b + 1],
    bz = vertices[b + 2],
    cx = vertices[c],
    cy = vertices[c + 1],
    cz = vertices[c + 2]
  const minX = Math.min(ax, bx, cx),
    maxX = Math.max(ax, bx, cx),
    minZ = Math.min(az, bz, cz),
    maxZ = Math.max(az, bz, cz),
    minY = Math.min(ay, by, cy)
  // The centres within a texel's reach of the triangle, within the area.
  const tu0 = Math.max(cu, Math.floor(minX / s - 0.5 - E)),
    tu1 = Math.min(cu + width - 1, Math.ceil(maxX / s - 0.5 + E)),
    tv0 = Math.max(cv, Math.floor(minZ / s - 0.5 - E)),
    tv1 = Math.min(cv + depth - 1, Math.ceil(maxZ / s - 0.5 + E))
  if (tu0 > tu1 || tv0 > tv1) return
  // The squares the triangle's box meets.
  const su0 = Math.floor(minX / s),
    su1 = Math.floor(maxX / s),
    sv0 = Math.floor(minZ / s),
    sv1 = Math.floor(maxZ / s)
  const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax)
  // Its plane, none for a triangle seen edge-on from below.
  const e1x = bx - ax,
    e1y = by - ay,
    e1z = bz - az,
    e2x = cx - ax,
    e2y = cy - ay,
    e2z = cz - az
  const nx = e1y * e2z - e1z * e2y,
    ny = e1z * e2x - e1x * e2z,
    nz = e1x * e2y - e1y * e2x,
    flat = Math.abs(ny) > 1e-9 * (Math.abs(nx) + Math.abs(ny) + Math.abs(nz))
  const half = s / 2
  for (let v = tv0; v <= tv1; v++) {
    const pz = (v + 0.5) * s,
      row = (v - cv) * width - cu
    for (let u = tu0; u <= tu1; u++) {
      const px = (u + 0.5) * s,
        at = row + u
      const w0 = (bx - ax) * (pz - az) - (bz - az) * (px - ax),
        w1 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx),
        w2 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx)
      const inside =
        area !== 0 && ((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0))
      if (inside) {
        marks[at] = 1
        distances[at] = 0
      } else {
        const d = Math.min(
          segmentDistance(px, pz, ax, az, bx, bz),
          segmentDistance(px, pz, bx, bz, cx, cz),
          segmentDistance(px, pz, cx, cz, ax, az),
        )
        if (d < distances[at]) distances[at] = d
      }
      if (u < su0 || u > su1 || v < sv0 || v > sv1) continue
      if (
        !overlapsAlong(ax, az, bx, bz, ax, az, bx, bz, cx, cz, px, pz, half) ||
        !overlapsAlong(bx, bz, cx, cz, ax, az, bx, bz, cx, cz, px, pz, half) ||
        !overlapsAlong(cx, cz, ax, az, ax, az, bx, bz, cx, cz, px, pz, half)
      )
        continue
      let low = minY
      if (flat) {
        // The plane's least over the square's corners, never below the triangle's lowest point.
        const at00 = ay - (nx * (px - half - ax) + nz * (pz - half - az)) / ny,
          at10 = ay - (nx * (px + half - ax) + nz * (pz - half - az)) / ny,
          at01 = ay - (nx * (px - half - ax) + nz * (pz + half - az)) / ny,
          at11 = ay - (nx * (px + half - ax) + nz * (pz + half - az)) / ny
        low = Math.max(minY, Math.min(at00, at10, at01, at11))
      }
      if (low < lows[at]) lows[at] = low
    }
  }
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
  return inside ? Math.min(-1, Math.max(-127, -q)) : Math.max(1, Math.min(127, q))
}

/** The area's texels and the ring about them written into `undersideArea`, from the drawn area
 *  from `(cu, cv)` of `width` a row; then the value of each block of `[u0, u1) × [v0, v1)`. */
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
    across = u1 - u0 + 2,
    down = v1 - v0 + 2
  area.u = u0 - 1
  area.v = v0 - 1
  area.width = across
  area.depth = down
  for (let y = 0; y < down; y++)
    for (let x = 0; x < across; x++) {
      const at = (v0 - 1 + y - cv) * width + (u0 - 1 + x - cu),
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
            const between = Math.hypot(dx, dy) * s - distances[o]
            if (between < within) within = between
          }
        area.edges[to] = edgeByte(Math.max(within, 0), s, true)
      }
    }
  const blocksAcross = (u1 - u0) / UNDERSIDE_BLOCK,
    blocksDown = (v1 - v0) / UNDERSIDE_BLOCK
  area.blocksAcross = blocksAcross
  area.blocksDown = blocksDown
  for (let b = 0; b < blocksDown; b++)
    for (let a = 0; a < blocksAcross; a++) {
      // Every centre of the block and of its ring covered: the block's highest underside.
      let high = -Infinity
      for (let y = 0; y < UNDERSIDE_BLOCK + 2 && high !== UNDERSIDE_NONE; y++)
        for (let x = 0; x < UNDERSIDE_BLOCK + 2; x++) {
          const to = (b * UNDERSIDE_BLOCK + y) * across + a * UNDERSIDE_BLOCK + x
          if (area.edges[to] > 0) {
            high = UNDERSIDE_NONE
            break
          }
          const inner = x > 0 && y > 0 && x <= UNDERSIDE_BLOCK && y <= UNDERSIDE_BLOCK
          if (inner && area.heights[to] > high) high = area.heights[to]
        }
      area.blocks[b * blocksAcross + a] = high
    }
}
