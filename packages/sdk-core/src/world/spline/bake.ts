/**
 * ONE SEGMENT OF A SPLINE MESH, BAKED: the source's vertices laid along the segment, copy after
 * copy, into the lists of a geometry the world draws, rays meet and the physics reads, as
 * Unreal's spline mesh lays them on the GPU and its collision on the CPU. Each normal is turned by
 * the slice's frame and divided by its scales, so a copy stretched or widened keeps its surfaces
 * lit as they face — Unreal turns it alone —; each tangent is turned and scaled with the surface.
 * Writing into the lists a segment holds already, nothing is allocated but the slices.
 */
import { length3 } from '../../../../math/src/vector/vector.ts'
import { LENGTH_STEPS } from './curve.ts'
import { ACROSS, DIR, SIDE, SLICE_NUMBERS, sliceAt, UP, type SliceContext } from './slices.ts'
import type { SourceShape } from './sourceShape.ts'

/** The lists a segment's vertices are baked into, every copy one after the other. */
export type BakedLists = {
  readonly positions: Float32Array
  readonly normals: Float32Array | null
  readonly tangents: Float32Array | null
}

/** Lists for `copies` copies of `shape`: positions, and normals and tangents where it has them. */
export function bakedLists(shape: SourceShape, copies: number): BakedLists {
  const n = shape.count * copies
  return {
    positions: new Float32Array(n * 3),
    normals: shape.normals && new Float32Array(n * 3),
    tangents: shape.tangents && new Float32Array(n * 4),
  }
}

/** `x`, `y`, `z` along `dir`, `side` and `up` of `slice` at `s`, made unit, into `out` at `o`. */
function turned(
  out: Float32Array,
  o: number,
  s: Float64Array,
  b: number,
  x: number,
  y: number,
  z: number,
) {
  const ax = s[b + DIR] * x + s[b + SIDE] * y + s[b + UP] * z,
    ay = s[b + DIR + 1] * x + s[b + SIDE + 1] * y + s[b + UP + 1] * z,
    az = s[b + DIR + 2] * x + s[b + SIDE + 2] * y + s[b + UP + 2] * z
  const length = length3(ax, ay, az) || 1
  out[o] = ax / length
  out[o + 1] = ay / length
  out[o + 2] = az / length
}

/**
 * Bakes the copies `shares` bounds (`tileShares`) of `shape` along the segment `c` reads into
 * `lists`, made for as many copies. Returns the box its vertices span across the ground, `[min x,
 * min z, max x, max z]`: what a ground changed under it is tested against.
 */
export function bakeSegment(
  shape: SourceShape,
  c: SliceContext,
  shares: Float64Array,
  lists: BakedLists,
) {
  const { positions, normals, tangents } = lists
  const rows = shape.shares.length,
    n = shape.count,
    length = c.table[LENGTH_STEPS]
  const slices = new Float64Array(rows * SLICE_NUMBERS),
    footprint = Float64Array.of(Infinity, Infinity, -Infinity, -Infinity)
  for (let copy = 0; copy + 1 < shares.length; copy++) {
    const [from, to] = [shares[copy], shares[copy + 1]]
    // The metres of curve each metre of the source runs along here.
    const along = ((to - from) * length) / shape.length || 1
    for (let r = 0; r < rows; r++)
      sliceAt(c, from + shape.shares[r] * (to - from), slices, r * SLICE_NUMBERS)
    for (let v = 0; v < n; v++) {
      const b = shape.rowOf[v] * SLICE_NUMBERS,
        o = copy * n + v
      const [across, up] = [slices[b + ACROSS], slices[b + ACROSS + 1]]
      const out = shape.side[v] * across,
        high = shape.up[v] * up
      const x = slices[b] + slices[b + SIDE] * out + slices[b + UP] * high,
        z = slices[b + 2] + slices[b + SIDE + 2] * out + slices[b + UP + 2] * high
      positions[o * 3] = x
      positions[o * 3 + 1] = slices[b + 1] + slices[b + SIDE + 1] * out + slices[b + UP + 1] * high
      positions[o * 3 + 2] = z
      if (x < footprint[0]) footprint[0] = x
      if (z < footprint[1]) footprint[1] = z
      if (x > footprint[2]) footprint[2] = x
      if (z > footprint[3]) footprint[3] = z
      const nl = shape.normals
      if (normals && nl)
        turned(
          normals,
          o * 3,
          slices,
          b,
          nl[v * 3] / along,
          nl[v * 3 + 1] / across,
          nl[v * 3 + 2] / up,
        )
      const tl = shape.tangents
      if (tangents && tl) {
        turned(
          tangents,
          o * 4,
          slices,
          b,
          tl[v * 4] * along,
          tl[v * 4 + 1] * across,
          tl[v * 4 + 2] * up,
        )
        tangents[o * 4 + 3] = tl[v * 4 + 3]
      }
    }
  }
  return footprint
}
