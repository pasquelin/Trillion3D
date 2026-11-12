import {
  INT32_MAX,
  countSetting as count,
  flagSetting as flag,
  integerSetting as integer,
  nonNegativeSetting as nonNegative,
  numberSetting as number,
  positiveSetting as positive,
  rulesOf,
} from './settingRules.ts'

/**
 * THE VIEW'S SETTINGS OF A SUN'S FAR SHADOWS (`shadowOptions.ts` lists them with the others): how
 * the distance-field cascade is laid and its meshes listed, each with the reference's default. No
 * far level is drawn, so the view counts none. The quality levels write none of them; the row
 * that turns the cascade off on the two coarser levels is `shadowFarField`'s (`shadowOptions.ts`). A
 * light's own settings of the same shadows are `lightShadowOptions.ts`'.
 *
 * A sun's shadow maps draw every cluster at any distance, and every mesh the engine draws is made of
 * clusters, so no distance-field shadow is traced on the view: the cascade shapes the edge of the
 * far-shadow test (`sunCascades.ts`), and the settings of its tiles, rays and lists below are those of
 * the lists the surface cache's cards trace the suns through (`lighting/surfaceCache/lighting/meshShadow.ts`).
 *
 * - `distanceFieldDistanceScale` (1, from 0.0001 to 10 000): the factor on every light's
 *   `distanceFieldShadowDistance`;
 * - `distanceFieldShadowing` (on): whether a sun's distance-field cascade is allowed at all, the master switch of the feature (`r.DistanceFieldShadowing`,
 *   `DistanceFieldShadowing.cpp:36-41`); off, no cascade is laid, whatever the quality and the light say;
 * - `distanceFieldShadowQuality` (3, from 0 to 3): the steps of a ray, 0 none (no cascade laid),
 *   1 twenty, 2 thirty-two, 3 sixty-four; `distanceFieldShadowTileSize` (2 metres): the side, on
 *   the plane across the light, of the tiles the meshes are listed in;
 *   `distanceFieldShadowTwoSidedBias` (1): the factor on the distance a two-sided mesh's surface
 *   is expanded by, where its field is traced; `distanceFieldShadowObjectsPerTile` (128, at least
 *   1): the meshes a tile has room for on average, the lists' room being that times the tiles;
 * - `distanceFieldShadowCompactTiles` (on): whether the tiles' lists lie one after the other in
 *   the room (a start offset a tile), or, off, each tile has a place of its own, the room over the
 *   tiles — a tile past its place loses meshes;
 * - `distanceFieldShadowSnapResolution` (2048, at least 32): the texels across the shadow
 *   space, less 4 on each side, whose grid the space's origin is snapped to (4 texels a step), so
 *   that the tile grid moves in steps with the camera.
 *
 * The cascade is traced on the view only while the shadows are classic (`shadowVirtualEnable` off): the pass is the reference's, a ray from each pixel
 * toward the sun through the meshes listed by tile, at half the image's size and upsampled with the depth as the weight, laid into the sun's mask by the minimum.
 * - `distanceFieldShadowFullResolution` (off): whether the cascade is traced at the image's size, else at half of it (`r.DFFullResolution`);
 * - `distanceFieldFarTransitionScale` (1, from 0 to 1): the factor on the length of the cascade's far fade (`r.DFFarTransitionScale`);
 * The distance a ray goes toward the sun and the share of a pixel's depth it starts off the surface by are the light's own (`lightShadowOptions.ts`).
 */
export const SUN_SHADOW_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Factor from 0.0001 to 10000 on the distanceFieldShadowDistance of every directional light:
     *  below 1 shortens the distance-field cascade, above 1 lengthens it. Takes a number from
     *  0.0001 to 10000. @defaultValue 1 */
    distanceFieldDistanceScale: number('distanceFieldDistanceScale', 1, [0.0001, 10000]),
    /** Whether a sun may have a distance-field shadow cascade at all (true, the default): the
     *  master switch of the feature. @defaultValue true */
    distanceFieldShadowing: flag('distanceFieldShadowing', true),
    /** The steps of a ray traced through the distance fields of the meshes: 0 lays no cascade, 1
     *  twenty, 2 thirty-two, 3 (the default) sixty-four. Takes a whole number from 0 to 3.
     *  @defaultValue 3 */
    distanceFieldShadowQuality: integer('distanceFieldShadowQuality', 3, [0, 3]),
    /** The side, in meters, of the tiles across the light the meshes the surface cache's cards
     *  trace the suns through are listed in, above 0, 2 by default: smaller tiles list fewer meshes
     *  each and more tiles. Takes a finite number of metres above 0. @defaultValue 2 */
    distanceFieldShadowTileSize: positive(
      'distanceFieldShadowTileSize',
      2,
      'a finite number of metres above 0',
    ),
    /** The factor on the distance a two-sided mesh's surface is expanded by where its distance
     *  field is traced for the cards, 1 by default; it makes the shadows of leaves and cloth match
     *  the shadow maps'. Takes a finite number of at least 0. @defaultValue 1 */
    distanceFieldShadowTwoSidedBias: nonNegative('distanceFieldShadowTwoSidedBias', 1),
    /** The meshes a tile of those lists has room for on average, 128 by default, at least 1: the
     *  room of the lists is that number times the tiles; a tile past it loses meshes (its shadow
     *  flickers), a larger number spends memory. Takes a whole number of at least 1. @defaultValue
     *  128 */
    distanceFieldShadowObjectsPerTile: count('distanceFieldShadowObjectsPerTile', 128, 1),
    /** Whether the tiles' lists lie one after the other in the room, a tile taking only what it
     *  holds (true, the default), or each tile has a place of its own, the room over the tiles, and
     *  a tile past its place loses meshes (false). @defaultValue true */
    distanceFieldShadowCompactTiles: flag('distanceFieldShadowCompactTiles', true),
    /** The texels, at least 32 and 2048 by default, across the shadow space of those lists whose
     *  grid its origin is snapped to (4 texels a step, 4 texels off each side): the tile grid then
     *  moves in steps with the camera. Takes a whole number from 32 to 2147483647. @defaultValue
     *  2048 */
    distanceFieldShadowSnapResolution: integer('distanceFieldShadowSnapResolution', 2048, [
      32,
      INT32_MAX,
    ]),
    /** Whether the sun's distance-field cascade is traced at the image's size (true) or at half of
     *  it and upsampled with the depth as the weight (false, the default). @defaultValue false */
    distanceFieldShadowFullResolution: flag('distanceFieldShadowFullResolution', false),
    /** Factor from 0 to 1 on the length of the far fade of the sun's distance-field cascade: 1 (the
     *  default) fades it over the same share of its length as the other cascades, 0 cuts it off
     *  sharply at its far end. Takes a number from 0 to 1. @defaultValue 1 */
    distanceFieldFarTransitionScale: number('distanceFieldFarTransitionScale', 1, [0, 1]),
  }))()
