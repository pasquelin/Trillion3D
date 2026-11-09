/** The shadow fields of a scene light (`SceneLight`), a directional light's alone; their names, kinds
 *  and defaults are the rules' (`LIGHT_SHADOW_RULES`, `../../contracts/lightShadowOptions.ts`). */
export interface SceneLightShadow {
  /** Directional only: how far from the eye, in metres, its shadow maps are asked to reach, its
   *  classic cascades too (`shadowVirtualEnable` off); 0 none; absent, 400. */
  shadowDistance?: number
  /** Directional only: the near levels its shadows are cut into, a whole number of at least 0, at
   *  most the view's `shadowNearLevels`; absent, 4. */
  shadowCascades?: number
  /** Directional only: how many times the span of the level before each near level takes, at least
   *  1; absent, 3. */
  shadowCascadeExponent?: number
  /** Directional only: the share of its span a near level overlaps into the next, 0 to 1;
   *  absent, 0.1. */
  shadowCascadeTransition?: number
  /** Directional only: whether the cascade of the distance fields follows its near levels, where
   *  the scene has distance fields; absent, it does. */
  distanceFieldShadows?: boolean
  /** Directional only: the distance, in metres, that cascade ends at, scaled by the view's
   *  `distanceFieldDistanceScale`; absent, 512. */
  distanceFieldShadowDistance?: number
  /** Directional only: how far, in metres above 0, a ray of that cascade goes toward the light; absent, 100. */
  distanceFieldShadowTraceDistance?: number
  /** Directional only: the share of a pixel's depth that cascade's ray starts off the surface by, at least 0, over a fixed 2 cm; absent, 0.003. */
  distanceFieldShadowRayStartOffsetDepthScale?: number
  /** Directional only: the share, 0 to 1, of the distance its classic shadow reaches (its cascades', or its distance-field cascade's
   *  where it draws one) over the end of which that shadow fades out to the light unshadowed; absent, 0.1. */
  shadowDistanceFadeoutFraction?: number
}
