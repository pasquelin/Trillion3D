/**
 * THE SOURCE OF A SPLINE MESH, READ ONCE: each vertex of the mesh laid along the curve in the frame
 * the curve bends — how far along its forward axis, how far out on its side axis from its middle,
 * how high on its up axis —, its normal and tangent in that frame, its triangles in the order every
 * segment repeats them, and the lists a segment copies as they are. Every segment, and every edit,
 * reads this; none reads the source mesh again.
 */
import type { Geometry } from '../geometry/geometry.ts'
import { ALL_CORNERS, refusedGroups, triangleSpan } from '../geometry/corners.ts'
import type { VertexAttribute } from '../buffer/attribute.ts'
import type { BufferTypedArray } from '../buffer/elements.ts'
import type { SplineAxis } from './splineTypes.ts'

const AXES: readonly SplineAxis[] = ['x', 'y', 'z']
/** The lists the curve bends: every other list of the source is copied, tile by tile. */
const BENT = new Set(['position', 'normal', 'tangent'])

/** A list a segment copies from the source as it is, once per tile (`uv`, `color`…). */
type CopiedList = {
  readonly name: string
  readonly array: BufferTypedArray
  readonly itemSize: number
  readonly normalized: boolean
}

/** One material run of the source: where its corners start in `SourceShape.index`, their count
 *  and its material. */
type Run = { readonly start: number; readonly count: number; readonly materialIndex: number }

export type SourceShape = {
  /** The source's vertices. */
  readonly count: number
  /** Its extents, metres: along the forward axis and across the side axis. */
  readonly length: number
  readonly width: number
  /** The distinct shares of the length its vertices stand at, ascending, and each vertex's rank
   *  among them: a cross-section of vertices shares one slice of the curve. */
  readonly shares: Float64Array
  readonly rowOf: Uint32Array
  /** Each vertex out on the side axis from the middle of the source's width, and up its up axis. */
  readonly side: Float64Array
  readonly up: Float64Array
  /** Each normal, three numbers: forward, side and up; `null` where the source has none. */
  readonly normals: Float64Array | null
  /** Each tangent, four numbers: forward, side, up and its handedness; `null` where it has none. */
  readonly tangents: Float64Array | null
  /** The corners every segment repeats: its whole triangles, three vertices each, where it has no
   *  groups; else the corners of each material run, one run after another. */
  readonly index: Uint32Array
  /** Its material runs (`Run`); `null` where it has no groups. */
  readonly runs: readonly Run[] | null
  readonly copied: readonly CopiedList[]
}

/** The source axes as ranks and the side axis's sign: the side is up × forward, so that forward,
 *  side and up turn as x, y and z do, and a straight curve along x lays the source as it is. */
function axesOf(forward: SplineAxis, up: SplineAxis) {
  const f = AXES.indexOf(forward),
    u = AXES.indexOf(up),
    s = 3 - f - u
  if (f < 0 || u < 0)
    throw new RangeError(`A spline mesh's axes are 'x', 'y' or 'z': "${forward}", "${up}"`)
  if (forward === up)
    throw new RangeError(`A spline mesh's forward and up axes differ: both are "${forward}"`)
  // up × forward along +s when (u, f, s) runs as (x, y, z) does, along −s otherwise.
  return { f, u, s, sign: (u + 1) % 3 === f ? 1 : -1 }
}

/** The numbers of `list` as it reads them, `width` a vertex. */
function readList(list: VertexAttribute, width: number) {
  return list.readInto(new Float32Array(list.count * width), 0, width, 0, list.count, width, 0)
}

/** A spline mesh's source, as a refusal names it. */
const SOURCE = "A spline mesh's source"

/** The corners every segment of `geometry` repeats, and its material runs (`SourceShape`): every
 *  whole triangle where it has no groups; else the corners each group covers of its whole
 *  triangles (`triangleSpan`), one run after another. Refused where a corner read names no vertex
 *  (`refusedGroups`): a corner no run covers is not read. */
function trianglesOf(geometry: Geometry): Pick<SourceShape, 'index' | 'runs'> {
  if (!geometry.groups.length) {
    const index = new Uint32Array(refusedGroups(geometry, 'triangles', ALL_CORNERS, SOURCE))
    return { index, runs: null }
  }
  const read = geometry.groups.map((group, r) => {
    const { from, to } = triangleSpan(geometry, group),
      what = `${SOURCE}, in its material run ${r},`
    return refusedGroups(geometry, 'points', { start: from, count: to - from }, what)
  })
  const index = new Uint32Array(read.reduce((sum, corners) => sum + corners.length, 0))
  let at = 0
  const runs = geometry.groups.map(({ materialIndex }, r) => {
    const run = { start: at, count: read[r].length, materialIndex }
    index.set(read[r], at)
    at += read[r].length
    return run
  })
  return { index, runs }
}

/** `geometry`'s lists the curve does not bend, owned copies of their stored numbers. */
function copiedOf(geometry: Geometry): CopiedList[] {
  const lists: CopiedList[] = []
  for (const [name, list] of Object.entries(geometry.attributes)) {
    if (BENT.has(name)) continue
    const n = list.count * list.itemSize,
      Kind = list.array.constructor as new (length: number) => BufferTypedArray
    const array = new Kind(n)
    for (let v = 0; v < list.count; v++)
      for (let c = 0; c < list.itemSize; c++) array[v * list.itemSize + c] = list.stored(v, c)
    lists.push({ name, array, itemSize: list.itemSize, normalized: list.normalized })
  }
  return lists
}

/** The distinct values of `along`, ascending, and the rank of each value among them. */
function rowsOf(along: Float64Array) {
  const shares = Float64Array.from(new Set(along)).sort()
  const rank = new Map<number, number>()
  shares.forEach((share, r) => rank.set(share, r))
  return { shares, rowOf: Uint32Array.from(along, (share) => rank.get(share)!) }
}

/** `geometry` read as a spline mesh lays it along its curve (`SourceShape`). */
export function readSource(geometry: Geometry, forward: SplineAxis, up: SplineAxis): SourceShape {
  const triangles = trianglesOf(geometry)
  const { f, u, s, sign } = axesOf(forward, up)
  const position = geometry.attributes.position
  if (!position?.count) throw new RangeError('A spline mesh is laid from a source with vertices')
  const count = position.count,
    p = readList(position, 3)
  let [fMin, fMax, sMin, sMax] = [Infinity, -Infinity, Infinity, -Infinity]
  for (let v = 0; v < count; v++) {
    const [along, out] = [p[v * 3 + f], sign * p[v * 3 + s]]
    if (!Number.isFinite(along + out + p[v * 3 + u]))
      throw new RangeError(`${SOURCE} has a vertex not finite: ${v}`)
    ;[fMin, fMax] = [Math.min(fMin, along), Math.max(fMax, along)]
    ;[sMin, sMax] = [Math.min(sMin, out), Math.max(sMax, out)]
  }
  const length = fMax - fMin
  if (!(length > 0))
    throw new RangeError(`${SOURCE} has no length along its forward axis "${forward}"`)
  const middle = (sMin + sMax) / 2
  const along = Float64Array.from({ length: count }, (_, v) => (p[v * 3 + f] - fMin) / length)
  const side = Float64Array.from({ length: count }, (_, v) => sign * p[v * 3 + s] - middle)
  const height = Float64Array.from({ length: count }, (_, v) => p[v * 3 + u])
  const { normal, tangent } = geometry.attributes
  const frame = (list: VertexAttribute | undefined, width: 3 | 4) => {
    if (!list || list.count < count) return null
    const read = readList(list, width),
      out = new Float64Array(count * width)
    for (let v = 0; v < count; v++) {
      out[v * width] = read[v * width + f]
      out[v * width + 1] = sign * read[v * width + s]
      out[v * width + 2] = read[v * width + u]
      if (width === 4) out[v * 4 + 3] = read[v * 4 + 3] || 1
    }
    return out
  }
  return {
    ...{ count, length, width: sMax - sMin, ...rowsOf(along), side, up: height },
    ...{ normals: frame(normal, 3), tangents: frame(tangent, 4), ...triangles },
    copied: copiedOf(geometry),
  }
}
