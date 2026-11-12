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

/**
 * The global distance field's run-time settings, as `./settingRules.ts` says: the clipmaps that
 * composite every mesh's distance field around the viewer (`../lighting/globalDistanceField.ts`),
 * read by the distance-field occlusion of the sky light and by the volumetric fog's sky visibility,
 * and the atlas the meshes' fields are streamed into (`packages/sdk-browser/src/lighting/distanceField/`).
 * Each is the reference's console variable of that name, with its default; lengths are in the
 * reference's unit, the centimetre, as the sky light's settings are.
 *
 * The clipmaps:
 * - `globalDistanceField` (true): whether the clipmaps are made at all;
 * - `globalDistanceFieldUpdate` (true): whether they are updated; false keeps what they hold;
 * - `globalDistanceFieldClipmaps` (4): how many clipmaps, at most 6;
 * - `globalDistanceFieldViewDistance` (20000): the world's view distance of the field, the
 *   outermost clipmap's extent being it over `globalDistanceFieldClipmapExponent` squared times
 *   (the world setting of the reference, `GlobalDistanceFieldViewDistance`);
 * - `globalDistanceFieldClipmapExponent` (2): the factor between one clipmap's extent and the next;
 * - `globalDistanceFieldResolution` (128): the voxels along a clipmap, rounded up to a whole
 *   number of 4 pages of 7;
 * - `globalDistanceFieldMipFactor` (4): the divider of a clipmap's coarse mip, 1 to 8;
 * - `globalDistanceFieldOccupancyRatio` (0.3): the share of its pages the page atlas expects
 *   filled, 0.1 to 1;
 * - `globalDistanceFieldCacheMostlyStaticSeparately` (true): whether the static meshes composite
 *   into a clipmap of their own, so that a moving mesh recomposites the movable ones alone;
 * - `globalDistanceFieldPartialUpdates` (true): whether a clipmap updates only the pages that moved
 *   or changed;
 * - `globalDistanceFieldStaggeredUpdates` (true): whether the larger clipmaps update less often;
 * - `globalDistanceFieldUpdatesPerFrame` (2): how many clipmaps update each frame, at least 1;
 * - `globalDistanceFieldForceFullUpdate` (false): whether every clipmap is composited whole on
 *   every frame; `globalDistanceFieldForceUpdateOnce` (false): one such frame each time it turns on;
 * - `globalDistanceFieldFastCameraMode` (false): whether the field follows a fast camera, at lower
 *   quality: the clipmaps are centred ahead of the camera by its velocity, one more clipmap is
 *   made, one is updated each frame and the smallest meshes it holds are ten times larger;
 *   `globalDistanceFieldCameraVelocityDecay` (0.7) is the share of that offset kept after a second;
 * - `globalDistanceFieldAverageCulledObjectsPerCell` (512): the objects a cell of the culling grid
 *   is expected to hold, 1 to 8192, which sizes its list;
 * - `globalDistanceFieldRecacheOnStreaming` (true): whether the regions of the placements that
 *   wanted a mip their mesh then took are composited again;
 *   `globalDistanceFieldForceRecacheOnStreaming` (false): whether every update is whole;
 * - `globalDistanceFieldDebugShowStats` (false): whether the image shows, over its upper right, the pages the
 *   field holds (`r.GlobalDistanceField.Debug.ShowStats`);
 * - `globalDistanceFieldStartDistance` (100): the distance along an occlusion cone from which the
 *   global field replaces the meshes' own (`r.AOGlobalDFStartDistance`);
 * - `globalDistanceFieldMinMeshRadius` (20) and `globalDistanceFieldMinMeshRadiusInVoxels` (0.5):
 *   a mesh whose bounding sphere is smaller than the larger of the two is left out of the field.
 *
 * The rays marched through the field (the reflections' scene stage, `../lighting/globalDistanceField.ts`):
 * - `globalDistanceFieldTraceResolution` (252) and `globalDistanceFieldTraceClipmapExtent` (2500):
 *   while a ray is marched through the field, the voxels along a clipmap and the half-extent of the
 *   first clipmap, each next twice the one before, take these in place of `globalDistanceFieldResolution`,
 *   `globalDistanceFieldViewDistance` and `globalDistanceFieldClipmapExponent`;
 * - `globalDistanceFieldTraceViewDistance` (80000; DEVIATION, declared: the reference's is 20000, its far field being a second hardware
 *   trace): the distance the scene is kept to while rays are marched through the field; the clipmaps are `globalDistanceFieldClipmaps` and
 *   one more where the extent of the clipmap after them reaches it, two more where the extent of the second after them does, so a reflected
 *   ray meets what stands far off when the screen does not show it: on long-district's panes a tower off the screen was in no reflection;
 * - `globalDistanceFieldCoveredExpandSurfaceScale` (1) and
 *   `globalDistanceFieldNotCoveredExpandSurfaceScale` (0.6): the scale of the half voxel by which a
 *   marched ray expands the surface it meets, to close surfaces thinner than the gap between two
 *   voxels, in the pages the meshes cover and in those only two-sided meshes reach;
 * - `globalDistanceFieldSimpleCoverageBasedExpand` (false): whether a page only two-sided meshes reach
 *   counts as wholly not covered; false reads the coverage atlas, a coverage for each voxel, where
 *   the ray is in such a page;
 * - `globalDistanceFieldNotCoveredMinStepScale` (4): the scale of the least step of a marched ray in
 *   the pages only two-sided meshes reach;
 * - `globalDistanceFieldDitheredTransparencyStepThreshold` (0.5) and
 *   `globalDistanceFieldDitheredTransparencyTraceThreshold` (0.9): for a ray that is dithered, the
 *   noise under which a surface of the pages only two-sided meshes reach stops it, at each step and
 *   along the whole ray.
 *
 * The meshes' fields, streamed into one brick atlas, the coarsest mip of each always loaded:
 * - `meshDistanceFieldMaxObjectRadius` (100000): a placement whose bounding sphere is larger is left
 *   out of the scene's fields;
 * - `meshDistanceFieldSurfaceBiasExpand` (0.25): the share of a voxel a surface is expanded by
 *   when a distance is taken;
 * - `meshDistanceFieldBrickAtlasSize` (128): the bricks along the two first axes of the atlas, a
 *   power of two (another is taken down to one), which grows in the third; read when the atlas is made;
 * - `meshDistanceFieldBrickAtlasDepth` (32): the bricks the atlas grows to along the third axis
 *   before it drops the finer mips (32 is 256 MiB); the coarsest mips are kept past it;
 * - `meshDistanceFieldUploadKiB` (8192): the data of the finer mips uploaded to the atlas each frame;
 * - `meshDistanceFieldBlockBricks` (16): the bricks an allocation of the atlas holds, a divider of
 *   the atlas's first axis; read when the atlas is made;
 * - `meshDistanceFieldForceMips` (0): 1 to 3 loads that many mips of every mesh whatever the view
 *   (the atlas's space still limits them); 0 follows the view;
 * - `meshDistanceFieldReverseAllocation` (false): whether the mips added in a frame take the atlas's
 *   space in the reverse order;
 * - `runtimeMeshDistanceFields` (false): whether a mesh made at run time, which no compiler gave a
 *   field, gets one built where it is made, on the page's device, by the compiler's own program
 *   (`../lighting/distanceFieldGpu.ts`); the reference builds fields at import only and has no
 *   such mesh, so this is ours and off until a scene asks for it.
 */
export const GLOBAL_DISTANCE_FIELD_RULES = /* @__PURE__ */ (() =>
  rulesOf({
    globalDistanceField: flagSetting('globalDistanceField', true),
    globalDistanceFieldUpdate: flagSetting('globalDistanceFieldUpdate', true),
    globalDistanceFieldClipmaps: integerSetting('globalDistanceFieldClipmaps', 4, [0, 6]),
    globalDistanceFieldViewDistance: positiveSetting('globalDistanceFieldViewDistance', 20000),
    globalDistanceFieldClipmapExponent: numberSetting(
      'globalDistanceFieldClipmapExponent',
      2,
      atLeast(1),
    ),
    globalDistanceFieldResolution: countSetting('globalDistanceFieldResolution', 128, 1),
    globalDistanceFieldMipFactor: integerSetting('globalDistanceFieldMipFactor', 4, [1, 8]),
    globalDistanceFieldOccupancyRatio: numberSetting(
      'globalDistanceFieldOccupancyRatio',
      0.3,
      [0.1, 1],
    ),
    globalDistanceFieldCacheMostlyStaticSeparately: flagSetting(
      'globalDistanceFieldCacheMostlyStaticSeparately',
      true,
    ),
    globalDistanceFieldPartialUpdates: flagSetting('globalDistanceFieldPartialUpdates', true),
    globalDistanceFieldStaggeredUpdates: flagSetting('globalDistanceFieldStaggeredUpdates', true),
    globalDistanceFieldUpdatesPerFrame: countSetting('globalDistanceFieldUpdatesPerFrame', 2, 1),
    globalDistanceFieldForceFullUpdate: flagSetting('globalDistanceFieldForceFullUpdate', false),
    globalDistanceFieldForceUpdateOnce: flagSetting('globalDistanceFieldForceUpdateOnce', false),
    globalDistanceFieldFastCameraMode: flagSetting('globalDistanceFieldFastCameraMode', false),
    globalDistanceFieldCameraVelocityDecay: nonNegativeSetting(
      'globalDistanceFieldCameraVelocityDecay',
      0.7,
    ),
    globalDistanceFieldAverageCulledObjectsPerCell: integerSetting(
      'globalDistanceFieldAverageCulledObjectsPerCell',
      512,
      [1, 8192],
    ),
    globalDistanceFieldRecacheOnStreaming: flagSetting(
      'globalDistanceFieldRecacheOnStreaming',
      true,
    ),
    globalDistanceFieldForceRecacheOnStreaming: flagSetting(
      'globalDistanceFieldForceRecacheOnStreaming',
      false,
    ),
    globalDistanceFieldDebugShowStats: flagSetting('globalDistanceFieldDebugShowStats', false),
    globalDistanceFieldStartDistance: nonNegativeSetting('globalDistanceFieldStartDistance', 100),
    globalDistanceFieldMinMeshRadius: nonNegativeSetting('globalDistanceFieldMinMeshRadius', 20),
    globalDistanceFieldMinMeshRadiusInVoxels: nonNegativeSetting(
      'globalDistanceFieldMinMeshRadiusInVoxels',
      0.5,
    ),
    globalDistanceFieldTraceResolution: countSetting('globalDistanceFieldTraceResolution', 252, 1),
    globalDistanceFieldTraceClipmapExtent: positiveSetting(
      'globalDistanceFieldTraceClipmapExtent',
      2500,
    ),
    globalDistanceFieldTraceViewDistance: positiveSetting(
      'globalDistanceFieldTraceViewDistance',
      80000,
    ),
    globalDistanceFieldCoveredExpandSurfaceScale: nonNegativeSetting(
      'globalDistanceFieldCoveredExpandSurfaceScale',
      1,
    ),
    globalDistanceFieldNotCoveredExpandSurfaceScale: nonNegativeSetting(
      'globalDistanceFieldNotCoveredExpandSurfaceScale',
      0.6,
    ),
    globalDistanceFieldSimpleCoverageBasedExpand: flagSetting(
      'globalDistanceFieldSimpleCoverageBasedExpand',
      false,
    ),
    globalDistanceFieldNotCoveredMinStepScale: nonNegativeSetting(
      'globalDistanceFieldNotCoveredMinStepScale',
      4,
    ),
    globalDistanceFieldDitheredTransparencyStepThreshold: nonNegativeSetting(
      'globalDistanceFieldDitheredTransparencyStepThreshold',
      0.5,
    ),
    globalDistanceFieldDitheredTransparencyTraceThreshold: nonNegativeSetting(
      'globalDistanceFieldDitheredTransparencyTraceThreshold',
      0.9,
    ),
    meshDistanceFieldMaxObjectRadius: nonNegativeSetting(
      'meshDistanceFieldMaxObjectRadius',
      100000,
    ),
    meshDistanceFieldSurfaceBiasExpand: nonNegativeSetting(
      'meshDistanceFieldSurfaceBiasExpand',
      0.25,
    ),
    meshDistanceFieldBrickAtlasSize: countSetting('meshDistanceFieldBrickAtlasSize', 128, 1),
    meshDistanceFieldBrickAtlasDepth: countSetting('meshDistanceFieldBrickAtlasDepth', 32, 1),
    meshDistanceFieldUploadKiB: countSetting('meshDistanceFieldUploadKiB', 8192, 1),
    meshDistanceFieldBlockBricks: countSetting('meshDistanceFieldBlockBricks', 16, 1),
    meshDistanceFieldForceMips: integerSetting('meshDistanceFieldForceMips', 0, [0, 3]),
    meshDistanceFieldReverseAllocation: flagSetting('meshDistanceFieldReverseAllocation', false),
    runtimeMeshDistanceFields: flagSetting('runtimeMeshDistanceFields', false),
  }))()

/** The field of one setting of the global distance field. */
export type GlobalDistanceFieldField = keyof typeof GLOBAL_DISTANCE_FIELD_RULES

/** What a host writes for the global distance field: any of its fields. */
export type GlobalDistanceFieldOptions = SettingOptions<typeof GLOBAL_DISTANCE_FIELD_RULES>

/** The global distance field's settings as resolved. */
export type GlobalDistanceFieldSettings = SettingValues<typeof GLOBAL_DISTANCE_FIELD_RULES>
