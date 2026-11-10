import { ceilDiv } from '../../../math/src/scalar/integers.ts'
import { blockHoldsSolid, sampleNormal, samplePosition, type TerrainSamples } from './samples.ts'

/**
 * ONE LEVEL OF ONE COMPONENT, AS A MESH: the `n + 1` × `n + 1` samples of its grid of one sample in
 * `2^level` (`n = grain >> level`), each at its own position, with the normal of that grid and the
 * coordinate of its texel in the component's `grain + 1` texels a side, at the texel's centre:
 * what the component's layer weights are read at (`layerTextures.ts`).
 *
 * The vertices lie RING FIRST: the `4n` of its border, counter-clockwise from its corner nearest
 * the terrain's origin — side 0 along z's low edge, 1 along x's high edge, 2 along z's high edge,
 * 3 along x's low edge —, then the inner ones row by row. What a neighbour of another level asks of
 * a side (`collapseSide`) is then one short run of the lists, uploaded alone.
 *
 * Its quads are two triangles each, every quad of the terrain cut along the same diagonal, wound
 * counter-clockwise seen from above; a quad of the level is left out when every level-0 quad under
 * it is a hole (`blockHoldsSolid`): exact at level 0, and a coarser level is drawn only where that
 * difference covers less than the screen error (`levelErrors.ts`).
 */
export type LevelLists = {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  indices: Uint32Array
}

/** Where a component's level lies on the terrain: its first sample and its step. */
export type LevelPlace = { x: number; z: number; n: number; step: number }

/** The place of level `level` of component `(cx, cz)`. */
export const levelPlace = (data: TerrainSamples, cx: number, cz: number, level: number) => {
  const { grain } = data.grid
  return { x: cx * grain, z: cz * grain, n: grain >> level, step: 1 << level }
}

/** The vertex `(i, j)` of a level `n` quads a side: its ring rank, or its inner one past the ring. */
function vertexAt(n: number, i: number, j: number) {
  if (j === 0) return i === n ? n : i
  if (i === n) return j === n ? 2 * n : n + j
  if (j === n) return 2 * n + (n - i)
  if (i === 0) return 3 * n + (n - j)
  return 4 * n + (j - 1) * (n - 1) + (i - 1)
}

/** The grid point `t` along side `side` of a level `n` quads a side, as `(i, j)`. */
function sidePoint(side: number, n: number, t: number): [number, number] {
  if (side === 0) return [t, 0]
  if (side === 1) return [n, t]
  if (side === 2) return [t, n]
  return [0, t]
}

/** Writes vertex `v` of the component at `place` as sample `(i, j)` of the terrain, its normal on
 *  the grid of one sample in `step` — but at a component's corner, which up to four components of
 *  any levels draw: there the level-0 normal, the same floats in all of them. */
function writeVertex(
  data: TerrainSamples,
  lists: LevelLists,
  place: LevelPlace,
  v: number,
  i: number,
  j: number,
  step: number,
) {
  const { grain } = data.grid,
    corner = i % grain === 0 && j % grain === 0
  samplePosition(data, i, j, lists.positions, 3 * v)
  sampleNormal(data, i, j, corner ? 1 : step, lists.normals, 3 * v)
  lists.uvs[2 * v] = (i - place.x + 0.5) / (grain + 1)
  lists.uvs[2 * v + 1] = (j - place.z + 0.5) / (grain + 1)
}

/** The triangles of `place`, its quads every level-0 quad of which is a hole left out. */
export function levelIndices(data: TerrainSamples, place: LevelPlace) {
  const { x, z, n, step } = place
  const out = new Uint32Array(6 * n * n)
  let at = 0
  for (let qj = 0; qj < n; qj++)
    for (let qi = 0; qi < n; qi++) {
      if (!blockHoldsSolid(data, x + qi * step, z + qj * step, step)) continue
      const v00 = vertexAt(n, qi, qj),
        v10 = vertexAt(n, qi + 1, qj),
        v01 = vertexAt(n, qi, qj + 1),
        v11 = vertexAt(n, qi + 1, qj + 1)
      out[at++] = v00
      out[at++] = v11
      out[at++] = v10
      out[at++] = v00
      out[at++] = v01
      out[at++] = v11
    }
  return at === out.length ? out : out.slice(0, at)
}

/** The lists of `place`, unwritten: its vertices' lists, zero, and no triangle yet
 *  (`writeRow`, `levelIndices`). */
export function unwrittenLists({ n }: LevelPlace): LevelLists {
  const count = (n + 1) * (n + 1)
  return {
    positions: new Float32Array(3 * count),
    normals: new Float32Array(3 * count),
    uvs: new Float32Array(2 * count),
    indices: new Uint32Array(0),
  }
}

/** Row `j` of the vertices of `place` written into `lists`, every side at the level's own grid:
 *  O(n). A level is built a row at a time (`builds.ts`). */
export function writeRow(data: TerrainSamples, lists: LevelLists, place: LevelPlace, j: number) {
  const { x, z, n, step } = place
  for (let i = 0; i <= n; i++)
    writeVertex(data, lists, place, vertexAt(n, i, j), x + i * step, z + j * step, step)
}

/** The lists of level `level` of component `(cx, cz)`, every side drawn at the level's own grid. */
export function levelLists(data: TerrainSamples, cx: number, cz: number, level: number) {
  const place = levelPlace(data, cx, cz, level),
    lists = unwrittenLists(place)
  for (let j = 0; j <= place.n; j++) writeRow(data, lists, place, j)
  lists.indices = levelIndices(data, place)
  return lists
}

/**
 * Side `side` of `place` drawn as a neighbour of level `edge` draws it: each of its inner points,
 * `t · step` samples along it, written as the sample of the grid of one in `2^edge` at or before it
 * — the reference's collapse of a finer level's edge onto a coarser one —, with that grid's normal:
 * the very floats the neighbour writes there, so the two edges meet with no crack, the triangles a
 * collapse empties drawing nothing. An `edge` at the level's own or finer writes the side as it is.
 */
export function collapseSide(
  data: TerrainSamples,
  lists: LevelLists,
  place: LevelPlace,
  side: number,
  edge: number,
) {
  const { x, z, n, step } = place,
    coarse = Math.max(1 << edge, step)
  for (let t = 1; t < n; t++) {
    const along = Math.floor((t * step) / coarse) * coarse
    const [i, j] = sidePoint(side, n, t)
    const [si, sj] = sidePoint(side, n * step, along)
    writeVertex(data, lists, place, vertexAt(n, i, j), x + si, z + sj, coarse)
  }
}

/**
 * The vertices of `place` a write of samples `[x0, x1] × [z0, z1]` moves, written again: those
 * whose position or normal reads one of them — `step` samples around the region, the reach of a
 * normal. Its sides are left to `collapseSide`, which the caller runs again where an edge is coarser.
 * Returns whether any vertex was written.
 */
export function rewriteRegion(
  data: TerrainSamples,
  lists: LevelLists,
  place: LevelPlace,
  region: readonly [number, number, number, number],
) {
  const { x, z, n, step } = place
  const [x0, z0, x1, z1] = region
  const i0 = Math.max(0, ceilDiv(x0 - step - x, step)),
    i1 = Math.min(n, Math.floor((x1 + step - x) / step)),
    j0 = Math.max(0, ceilDiv(z0 - step - z, step)),
    j1 = Math.min(n, Math.floor((z1 + step - z) / step))
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++)
      writeVertex(data, lists, place, vertexAt(n, i, j), x + i * step, z + j * step, step)
  return i0 <= i1 && j0 <= j1
}
