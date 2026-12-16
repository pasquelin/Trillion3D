import { families } from '../session/host/families.ts'
import type { World } from '../session/world/world.ts'
import { loadModuleFamily, refuseModuleOff } from '../session/world/liveModuleState.ts'
import type { Terrain as TerrainNode, TerrainOptions } from '../modules/terrain/engine.ts'
import {
  GRASS_BLADE_DEFAULTS,
  GRASS_MODEL_DEFAULTS,
  GRASS_MODEL_DENSITY_MOST,
  type TerrainGrass as GrassNode,
  type TerrainGrassOptions,
} from '../modules/terrain/grass/engine.ts'

/** Refuses `call` while `world`'s terrain module is off, or, `grass` asked, its part `grass`, or
 *  `world` is disposed (`MODULE_OFF`, `refuseModuleOff`): run before the family is asked and again
 *  once it arrived (`loadModuleFamily`). */
const refuser =
  (world: World, call: string, grass = false) =>
  () =>
    refuseModuleOff(call, 'terrain', world.modules, false, grass ? 'grass' : undefined)

/**
 * The `terrain` family: the terrain module's page word (`world.modules`, `'terrain'`, on by
 * default). Its code is a chunk of its own, fetched by the first `create`
 * (`../session/host/families.ts`): a page that makes no terrain downloads none of it.
 */
export const terrain = {
  /**
   * A terrain of `options`, added to `world`'s scene: a height field cut into components, each
   * drawn at the level of detail its screen size asks and stitched to its neighbours, loaded and let
   * go by distance; written in place by region (`Terrain`). Resolves once its code has arrived.
   * A grain other than 16, 32, 64, 128 or 256 is refused (`TERRAIN_GRAIN`), any other bad shape too
   * (`INVALID_TERRAIN`); the terrain module off, or the world disposed, the call is refused before
   * its code is fetched, and again once it has arrived, the module switched off or the world
   * disposed meanwhile (`MODULE_OFF`).
   * @param world - The world it is drawn in.
   * @param options - Its components, grain, quad, heights, material and loading range.
   * @example const land = await terrain.create(world, { components: [8, 8], grain: 256, quad: 1 })
   * land.writeHeights({ x: 100, z: 100, width: 3, depth: 1 }, [2, 2.5, 2])
   */
  async create(world: World, options: TerrainOptions): Promise<TerrainNode> {
    const code = await loadModuleFamily(families.terrain, refuser(world, 'A terrain'))
    return code.createTerrain(world, options)
  },
  /**
   * Grass grown on `land` where its layer `options.layer` is painted, of two kinds of variety
   * (`TerrainGrass`). A variety of blades (`blades`) is drawn by the GPU, never grown as copies:
   * each blade a curved strip rooted on the terrain, sown where the layer weighs, thinned out
   * between its `startCullDistance` and `endCullDistance` — the same blades always taken first,
   * never shrunk; a blade's true height and width never move with the distance nor the quality,
   * which changes only its `density`. Its `groundCover` lays the bottom of the meadow on the ground
   * under it, and the colour of the blades not drawn far off, so the ground never reads as bare
   * soil; its `nearCover` raises the density toward the eye until the blades hide that share of
   * the ground; its `tuftCards`, off by default and set by hand alone, draws its farthest blades
   * four to a card. The blades bend in the world's wind (`world.wind`) on the world's clock, lie
   * down where a moving body, the possessed character or a pusher passes (`addPusher`) and stand
   * back up, and grow under no object standing lower than their tips (`clearUnderObjects`). Their
   * fields change live (`setVariety`), nothing grown again. A variety of copies (`model`) copies
   * its compiled model on a jittered grid of its density, a copy kept where the layer's weight is
   * not below a number drawn, set on the surface, scaled, turned and aligned; grown near the
   * views' eyes and let go far from them, again where the terrain is written, anew at a new
   * `world.foliage.grassDensityScale`. Its code is a chunk of its own, fetched by the first call.
   * Refused by name (`INVALID_GRASS`); the terrain module or its part `grass` off, or the world
   * disposed, refused before its code is fetched, and again once it has arrived, the module
   * switched off or the world disposed meanwhile (`MODULE_OFF`).
   * @param world - The world `land` stands in.
   * @param land - The terrain it grows on (`terrain.create`).
   * @param options - Its layer and varieties.
   * @example const meadow = await terrain.grass(world, land, {
   *   layer: 'grass',
   *   varieties: [
   *     { blades: { height: [0.2, 0.8] }, density: 2500, endCullDistance: 100 },
   *     { model: flowers, density: 40, endCullDistance: 60, scaleX: [0.8, 1.2] },
   *   ],
   * })
   */
  async grass(
    world: World,
    land: TerrainNode,
    options: TerrainGrassOptions,
  ): Promise<TerrainGrass> {
    const refuse = refuser(world, 'Terrain grass', true)
    const code = await loadModuleFamily(families.terrainGrass, refuse)
    return code.createGrass(world, land, options)
  },
  /**
   * Every field of a variety of blades of `terrain.grass` at its default, frozen to its lists — the
   * record `{ blades: {} }` is grown as —, read without fetching the grass's code: what a form or a
   * preset starts from instead of copying the guide. `heightLayer` has none; a `startCullDistance`
   * past the `endCullDistance` is read as the end, a sharp cut there; `enableDensityScaling` is the
   * grass's where the variety gives none.
   * @example meadow.setVariety(0, { blades: { tipColor: terrain.grassBladeDefaults.blades.tipColor } })
   */
  grassBladeDefaults: GRASS_BLADE_DEFAULTS,
  /** Every field of a variety of copies of `terrain.grass` at its default but its `model`, frozen
   *  to its lists, read without fetching the grass's code; a `startCullDistance` past the
   *  `endCullDistance` is read as the end, a sharp cut there. */
  grassModelDefaults: GRASS_MODEL_DEFAULTS,
  /** Copies per 100 m² a variety of copies of `terrain.grass` grows at most (its `density`), read
   *  without fetching the grass's code: what a form bounds its field by; a denser one is refused
   *  (`INVALID_GRASS`). */
  grassModelDensityMost: GRASS_MODEL_DENSITY_MOST,
}

/** A terrain `terrain.create` made: a node of the scene, its components hanging under it
 *  (`../modules/terrain/terrain.ts`). */
export type Terrain = TerrainNode
/** Grass `terrain.grass` grew: its node under the terrain, its copies' count and whether it is
 *  still growing, a variety of blades changed live (`setVariety`), the nodes that lay its blades
 *  down (`addPusher`, `removePusher`), its `dispose` (`../modules/terrain/grass/grassCode.ts`).
 *  Its members are the grass's own, read where they are written, its internal end left out. */
export type TerrainGrass = Omit<GrassNode, '_end'>
