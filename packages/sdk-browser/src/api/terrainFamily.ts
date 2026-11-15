import { families } from '../session/host/families.ts'
import type { World } from '../session/world/world.ts'
import type { Terrain as TerrainNode, TerrainOptions } from '../modules/terrain/terrain.ts'
import type { TerrainGrass as GrassNode } from '../modules/terrain/grass/grassCode.ts'
import type { TerrainGrassOptions } from '../modules/terrain/grass/grassOptions.ts'

/**
 * The `terrain` family: the reference's landscape. Its code is a chunk of its own, fetched by the
 * first `create` (`../session/host/families.ts`): a page that makes no terrain downloads none of it.
 */
export const terrain = {
  /**
   * A terrain of `options`, added to `world`'s scene: a height field cut into components, each
   * drawn at the level of detail its screen size asks and stitched to its neighbours, loaded and let
   * go by distance; written in place by region (`Terrain`). Resolves once its code has arrived.
   * A grain other than 16, 32, 64, 128 or 256 is refused (`TERRAIN_GRAIN`), any other bad shape too
   * (`INVALID_TERRAIN`).
   * @param world - The world it is drawn in.
   * @param options - Its components, grain, quad, heights, material and loading range.
   * @example const land = await terrain.create(world, { components: [8, 8], grain: 256, quad: 1 })
   * land.writeHeights({ x: 100, z: 100, width: 3, depth: 1 }, [2, 2.5, 2])
   */
  async create(world: World, options: TerrainOptions): Promise<TerrainNode> {
    return (await families.terrain.load()).createTerrain(world, options)
  },
  /**
   * Grass grown on `land` where its layer `options.layer` is painted, as the reference's landscape
   * grass type: each variety's compiled model copied on a jittered grid of its density, a copy kept
   * where the layer's weight is not below a number drawn, set on the surface, scaled, turned and
   * aligned; grown near the views' eyes and let go far from them, again where the terrain is
   * written, anew at a new `world.foliage.grassDensityScale` (`TerrainGrass`). Its code is a chunk
   * of its own, fetched by the first call. Refused by name (`INVALID_GRASS`).
   * @param world - The world `land` stands in.
   * @param land - The terrain it grows on (`terrain.create`).
   * @param options - Its layer and varieties.
   * @example const meadow = await terrain.grass(world, land, {
   *   layer: 'grass',
   *   varieties: [{ model: blades, density: 400, endCullDistance: 60, scaleX: [0.8, 1.2] }],
   * })
   */
  async grass(world: World, land: TerrainNode, options: TerrainGrassOptions): Promise<GrassNode> {
    return (await families.terrainGrass.load()).createGrass(world, land, options)
  },
}

/** A terrain `terrain.create` made: a node of the scene, its components hanging under it
 *  (`../modules/terrain/terrain.ts`). */
export type Terrain = TerrainNode
export type { TerrainOptions } from '../modules/terrain/terrain.ts'
/** Grass `terrain.grass` grew: its node under the terrain, its copies' count, its `dispose`
 *  (`../modules/terrain/grass/grassCode.ts`). */
export type TerrainGrass = GrassNode
export type { GrassVariety, TerrainGrassOptions } from '../modules/terrain/grass/grassOptions.ts'
export type { TerrainGrid, TerrainRegion } from '../modules/terrain/grid.ts'
export type { TerrainStreamingEvent } from '../modules/terrain/state.ts'
export type {
  TerrainLayer,
  TerrainPhysicalMaterial,
  TerrainSurface,
} from '../modules/terrain/layers.ts'
