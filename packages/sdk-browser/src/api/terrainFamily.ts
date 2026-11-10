import { families } from '../session/host/families.ts'
import type { World } from '../session/world/world.ts'
import type { Terrain as TerrainNode, TerrainOptions } from '../terrain/terrain.ts'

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
}

/** A terrain `terrain.create` made: a node of the scene, its components hanging under it
 *  (`../terrain/terrain.ts`). */
export type Terrain = TerrainNode
export type { TerrainOptions } from '../terrain/terrain.ts'
export type { TerrainGrid, TerrainRegion } from '../terrain/grid.ts'
export type { TerrainStreamingEvent } from '../terrain/state.ts'
export type { TerrainLayer, TerrainPhysicalMaterial, TerrainSurface } from '../terrain/layers.ts'
