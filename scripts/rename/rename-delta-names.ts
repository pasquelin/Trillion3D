// The names the delta of the public names (`rename-report.ts`) holds beside those the tree and the
// load-time table give: the names the engine only writes, the SDK facade's exports the rename
// changed, and the section each table of `RENAMED_NAMES` is written under.

/** The names the engine only writes (a metric, an event's field), old -> new: nothing translates
 *  them at load, as `RENAMED_NAMES` does what a page sends or a file holds. */
export const OUTPUT_ONLY: Readonly<Record<string, string>> = {
  blocking: 'stops',
  reflectionCaptured: 'cubeCaptured',
  shadowVsm: 'shadowPagedMap',
  shadowVsmFreePages: 'shadowPagedMapFreePages',
  shadowVsmInvalidationMs: 'shadowPagedMapInvalidationMs',
  shadowVsmLights: 'shadowPagedMapLights',
  shadowVsmLodBias: 'shadowPagedMapLodBias',
  shadowVsmMaps: 'shadowPagedMapCount',
  shadowVsmMarkingMs: 'shadowPagedMapMarkingMs',
  shadowVsmOverflowFlags: 'shadowPagedMapOverflowFlags',
  shadowVsmPageManagementMs: 'shadowPagedMapPageManagementMs',
  shadowVsmPagesAllocated: 'shadowPagedMapPagesAllocated',
  shadowVsmPagesCached: 'shadowPagedMapPagesCached',
  shadowVsmPagesEmpty: 'shadowPagedMapPagesEmpty',
  shadowVsmPagesRendered: 'shadowPagedMapPagesRendered',
  shadowVsmPagesRequested: 'shadowPagedMapPagesRequested',
  shadowVsmPagesWpoConsidered: 'shadowPagedMapPagesWpoConsidered',
  shadowVsmProjectionMs: 'shadowPagedMapProjectionMs',
  shadowVsmProjectionPasses: 'shadowPagedMapProjectionPasses',
  shadowVsmRenderMs: 'shadowPagedMapRenderMs',
  shadowVsmRootsBoxed: 'shadowPagedMapRootsBoxed',
  shadowVsmRootsNoted: 'shadowPagedMapRootsNoted',
}

/** The SDK facade's exports the rename changed that the map's `public` does not name: a tree before
 *  the rename shows them (`exportedNames`), a renamed one no longer does. */
export const SDK_EXPORTS: Readonly<Record<string, string>> = {
  CINE_CAMERA_SCHEMA: 'FILM_CAMERA_SCHEMA',
  CineCameraOptions: 'FilmCameraOptions',
  CustomDepthStencilWriteMask: 'MarkedDepthStencilWriteMask',
  DEFAULT_TRANSLUCENCY_LIGHTING: 'DEFAULT_LIT_FROM',
  GraphBlendSpace: 'GraphBlendGrid',
  HETEROGENEOUS_VOLUME_GRID_VIEWS: 'DENSITY_VOLUME_GRID_VIEWS',
  HeterogeneousVolumeGridView: 'DensityVolumeGridView',
  importedTranslucencyLighting: 'importedLitFrom',
  LightingChannels: 'LightGroups',
  LocalFogVolume: 'FogSphere',
  LocalFogVolumeSettings: 'FogSphereSettings',
  Pawn: 'Avatar',
  PawnCameraControls: 'AvatarCameraControls',
  PawnInput: 'AvatarInput',
  PawnTarget: 'AvatarTarget',
  ReferenceMode: 'ExactMode',
  ReflectionCapture: 'CubeCapture',
  ReflectionCaptureSettings: 'CubeCaptureSettings',
  ReflectionCaptureShape: 'CubeCaptureShape',
  SPRING_ARM_SCHEMA: 'ARM_CAMERA_SCHEMA',
  translucencyLighting: 'litFrom',
  TranslucencyLighting: 'LitFrom',
  VIRTUAL_SHADOW_MAP_VIEWS: 'PAGED_SHADOW_MAP_VIEWS',
  WorldPartition: 'WorldGrid',
}

/** The section each table of `RENAMED_NAMES` is written under; its `key` table is split apart, a
 *  setting key where a family's rules name it, an object field elsewhere. */
export const TABLE_KINDS: Readonly<Record<string, string>> = {
  family: 'setting family',
  module: 'module',
  diagnosticMode: 'diagnostic mode',
  materialDomain: 'material kind and graph domain',
  sceneTexture: 'scene texture',
  collisionProfile: 'collision profile',
  collisionChannel: 'collision channel',
  collisionEnabled: 'collision enabled',
  collisionResponse: 'collision response',
  collisionField: 'collision field',
  queryField: 'query field',
  overlapMode: 'overlap mode',
}
