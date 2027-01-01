import {
  atLeast,
  countSetting,
  flagSetting,
  integerSetting,
  nonNegativeSetting,
  numberSetting,
  positiveSetting,
  rulesOf,
  type SettingOptions,
  type SettingValues,
} from './settingRules.ts'

/** The largest bounding radius, in centimetres, of what the fields' scene places by default: the
 *  runtime leaves a larger placement out (`meshFieldMaxObjectRadius`), so the compiler builds no
 *  field for a larger HLOD cell (`distanceFieldMaxCellRadius`). */
export const FIELD_MAX_RADIUS = 100000

/**
 * The world field's run-time settings, as `./settingRules.ts` says: the clipmaps that
 * composite every mesh's distance field around the viewer (`../lighting/worldField.ts`),
 * read by the field-sky occlusion of the sky light and by the volumetric fog's sky visibility,
 * and the atlas the meshes' fields are streamed into (`packages/sdk-browser/src/lighting/distanceField/`).
 * Each setting has its default; lengths are in centimetres, as the sky light's settings are.
 *
 * The clipmaps:
 * - `worldField` (true): whether the clipmaps are made at all;
 * - `worldFieldUpdate` (true): whether they are updated; false keeps what they hold;
 * - `worldFieldClipmaps` (4): how many clipmaps, at most 6;
 * - `worldFieldViewDistance` (20000): the world's view distance of the field, the
 *   outermost clipmap's extent being it over `worldFieldClipmapExponent` squared times;
 * - `worldFieldClipmapExponent` (2): the factor between one clipmap's extent and the next;
 * - `worldFieldResolution` (128): the voxels along a clipmap, rounded up to a whole
 *   number of 4 pages of 7;
 * - `worldFieldMipFactor` (4): the divider of a clipmap's coarse mip, 1 to 8;
 * - `worldFieldOccupancyRatio` (0.3): the share of its pages the page atlas expects
 *   filled, 0.1 to 1;
 * - `worldFieldCacheMostlyStaticSeparately` (true): whether the static meshes composite
 *   into a clipmap of their own, so that a moving mesh recomposites the movable ones alone;
 * - `worldFieldPartialUpdates` (true): whether a clipmap updates only the pages that moved
 *   or changed;
 * - `worldFieldStaggeredUpdates` (true): whether the larger clipmaps update less often;
 * - `worldFieldUpdatesPerFrame` (2): how many clipmaps update each frame, at least 1;
 * - `worldFieldForceFullUpdate` (false): whether every clipmap is composited whole on
 *   every frame; `worldFieldForceUpdateOnce` (false): one such frame each time it turns on;
 * - `worldFieldFastCameraMode` (false): whether the field follows a fast camera, at lower
 *   quality: the clipmaps are centred ahead of the camera by its velocity, one more clipmap is
 *   made, one is updated each frame and the smallest meshes it holds are ten times larger;
 *   `worldFieldCameraVelocityDecay` (0.7) is the share of that offset kept after a second;
 * - `worldFieldAverageCulledObjectsPerCell` (512): the objects a cell of the culling grid
 *   is expected to hold, 1 to 8192, which sizes its list;
 * - `worldFieldRecacheOnStreaming` (true): whether the regions of the placements that
 *   wanted a mip their mesh then took are composited again;
 *   `worldFieldForceRecacheOnStreaming` (false): whether every update is whole;
 * - `worldFieldDebugShowStats` (false): whether the image shows, over its upper right, the pages the
 * field holds;
 * - `worldFieldStartDistance` (100): the distance along an occlusion cone from which the
 * global field replaces the meshes' own;
 * - `worldFieldMinMeshRadius` (20) and `worldFieldMinMeshRadiusInVoxels` (0.5):
 *   a mesh whose bounding sphere is smaller than the larger of the two is left out of the field.
 *
 * The rays marched through the field (the reflections' scene stage, `../lighting/worldField.ts`):
 * - `worldFieldTraceResolution` (252) and `worldFieldTraceClipmapExtent` (2500):
 *   while a ray is marched through the field, the voxels along a clipmap and the half-extent of the
 *   first clipmap, each next twice the one before, take these in place of `worldFieldResolution`,
 *   `worldFieldViewDistance` and `worldFieldClipmapExponent`;
 * - `worldFieldTraceViewDistance` (80000): the distance the scene is kept to while rays are marched through the field; the clipmaps are `worldFieldClipmaps` and
 *   one more where the extent of the clipmap after them reaches it, two more where the extent of the second after them does, so a reflected
 *   ray meets what stands far off when the screen does not show it: on long-district's panes a tower off the screen was in no reflection;
 * - `worldFieldCoveredExpandSurfaceScale` (1) and
 *   `worldFieldNotCoveredExpandSurfaceScale` (0.6): the scale of the half voxel by which a
 *   marched ray expands the surface it meets, to close surfaces thinner than the gap between two
 *   voxels, in the pages the meshes cover and in those only two-sided meshes reach;
 * - `worldFieldSimpleCoverageBasedExpand` (false): whether a page only two-sided meshes reach
 *   counts as wholly not covered; false reads the coverage atlas, a coverage for each voxel, where
 *   the ray is in such a page;
 * - `worldFieldNotCoveredMinStepScale` (4): the scale of the least step of a marched ray in
 *   the pages only two-sided meshes reach;
 * - `worldFieldDitheredTransparencyStepThreshold` (0.5) and
 *   `worldFieldDitheredTransparencyTraceThreshold` (0.9): for a ray that is dithered, the
 *   noise under which a surface of the pages only two-sided meshes reach stops it, at each step and
 *   along the whole ray.
 *
 * The meshes' fields, streamed into one brick atlas, the coarsest mip of each always loaded:
 * - `meshFieldMaxObjectRadius` (100000): a placement whose bounding sphere is larger is left
 *   out of the scene's fields;
 * - `meshFieldSurfaceBiasExpand` (0.25): the share of a voxel a surface is expanded by
 *   when a distance is taken;
 * - `meshFieldBrickAtlasSize` (128): the bricks along the two first axes of the atlas, a
 *   power of two (another is taken down to one), which grows in the third; read when the atlas is made;
 * - `meshFieldBrickAtlasDepth` (32): the bricks the atlas grows to along the third axis
 *   before it drops the finer mips (32 is 256 MiB); the coarsest mips are kept past it;
 * - `meshFieldUploadKiB` (8192): the data of the finer mips uploaded to the atlas each frame;
 * - `meshFieldBlockBricks` (16): the bricks an allocation of the atlas holds, a divider of
 *   the atlas's first axis; read when the atlas is made;
 * - `meshFieldForceMips` (0): 1 to 3 loads that many mips of every mesh whatever the view
 *   (the atlas's space still limits them); 0 follows the view;
 * - `meshFieldReverseAllocation` (false): whether the mips added in a frame take the atlas's
 *   space in the reverse order;
 * - `runtimeMeshFields` (true): whether a mesh made at run time, which no compiler gave a
 *   field, gets one built where it is made, on the page's device, by the compiler's own program
 *   (`../lighting/distanceFieldGpu.ts`), wherever a pass traces the scene (`viewProbeSceneTraces`):
 *   a world made by code is reflected and lit by the scene's traces as a compiled one, where with
 *   none the rays the screen could not answer met nothing — the black wedges of a mirror before a
 *   wall made by code; false opts out. The compiler builds fields at import only and a world has no such
 *   mesh, so this is ours.
 */
export const WORLD_FIELD_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    /** Whether the world field is made from the meshes' distance fields; true by default.
     *  @defaultValue true */
    worldField: flagSetting('worldField', true),
    /** Whether the clipmaps are updated; false keeps what they hold. true by default. @defaultValue
     *  true */
    worldFieldUpdate: flagSetting('worldFieldUpdate', true),
    /** How many clipmaps, 0 to 6; 4 by default. Takes a whole number from 0 to 6. @defaultValue
     *  4 */
    worldFieldClipmaps: integerSetting('worldFieldClipmaps', 4, [0, 6]),
    /** The view distance of the field in centimetres; the outermost clipmap is this over the
     *  exponent squared. Takes a finite number above 0. @defaultValue 20000 */
    worldFieldViewDistance: positiveSetting('worldFieldViewDistance', 20000),
    /** The factor between one clipmap's extent and the next, at least 1; 2 by default. Takes a
     *  number of at least 1. @defaultValue 2 */
    worldFieldClipmapExponent: numberSetting('worldFieldClipmapExponent', 2, atLeast(1)),
    /** The voxels along a clipmap, rounded up to whole groups of 4 pages of 7; 128 by default.
     *  Takes a whole number of at least 1. @defaultValue 128 */
    worldFieldResolution: countSetting('worldFieldResolution', 128, 1),
    /** The divider of a clipmap's coarse mip, 1 to 8; 4 by default. Takes a whole number from 1 to
     *  8. @defaultValue 4 */
    worldFieldMipFactor: integerSetting('worldFieldMipFactor', 4, [1, 8]),
    /** The share of its pages the page atlas expects filled, 0.1 to 1; 0.3 by default. Takes a
     *  number from 0.1 to 1. @defaultValue 0.3 */
    worldFieldOccupancyRatio: numberSetting('worldFieldOccupancyRatio', 0.3, [0.1, 1]),
    /** Whether the static meshes are composited into a clipmap of their own, so a moving mesh
     *  recomposites the movable ones alone; true by default. @defaultValue true */
    worldFieldCacheMostlyStaticSeparately: flagSetting(
      'worldFieldCacheMostlyStaticSeparately',
      true,
    ),
    /** Whether a clipmap updates only the pages that moved or changed; true by default.
     *  @defaultValue true */
    worldFieldPartialUpdates: flagSetting('worldFieldPartialUpdates', true),
    /** Whether the larger clipmaps update less often; true by default. @defaultValue true */
    worldFieldStaggeredUpdates: flagSetting('worldFieldStaggeredUpdates', true),
    /** How many clipmaps update each frame, at least 1; 2 by default. Takes a whole number of at
     *  least 1. @defaultValue 2 */
    worldFieldUpdatesPerFrame: countSetting('worldFieldUpdatesPerFrame', 2, 1),
    /** Whether every clipmap is composited whole on every frame; false by default. @defaultValue
     *  false */
    worldFieldForceFullUpdate: flagSetting('worldFieldForceFullUpdate', false),
    /** One whole composition of every clipmap each time this turns on; false by default.
     *  @defaultValue false */
    worldFieldForceUpdateOnce: flagSetting('worldFieldForceUpdateOnce', false),
    /** Whether the field follows a fast camera at lower quality: clipmaps centred ahead of the
     *  camera, one more clipmap, one updated a frame, larger smallest meshes; false by default.
     *  @defaultValue false */
    worldFieldFastCameraMode: flagSetting('worldFieldFastCameraMode', false),
    /** The share of the camera's velocity offset kept after a second in the fast camera mode; 0.7
     *  by default. Takes a finite number of at least 0. @defaultValue 0.7 */
    worldFieldCameraVelocityDecay: nonNegativeSetting('worldFieldCameraVelocityDecay', 0.7),
    /** The objects a cell of the culling grid is expected to hold, 1 to 8192, which sizes its list;
     *  512 by default. Takes a whole number from 1 to 8192. @defaultValue 512 */
    worldFieldAverageCulledObjectsPerCell: integerSetting(
      'worldFieldAverageCulledObjectsPerCell',
      512,
      [1, 8192],
    ),
    /** Whether the regions of the placements that wanted a mip their mesh then took are composited
     *  again; true by default. @defaultValue true */
    worldFieldRecacheOnStreaming: flagSetting('worldFieldRecacheOnStreaming', true),
    /** Whether every update of the world field is whole; false by default. @defaultValue false */
    worldFieldForceRecacheOnStreaming: flagSetting('worldFieldForceRecacheOnStreaming', false),
    /** Whether the image shows, over its upper right, the pages of the global field: the most the
     *  atlas holds, those allocated and free, those of the clipmaps combined, the ones among them
     *  with no surface in them and the ones composited this image; false by default. @defaultValue
     *  false */
    worldFieldDebugShowStats: flagSetting('worldFieldDebugShowStats', false),
    /** The distance along an occlusion cone from which the global field replaces the meshes' own,
     *  in centimetres; 100 by default. Takes a finite number of at least 0. @defaultValue 100 */
    worldFieldStartDistance: nonNegativeSetting('worldFieldStartDistance', 100),
    /** A mesh whose bounding sphere is smaller (centimetres) is left out of the field, unless the
     *  voxel rule below is larger; 20 by default. Takes a finite number of at least 0.
     *  @defaultValue 20 */
    worldFieldMinMeshRadius: nonNegativeSetting('worldFieldMinMeshRadius', 20),
    /** The same in voxels of the clipmap; 0.5 by default. Takes a finite number of at least 0.
     *  @defaultValue 0.5 */
    worldFieldMinMeshRadiusInVoxels: nonNegativeSetting('worldFieldMinMeshRadiusInVoxels', 0.5),
    /** The voxels along a clipmap while the reflections march rays through the field, rounded up to
     *  whole groups of 4 pages of 7 (252 by default); the field takes it in place of
     *  worldFieldResolution then. Takes a whole number of at least 1. @defaultValue 252 */
    worldFieldTraceResolution: countSetting('worldFieldTraceResolution', 252, 1),
    /** The half-extent in centimetres of the first clipmap while rays are marched through the field
     *  (2500 by default); each next clipmap is twice the one before, the field taking it and that
     *  factor in place of worldFieldViewDistance and worldFieldClipmapExponent. Takes a finite
     *  number above 0. @defaultValue 2500 */
    worldFieldTraceClipmapExtent: positiveSetting('worldFieldTraceClipmapExtent', 2500),
    /** The distance in centimetres the scene is kept to while rays are marched through the field
     *  (80000 by default). Takes a finite number above 0. @defaultValue 80000 */
    worldFieldTraceViewDistance: positiveSetting('worldFieldTraceViewDistance', 80000),
    /** The scale of the half voxel by which a marched ray expands the surface it meets, in the
     *  pages the meshes cover, to close surfaces thinner than the gap between two voxels (1 by
     *  default). Takes a finite number of at least 0. @defaultValue 1 */
    worldFieldCoveredExpandSurfaceScale: nonNegativeSetting(
      'worldFieldCoveredExpandSurfaceScale',
      1,
    ),
    /** The same scale in the pages only two-sided meshes reach, foliage and thin cloth (0.6 by
     *  default). Takes a finite number of at least 0. @defaultValue 0.6 */
    worldFieldNotCoveredExpandSurfaceScale: nonNegativeSetting(
      'worldFieldNotCoveredExpandSurfaceScale',
      0.6,
    ),
    /** Whether a page only two-sided meshes reach counts as wholly not covered by a marched ray
     *  (false by default). @defaultValue false */
    worldFieldSimpleCoverageBasedExpand: flagSetting('worldFieldSimpleCoverageBasedExpand', false),
    /** The scale of the least step of a marched ray in the pages only two-sided meshes reach (4 by
     *  default); a larger one costs less. Takes a finite number of at least 0. @defaultValue 4 */
    worldFieldNotCoveredMinStepScale: nonNegativeSetting('worldFieldNotCoveredMinStepScale', 4),
    /** For a dithered ray: the noise, at each step, under which a surface of the pages only
     *  two-sided meshes reach stops it (0.5 by default). Takes a finite number of at least 0.
     *  @defaultValue 0.5 */
    worldFieldDitheredTransparencyStepThreshold: nonNegativeSetting(
      'worldFieldDitheredTransparencyStepThreshold',
      0.5,
    ),
    /** For a dithered ray: the noise, along the whole ray, under which such a surface stops it (0.9
     *  by default); under 1 it lets some rays through. Takes a finite number of at least 0.
     *  @defaultValue 0.9 */
    worldFieldDitheredTransparencyTraceThreshold: nonNegativeSetting(
      'worldFieldDitheredTransparencyTraceThreshold',
      0.9,
    ),
    /** A placement whose bounding sphere is larger (centimetres) is left out of the scene's fields;
     *  100000 by default. Takes a finite number of at least 0. @defaultValue 100000 */
    meshFieldMaxObjectRadius: nonNegativeSetting('meshFieldMaxObjectRadius', FIELD_MAX_RADIUS),
    /** The share of a voxel a mesh's surface is expanded by when a distance is taken; 0.25 by
     *  default. Takes a finite number of at least 0. @defaultValue 0.25 */
    meshFieldSurfaceBiasExpand: nonNegativeSetting('meshFieldSurfaceBiasExpand', 0.25),
    /** The bricks along the first two axes of the brick atlas, a power of two; 128 by default.
     *  Takes a whole number of at least 1. @defaultValue 128 */
    meshFieldBrickAtlasSize: countSetting('meshFieldBrickAtlasSize', 128, 1),
    /** The bricks the atlas grows to along its third axis before it drops the finer mips; 32 by
     *  default (256 MiB). Takes a whole number of at least 1. @defaultValue 32 */
    meshFieldBrickAtlasDepth: countSetting('meshFieldBrickAtlasDepth', 32, 1),
    /** The KiB of finer mips uploaded to the atlas each frame; 8192 by default. Takes a whole
     *  number of at least 1. @defaultValue 8192 */
    meshFieldUploadKiB: countSetting('meshFieldUploadKiB', 8192, 1),
    /** The bricks an allocation of the atlas holds; 16 by default. Takes a whole number of at least
     *  1. @defaultValue 16 */
    meshFieldBlockBricks: countSetting('meshFieldBlockBricks', 16, 1),
    /** 1 to 3 loads that many mips of every mesh whatever the view; 0, the default, follows the
     *  view. Takes a whole number from 0 to 3. @defaultValue 0 */
    meshFieldForceMips: integerSetting('meshFieldForceMips', 0, [0, 3]),
    /** Whether the mips added in a frame take the atlas's space in the reverse order; false by
     *  default. @defaultValue false */
    meshFieldReverseAllocation: flagSetting('meshFieldReverseAllocation', false),
    /** Whether a mesh made at run time, which no compiler gave a distance field, gets one built on
     *  the page's GPU, by the compiler's own program, where a pass traces the scene
     *  (viewProbeSceneTraces on): the rays marched through the field meet it once its build ends, a
     *  chunk an image within the share of the frame the render scale leaves free. @defaultValue
     *  true */
    runtimeMeshFields: flagSetting('runtimeMeshFields', true),
  }))()

/** The field of one setting of the world field. */
export type WorldFieldField = keyof typeof WORLD_FIELD_RULES

/** What a host writes for the world field: any of its fields. */
export type WorldFieldOptions = SettingOptions<typeof WORLD_FIELD_RULES>

/** The world field's settings as resolved. */
export type WorldFieldSettings = SettingValues<typeof WORLD_FIELD_RULES>
