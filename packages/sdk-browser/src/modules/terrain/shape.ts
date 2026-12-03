import {
  DEFAULT_TERRAIN_GRAIN,
  DEFAULT_TERRAIN_QUAD,
} from '../../../../sdk-core/src/modules/terrain/terrainOptions.ts'
import type { SavedTerrain } from '../../session/saved/format.ts'
import { checkedFinite, terrainGrid, terrainRefusal, type TerrainGrid } from './grid.ts'
import {
  checkedLayers,
  checkedPhysicalMaterial,
  type TerrainLayer,
  type TerrainPhysicalMaterial,
} from './layers.ts'

/**
 * THE CHECKS OF A TERRAIN'S SHAPE, the one place a terrain's options (`Terrain`) and its saved form
 * (`checkSavedTerrain`) are refused, by name: they need no terrain code, so a saved scene read
 * while the terrain module is off refuses what one read while it runs refuses
 * (`saved/declared.ts`).
 */

/** What a terrain's options and its saved form say of its shape. */
type Shape = {
  readonly components: readonly [number, number]
  readonly grain?: number
  readonly quad?: number
  readonly heights?: ArrayLike<number>
  readonly layers?: readonly TerrainLayer[]
  readonly physicalMaterial?: TerrainPhysicalMaterial
}

/** The grid `shape` gives (`terrainGrid`), its layers and physical material checked, or a refusal:
 *  heights of another count or not finite, a layer or a material of no name or out of range. */
export function checkedShape(shape: Shape) {
  const grid = terrainGrid(
    shape.components,
    shape.grain ?? DEFAULT_TERRAIN_GRAIN,
    shape.quad ?? DEFAULT_TERRAIN_QUAD,
  )
  if (shape.heights && shape.heights.length !== grid.samplesX * grid.samplesZ)
    throw terrainRefusal(`${grid.samplesX * grid.samplesZ} heights expected`, {
      length: shape.heights.length,
    })
  if (shape.heights) checkedFinite(shape.heights, 'heights')
  const layers = checkedLayers(shape.layers)
  return { grid, layers, physicalMaterial: checkedPhysicalMaterial(shape.physicalMaterial) }
}

/** `range`, a terrain's loading range, or a refusal: a distance above 0. */
export function checkedRange(range: number) {
  if (!(range > 0)) throw terrainRefusal('`loadingRange` is a distance above 0', { range })
  return range
}

/** A refusal when `list` is given and not `length` long: a saved terrain of another shape. */
function checkSized(list: readonly number[] | undefined, length: number, what: string) {
  if (list && list.length !== length)
    throw terrainRefusal(`a saved terrain's ${what}: ${length} values expected`, {
      length: list.length,
    })
}

/**
 * Refuses what was written into a saved terrain (`SavedTerrain`) of `grid` painting `layers` layers
 * that its terrain would refuse — offsets, holes and weights each of the terrain's own length, each
 * absent component one of its grid, one physical material or none a component —, by name
 * (`INVALID_TERRAIN`): what the terrain's constructor does not check (`readTerrain`).
 */
export function checkSavedWrites(saved: SavedTerrain, grid: TerrainGrid, layers: number) {
  const { samplesX, samplesZ, componentsX, componentsZ } = grid
  checkSized(saved.offsets, 2 * samplesX * samplesZ, 'offsets')
  checkSized(saved.holes, (samplesX - 1) * (samplesZ - 1), 'holes')
  checkSized(saved.weights, samplesX * samplesZ * layers, 'weights')
  for (const rank of saved.absent ?? [])
    if (!(Number.isInteger(rank) && rank >= 0 && rank < componentsX * componentsZ))
      throw terrainRefusal(`a saved terrain has no component of rank ${rank}`, { rank })
  const own = saved.componentMaterials
  if (own && own.length !== componentsX * componentsZ)
    throw terrainRefusal("a saved terrain's componentMaterials: one a component expected")
  for (const material of own ?? []) checkedPhysicalMaterial(material ?? undefined)
}

/**
 * Refuses the saved form of a terrain (`SavedTerrain`) its terrain would refuse, in the order its
 * terrain refuses it: its shape (`checkedShape`) and its loading range, then what was written into
 * it (`checkSavedWrites`), by name (`INVALID_TERRAIN`, `TERRAIN_GRAIN`): a saved terrain declared
 * while its module is off is checked by it (`saved/declared.ts`).
 */
export function checkSavedTerrain(saved: SavedTerrain) {
  const { grid, layers } = checkedShape(saved)
  // A range of `Infinity` JSON wrote as `null` before saves left it out: no range, as the terrain
  // takes it (`?? Infinity`).
  if (saved.loadingRange != null) checkedRange(saved.loadingRange)
  checkSavedWrites(saved, grid, layers.length)
}
