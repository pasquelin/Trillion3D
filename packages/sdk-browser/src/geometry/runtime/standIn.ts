import type { DrawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'

/**
 * A LARGE MESH'S STAND-IN: a coarse version of its triangles made in a few milliseconds, shown
 * while its own cut is on its way (`session/world/cuts.ts`), then replaced by it. Its vertices are
 * those of the cells of a grid laid over the mesh's box, each the mean of the vertices it holds;
 * a triangle whose corners fall in fewer than three cells is gone. Every vertex moves within its
 * cell, so no point of the stand-in lies farther from the mesh than a cell's diagonal: its error.
 *
 * Cost: O(vertices + triangles), one pass each, typed arrays only.
 */

/** Cells along the longest side of the mesh's box. */
export const STAND_IN_CELLS = 48

/** Triangles past which a static surface's cut is worth a stand-in: below, the cut lands in about
 *  as little time as the stand-in would. */
export const STAND_IN_TRIANGLES = 65_536

/** The stand-in of `drawn` (`STAND_IN_CELLS` cells along its longest side): its triangles, with
 *  their normals averaged, texture coordinates and colours of a vertex of each cell, and its error,
 *  in the mesh's units. None for a mesh with no extent, or none left once its cells are met. */
export function standInOf(
  drawn: DrawnTriangles,
  cells = STAND_IN_CELLS,
): { drawn: DrawnTriangles; error: number } | undefined {
  const { positions, normals, uvs, colors, indices } = drawn
  const grid = gridOf(positions, cells)
  if (!grid) return undefined
  const { cellOf, first } = grid
  const triangles = keptTriangles(indices, cellOf)
  if (!triangles) return undefined
  const means = cellMeans(positions, normals, cellOf, first)
  return {
    drawn: {
      positions: means.positions,
      normals: means.normals,
      uvs: firstOfCells(uvs, 2, first),
      colors: firstOfCells(colors, 4, first),
      indices: triangles,
    },
    error: grid.size * Math.sqrt(3),
  }
}

/** The grid laid over the box of `positions`, `cells` along its longest side: the side of a cell,
 *  the cell each vertex falls in, ranked as first met, and the first vertex of each cell. None for
 *  a box with no extent. */
function gridOf(positions: Float32Array, cells: number) {
  const vertices = positions.length / 3
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  for (let v = 0; v < vertices; v++)
    for (let k = 0; k < 3; k++) {
      const x = positions[v * 3 + k]
      if (x < low[k]) low[k] = x
      if (x > high[k]) high[k] = x
    }
  const extent = Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2])
  if (!(extent > 0) || !Number.isFinite(extent)) return undefined
  const size = extent / cells
  const span = low.map((l, k) => Math.min(cells, Math.floor((high[k] - l) / size)) + 1)
  const slot = new Int32Array(span[0] * span[1] * span[2]).fill(-1)
  const cellOf = new Uint32Array(vertices)
  const first: number[] = []
  for (let v = 0; v < vertices; v++) {
    let key = 0
    for (let k = 2; k >= 0; k--) {
      const at = Math.min(span[k] - 1, Math.floor((positions[v * 3 + k] - low[k]) / size))
      key = key * span[k] + at
    }
    if (slot[key] < 0) slot[key] = first.push(v) - 1
    cellOf[v] = slot[key]
  }
  return { size, cellOf, first }
}

/** Each cell's vertex: the mean of the positions it holds, and of their normals where `normals`
 *  holds some, normalised. */
function cellMeans(
  positions: Float32Array,
  normals: Float32Array,
  cellOf: Uint32Array,
  first: readonly number[],
) {
  const vertices = positions.length / 3,
    kept = first.length
  const sums = new Float64Array(kept * 3),
    counts = new Uint32Array(kept),
    turned = new Float64Array(normals.length ? kept * 3 : 0)
  for (let v = 0; v < vertices; v++) {
    const c = cellOf[v]
    counts[c]++
    for (let k = 0; k < 3; k++) {
      sums[c * 3 + k] += positions[v * 3 + k]
      if (turned.length) turned[c * 3 + k] += normals[v * 3 + k]
    }
  }
  const out = new Float32Array(kept * 3),
    outNormals = new Float32Array(turned.length)
  for (let c = 0; c < kept; c++) {
    for (let k = 0; k < 3; k++) out[c * 3 + k] = sums[c * 3 + k] / counts[c]
    if (!turned.length) continue
    const length = length3(turned[c * 3], turned[c * 3 + 1], turned[c * 3 + 2])
    // Normals that cancel out keep the first vertex's.
    for (let k = 0; k < 3; k++)
      outNormals[c * 3 + k] = length > 1e-6 ? turned[c * 3 + k] / length : normals[first[c] * 3 + k]
  }
  return { positions: out, normals: outNormals }
}

/** The `width` values of the first vertex of each cell, none where `values` holds none. */
function firstOfCells(values: Float32Array | null, width: number, first: readonly number[]) {
  if (!values) return null
  const picked = new Float32Array(first.length * width)
  for (let c = 0; c < first.length; c++)
    picked.set(values.subarray(first[c] * width, first[c] * width + width), c * width)
  return picked
}

/** The triangles of `indices` whose corners fall in three cells, by their cells; none where none
 *  is left. */
function keptTriangles(indices: Uint32Array, cellOf: Uint32Array) {
  const triangles = new Uint32Array(indices.length)
  let count = 0
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = cellOf[indices[t]],
      b = cellOf[indices[t + 1]],
      c = cellOf[indices[t + 2]]
    if (a === b || b === c || a === c) continue
    triangles[count++] = a
    triangles[count++] = b
    triangles[count++] = c
  }
  return count ? triangles.slice(0, count) : undefined
}
