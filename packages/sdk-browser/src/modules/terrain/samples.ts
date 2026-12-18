import type { TerrainGrid } from './grid.ts'
import type { TerrainLayer, TerrainPhysicalMaterial } from './layers.ts'

/**
 * WHAT A TERRAIN HOLDS PER SAMPLE AND PER QUAD: its heights, its optional horizontal offsets (two a sample, x then z), one
 * hole flag a quad (a quad with it is neither drawn nor hit) and one presence flag a component (an
 * absent one costs nothing), its painted layers' weights (a byte a layer a sample, `layers.ts`) and
 * what its quads are made of. Every list is row by row along x.
 */
export type TerrainSamples = {
  readonly grid: TerrainGrid
  readonly heights: Float32Array
  offsets: Float32Array | null
  readonly holes: Uint8Array
  /** How many quads are holes: none, and no quad's holes are read. */
  holeCount: number
  readonly present: Uint8Array
  /** The writes of heights, weights or holes each component's samples were met by, and its
   *  changes of presence (`setComponent`), and of them all: what grass grown over a component
   *  reads to grow it again (`grass/grassField.ts`, `grass/blades/groundClipmap.ts`). */
  readonly revisions: Uint32Array
  revision: number
  readonly layers: readonly TerrainLayer[]
  readonly weights: Uint8Array
  /** The least sum of its four samples' weights by which each layer dominates a quad
   *  (`TerrainLayer.minimumWeight`, `dominantLayer`); a mask's infinite: it dominates none. */
  readonly leastSums: Float64Array
  /** What a quad no layer dominates is made of, when its component names nothing. */
  physicalMaterial: TerrainPhysicalMaterial | undefined
  /** What each component's quads no layer dominates are made of, over the terrain's. */
  readonly componentMaterials: (TerrainPhysicalMaterial | undefined)[]
}

/** A terrain of `grid`, at `heights` (copied; flat at 0 when none), with no hole, no offset,
 *  every component present and `layers` unpainted. */
export function terrainSamples(
  grid: TerrainGrid,
  heights?: ArrayLike<number>,
  layers: readonly TerrainLayer[] = [],
): TerrainSamples {
  const count = grid.samplesX * grid.samplesZ
  const own = new Float32Array(count)
  if (heights) own.set(heights)
  return {
    layers,
    weights: new Uint8Array(count * layers.length),
    leastSums: Float64Array.from(layers, (layer) =>
      layer.mask ? Infinity : 4 * 255 * (layer.minimumWeight ?? 0),
    ),
    physicalMaterial: undefined,
    componentMaterials: new Array(grid.componentsX * grid.componentsZ).fill(undefined),
    grid,
    heights: own,
    offsets: null,
    holes: new Uint8Array((grid.samplesX - 1) * (grid.samplesZ - 1)),
    holeCount: 0,
    present: new Uint8Array(grid.componentsX * grid.componentsZ).fill(1),
    revisions: new Uint32Array(grid.componentsX * grid.componentsZ),
    revision: 0,
  }
}

/** Writes the local position of sample `(i, j)` into `out` at `o`: `i · quad` and `j · quad`
 *  moved by its offset, at its height. The one arithmetic of a position: two components that share
 *  a sample write the same three floats. */
export function samplePosition(
  data: TerrainSamples,
  i: number,
  j: number,
  out: Float32Array,
  o: number,
) {
  const { samplesX, quad } = data.grid,
    at = j * samplesX + i,
    offsets = data.offsets
  out[o] = i * quad + (offsets ? offsets[2 * at] : 0)
  out[o + 1] = data.heights[at]
  out[o + 2] = j * quad + (offsets ? offsets[2 * at + 1] : 0)
}

const a = new Float32Array(3),
  b = new Float32Array(3),
  c = new Float32Array(3),
  d = new Float32Array(3)

/**
 * Writes the unit normal of sample `(i, j)` on the grid of one sample in `step` into `out` at `o`:
 * the cross of its differences along z and along x, `step` samples either side, one-sided at the
 * terrain's edge. The surface a level draws, never one finer: two components drawing a sample at
 * one level write the same normal.
 */
export function sampleNormal(
  data: TerrainSamples,
  i: number,
  j: number,
  step: number,
  out: Float32Array,
  o: number,
) {
  const { samplesX, samplesZ, quad } = data.grid
  const il = Math.max(i - step, 0),
    ir = Math.min(i + step, samplesX - 1),
    jl = Math.max(j - step, 0),
    jr = Math.min(j + step, samplesZ - 1)
  let nx: number, ny: number, nz: number
  if (!data.offsets) {
    // On the grid: along x is ((ir - il) q, Δh, 0), along z (0, Δh, (jr - jl) q).
    const h = data.heights,
      tx = (ir - il) * quad,
      ty = h[j * samplesX + ir] - h[j * samplesX + il],
      uy = h[jr * samplesX + i] - h[jl * samplesX + i],
      uz = (jr - jl) * quad
    nx = -uz * ty
    ny = uz * tx
    nz = -uy * tx
  } else {
    samplePosition(data, il, j, a, 0)
    samplePosition(data, ir, j, b, 0)
    samplePosition(data, i, jl, c, 0)
    samplePosition(data, i, jr, d, 0)
    const tx = b[0] - a[0],
      ty = b[1] - a[1],
      tz = b[2] - a[2]
    const ux = d[0] - c[0],
      uy = d[1] - c[1],
      uz = d[2] - c[2]
    // Along z crossed with along x: up for a flat grid.
    nx = uy * tz - uz * ty
    ny = uz * tx - ux * tz
    nz = ux * ty - uy * tx
  }
  const length = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1
  out[o] = nx / length
  out[o + 1] = ny / length
  out[o + 2] = nz / length
}

/** Whether the `size` × `size` quads from quad `(i, j)` hold one whose hole flag is `hole`: a
 *  solid one (0) — a level's quad over them is drawn while one of them is —, or a hole (1) — a
 *  level's quad over them then misses the hole's exact outline. */
export function blockHolds(data: TerrainSamples, i: number, j: number, size: number, hole: 0 | 1) {
  if (!data.holeCount) return hole === 0
  const width = data.grid.samplesX - 1
  for (let v = j; v < j + size; v++)
    for (let u = i; u < i + size; u++) if (data.holes[v * width + u] === hole) return true
  return false
}
