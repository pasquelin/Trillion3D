import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { TERRAIN_GRAINS } from '../../../../sdk-core/src/modules/terrain/terrainOptions.ts'

/**
 * THE GRID OF A TERRAIN: `componentsX` × `componentsZ` components of `grain` × `grain` quads,
 * `quad` metres apart, sharing their border samples with their neighbours. Level `L` of a
 * component keeps one sample in `2^L` of its level-0 grid on each axis, never resampled: level
 * `levels - 1` is its four corners.
 */
export type TerrainGrid = {
  /** The number of components along x, each a square of `grain` quads. */
  readonly componentsX: number
  /** The number of components along z. */
  readonly componentsZ: number
  /** The quads a component is a side: one of 16, 32, 64, 128 or 256. */
  readonly grain: number
  /** The distance in metres between two neighbouring quads. */
  readonly quad: number
  /** Levels a component draws at: `log2(grain) + 1`. */
  readonly levels: number
  /** Samples along x and z: `componentsX · grain + 1`, `componentsZ · grain + 1`. */
  readonly samplesX: number
  /** The samples along z, counted as `samplesX` is along x. */
  readonly samplesZ: number
}

/** A refusal of a terrain's shape or of a write into it, by name (`INVALID_TERRAIN`). */
export const terrainRefusal = (what: string, details: Record<string, unknown> = {}) =>
  new EngineError('INVALID_TERRAIN', `Terrain: ${what}`, details)

const positiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value > 0

/**
 * The grid of `components`, `grain` and `quad`, or a refusal: a grain other than 16, 32, 64, 128
 * or 256 is `TERRAIN_GRAIN` — the terrain never resamples —, any other shape `INVALID_TERRAIN`.
 */
export function terrainGrid(
  components: readonly [number, number],
  grain: number,
  quad: number,
): TerrainGrid {
  if (!TERRAIN_GRAINS.includes(grain))
    throw new EngineError(
      'TERRAIN_GRAIN',
      `Terrain: a component is 16, 32, 64, 128 or 256 quads a side, not ${grain}; the terrain never resamples`,
      { grain, grains: TERRAIN_GRAINS },
    )
  const [componentsX, componentsZ] = Array.isArray(components) ? components : []
  if (!positiveInteger(componentsX) || !positiveInteger(componentsZ))
    throw terrainRefusal('`components` is two whole numbers above 0', { components })
  if (!(Number.isFinite(quad) && quad > 0))
    throw terrainRefusal('`quad` is a distance above 0', { quad })
  return {
    componentsX,
    componentsZ,
    grain,
    quad,
    levels: Math.log2(grain) + 1,
    samplesX: componentsX * grain + 1,
    samplesZ: componentsZ * grain + 1,
  }
}

/** The rank of component `(x, z)` in a grid's per-component lists, row by row along x. */
export const componentRank = (grid: TerrainGrid, x: number, z: number) => z * grid.componentsX + x

/**
 * The part of the terrain's cells `[x0, z0, x1, z1]` within component `(x, z)` — its samples, or
 * its quads, one fewer a side, for `quads` —, widened by `reach` on every side, written into `out`
 * in the terrain's cells: whether they meet. The one clamp of a write to a component.
 */
export function spanWithin(
  grid: TerrainGrid,
  x: number,
  z: number,
  span: ArrayLike<number>,
  out: { [k: number]: number },
  quads = false,
  reach = 0,
) {
  const { grain } = grid,
    last = quads ? grain - 1 : grain
  out[0] = Math.max(span[0], x * grain - reach)
  out[1] = Math.max(span[1], z * grain - reach)
  out[2] = Math.min(span[2], x * grain + last + reach)
  out[3] = Math.min(span[3], z * grain + last + reach)
  return out[0] <= out[2] && out[1] <= out[3]
}

/** Whether `(x, z)` names a component of `grid`. */
export const holdsComponent = (grid: TerrainGrid, x: number, z: number) =>
  x >= 0 && z >= 0 && x < grid.componentsX && z < grid.componentsZ

/** `values`, or a refusal naming `what` when one of them is no finite number: a height or an
 *  offset a position is made of. O(values). */
export function checkedFinite(values: ArrayLike<number>, what: string) {
  for (let k = 0; k < values.length; k++)
    if (!Number.isFinite(values[k]))
      throw terrainRefusal(`${what}: each value is a finite number`, { at: k, value: values[k] })
  return values
}

/** A region of samples or quads, `[x, z)` to `[x + width, z + depth)`. */
export type TerrainRegion = {
  /** The first sample or quad along x. */
  x: number
  /** The first sample or quad along z. */
  z: number
  /** The region's size along x, in cells. */
  width: number
  /** The region's size along z, in cells. */
  depth: number
}

/** `region` held to `width` × `depth` cells, or a refusal naming `what` when it leaves them or
 *  `values` is not `cells · stride` long. */
export function checkedRegion(
  region: TerrainRegion,
  width: number,
  depth: number,
  what: string,
  values?: { length: number; stride: number },
) {
  const { x, z, width: w, depth: d } = region
  const inside =
    [x, z].every((v) => Number.isInteger(v) && v >= 0) &&
    positiveInteger(w) &&
    positiveInteger(d) &&
    x + w <= width &&
    z + d <= depth
  if (!inside) throw terrainRefusal(`the ${what} region lies outside the terrain`, { region })
  if (values && values.length !== w * d * values.stride)
    throw terrainRefusal(`${what}: ${w * d * values.stride} values expected`, {
      region,
      length: values.length,
    })
  return region
}
