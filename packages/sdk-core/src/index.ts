export * from './contracts/index.ts'
export * from './bounce/contracts.ts'
export * from './modules/descriptor.ts'
export * from './modules/manager.ts'
export * from './bounce/cascades.ts'
export type * from './namedTypes.ts'
export {
  DEPTH_LAYER_BIAS_UNITS,
  MAX_DEPTH_LAYER,
  TRANSPARENT_DEPTH_LAYER,
  depthLayerUnits,
} from './lod/depthLayer.ts'
export {
  MANIFEST_BINARY_MAGIC,
  MANIFEST_BINARY_VERSION,
  PREVIEW_BASE,
  TEXTURE_PREVIEW_VERSION,
} from './contracts/writtenFormats.ts'
export {
  previewFirstLevel,
  previewIsWhole,
  previewLastLevel,
  previewLevelSize,
  blocksAcross,
  levelBlockBytes,
  previewBlockBytes,
} from './texture/previewLevels.ts'
export { assertManifestBinary } from './manifest/binaryTypes.ts'
export { decodeManifestBinary } from './manifest/binaryDecode.ts'
export { readPagedManifest } from './manifest/paged.ts'
export { textureLevelFormat, textureLevelUrl, type TextureLevelFormat } from './texture/levelUrl.ts'
export { GEOMETRY_PAGE_CODEC } from './manifest/binaryFormat.ts'
export {
  PREVIEW_ATLAS_COLOR,
  PREVIEW_ATLAS_HDR,
  PREVIEW_ATLAS_DATA,
  PREVIEW_ATLAS_NAMES,
  PREVIEW_BLOCK_BYTES,
  PREVIEW_BLOCK_FORMATS,
  PREVIEW_BLOCK_SIDE,
  PREVIEW_LAYOUT_NAMES,
  PREVIEW_STORED_FORMAT,
  type TextureBlockFormat,
  type TextureLayout,
} from './texture/previewFormat.ts'
export { GEOMETRY_PAGE_FORMAT_VERSION } from './page/format.ts'

export type {
  ManifestBinaryDescriptor,
  SlimClusterManifest,
  SlimPrimitive,
  SlimPrimitiveBinary,
} from './manifest/binaryTypes.ts'
export * from './diagnostic/views.ts'
export type { MeshEdges, MeshEdgesOptions } from './diagnostic/meshEdges.ts'
export { dagWarningsDiagnostic } from './contracts/dagWarnings.ts'
export { LOD_QUALITY, lodQuality } from './lod/policy.ts'
export type { LodQualityId } from './lod/policy.ts'
export { frameStatistics, summarize } from './diagnostic/frameStatistics.ts'
export type {
  FrameBound,
  FrameExplained,
  FrameWindow,
  GpuStageTime,
  GpuTimeWindow,
  TimeHandle,
  TimeImage,
  TimeOptions,
  TimeStat,
  TimeWindow,
} from './diagnostic/frameTime.ts'
export * from './runtime/stageProfile.ts'
export type { RenderSettingSource } from './runtime/renderSettings.ts'
// The world and the objects it hands out are joined: no own property, their members read by name.
export type { JoinedObject } from './runtime/joined.ts'
export type { KnownName } from './runtime/byName.ts'
export type { FieldInput, FieldName, FieldOwner, FieldValue } from './world/fields/fieldTypes.ts'
export {
  PAGE_INTEGRATION_FAILURES,
  PAGE_INTEGRATION_PROTOCOL,
  PAGE_SLICE_STRIDE,
  PAGE_SPEC_STRIDE,
  SLICE_OFFSET_WORDS,
  SLICE_PAGE_INDEX,
  SLICE_WORDS,
  SPEC_PAGE_INDEX,
  SPEC_STREAM_OFFSET,
  SPEC_TRIANGLES,
} from './page/integrationContracts.ts'
export type {
  PageIntegrationAnswer,
  PageIntegrationDone,
  PageIntegrationFailed,
  PageIntegrationFailureCode,
  PageIntegrationRequest,
} from './page/integrationContracts.ts'
export {
  createPageIntegrationPlan,
  planPageIntegration,
  sortPages,
} from './page/integrationPlan.ts'
export type { PageIntegrationPlan } from './page/integrationPlan.ts'
export {
  clusterErrorPixels,
  clusterErrorAtDepth,
  screenErrorBound,
} from './lod/screenErrorBound.ts'
export { maxStretch } from '../../math/src/projection/projectionOracles.ts'
export { matrixWindingCw } from '../../math/src/matrix/orientation.ts'
export * from '../../math/src/index.ts'
export { NODE_AUTO_UPDATE } from './world/transform/nodeFlags.ts'
export {
  addTransformNode,
  createTransformTree,
  setNodePosition,
  setNodeQuaternion,
  setNodeScale,
  type TransformTree,
} from './world/transform/transformTree.ts'
export {
  removeTransformNode,
  reparentTransformNode,
  setNodeAutoUpdate,
  setNodeLocalMatrix,
} from './scene/core/nodeEdits.ts'
export {
  markNodeWorldNeedsUpdate,
  updateNodeMatrixWorld,
  updateNodeWorldMatrix,
} from './world/transform/update.ts'
export {
  nodeWorldDirection,
  nodeWorldPosition,
  nodeWorldQuaternion,
} from './world/transform/read.ts'
export { lookAtNode } from './world/transform/lookAt.ts'
export { SceneNode } from './scene/core/node.ts'
export { type SceneNodeOptions, SCENE_MODEL_VERSION } from './scene/core/nodeContracts.ts'

export type { SceneState } from './scene/core/nodeContracts.ts'
export { SceneRoot, createSceneRoot } from './scene/core/root.ts'
export type { AlphaMode, LinearRgb, Material, Side } from './contracts/material.ts'
export type { SoftBodyType } from './physics/index.ts'
export type { Texture, TextureFilter, WrapMode } from './texture/contract.ts'
/** How a texture record's numbers are read, the word its `colorSpace` holds. */
export type { ColorSpace, Filter, Wrap } from './world/constants/index.ts'
export * from './scene/core/tableSurfaces.ts'
export type { TablePage, TableSlot } from './scene/core/tablePages.ts'
export { compareImages } from './diagnostic/compareImages.ts'

/** The pending operation must support abort through its owner (RAF, readback, etc.). */
export { createJob } from './runtime/jobs/jobs.ts'
export type { JobStatus, JobProgress, JobSnapshot } from './runtime/jobs/jobs.ts'
export { createSafetyPolicy } from './runtime/safety/safety.ts'
export type {
  CapabilityTier,
  SafetyDecision,
  MeasuredCosts,
  SafetyConfig,
} from './runtime/safety/safety.ts'
export { userNotice } from './runtime/events.ts'
export type { RuntimeEvent, UserNotice } from './runtime/events.ts'
export {
  ATMOSPHERE_SUN_INDICES,
  LIGHT_SETTINGS,
  MAX_SHADOW_SLICES,
  POINT_FACES,
  SCENE_LIGHT_FLOATS,
  SCENE_LIGHT_HEADER_FLOATS,
  LIGHT_KIND,
  SCENE_LIGHT_VERSION,
} from './scene/light/contracts.ts'
export { cloneSceneLight } from './scene/light/clone.ts'
export { DEFAULT_LIGHT_UNITS, LIGHT_UNITS } from './scene/light/lightUnits.ts'
export type { LightUnits } from './scene/light/lightUnits.ts'
export {
  SCENE_ENVIRONMENT_FLOATS,
  TONE_MAPPING_RANK,
  addHemisphereIrradiance,
  addIrradianceCoefficients,
  addUniformIrradiance,
  emptyIrradiance,
} from './scene/core/environment.ts'
export type { SceneToneMapping, SceneEnvironment } from './scene/core/environment.ts'
export type {
  SceneExponentialFog,
  SceneFog,
  SceneFogDirectional,
  SceneHeightFog,
  SceneLinearFog,
} from './scene/core/fog.ts'
export type { SceneFogCubemap } from './scene/core/fogCubemap.ts'
export type { SceneSecondLayer } from './scene/core/fogSecond.ts'
export type { SceneSkyLightScattering } from './scene/core/fogHeight.ts'
export type { SceneFogScreenSpaceScattering } from './scene/core/fogScreenSpace.ts'
export type { SceneVolumetricFog } from './scene/core/fogVolumetric.ts'
/** The displacement a surface record carries: a signature of the scene's tables names it. */
export type { DisplacementWire, TemporalAntialiasingLevel } from './contracts/materialAbi.ts'
export type {
  ResolvedAtmosphere,
  SceneAtmosphere,
  SceneOzoneLayer,
} from './scene/core/atmosphere.ts'
export type { SceneExposure } from './contracts/exposureOptions.ts'
/** The distances an object is drawn at: a draw source holds them, an object's settings name them. */
export type { DrawDistanceSettings } from './contracts/objectOptions.ts'
export type { AtmosphereSunIndex, SceneLight, SceneLightingView } from './scene/light/contracts.ts'
export type { LightingCapabilities } from './scene/light/capabilities.ts'
export { validateSceneLight } from './scene/light/validate.ts'
export type { BasicLightEntry } from './scene/light/simpleLights.ts'
export { validateSceneEnvironment } from './scene/core/environment.ts'
export { LIGHT_FIELD } from './scene/light/fields.ts'
export type { RectAtlasSlot } from './scene/light/fields.ts'
export type { RayTracingDeformation } from './lighting/rayTracingDeformation.ts'
export type { RayTracingTree } from './lighting/rayTracingTree.ts'
export { createSceneLightStore } from './scene/light/store.ts'
export type { SceneLightStore } from './scene/light/store.ts'
export type { ContactShadowView } from './scene/light/contactShadowView.ts'
export type { LightShadowView } from './scene/light/shadowedBits.ts'
export type { LightRangeView } from './scene/light/drawRange.ts'
export type { LightGroups } from './contracts/lightGroupsAbi.ts'
export type { ShadowCapsuleBody } from './contracts/bodyShadowOptions.ts'
export type { SkyLightCubemap } from './modules/sky/engine.ts'
export type { SparseVolumeSampleOptions } from './world/material/graph/inputs.ts'
export type { Pin } from './world/material/graph/graph.ts'
export type { ClosureNode, Operand } from './world/material/graph/closures.ts'
export type { Wire } from './world/material/graph/wired.ts'
export type { HairGroupOption } from './contracts/hairGroupsOptions.ts'
export { SHADOW_PAGE } from './scene/light/shadow/sunEntries.ts'
export type { Counts } from './manifest/binaryLayout.ts'
export type {
  GeometryFile,
  SlimCulling,
  SlimStreams,
  SlimStructure,
} from './manifest/binaryTypes.ts'
export type { WorldRoots, WorldRootsBundle } from './manifest/worldRoots.ts'

/** Named by signatures of the public API (views, materials' graphs, lights, collision): exported so
 *  a caller can name what it is handed. */
export type { ClipPlane, ClipPlaneValues } from './contracts/viewOptions.ts'
export type { CollisionEnabled, CollisionOptions } from './physics/index.ts'
export type {
  ExposureCurveExtrapolation,
  ExposureCurveInterpolation,
  ExposureCurveKeyObject,
  ExposureCurveKeyOption,
  ExposureCurveObject,
  ExposureCurveOption,
  ExposureCurveTangentMode,
  ExposureCurveWeightMode,
} from './contracts/exposureCurve.ts'
export type { HardwareBenchmarkResult } from './modules/benchmark/index.ts'
export type { HostImage } from './contracts/hostImage.ts'
export type { LightCloudShadowParameters } from './world/light/lightCloudShadowSettings.ts'
export type { LightContactShadowParameters } from './world/light/lightContactShadowSettings.ts'
export type { LightShaftParameters } from './world/light/lightShaftSettings.ts'
export type { ShadowCacheInvalidation } from './world/object/offsetSwitches.ts'
export type { VolumeMaterial } from './contracts/volumeMaterial.ts'
/** The inputs a public signature takes a colour or a point by. */
export type { ColorInput } from './world/math/color.ts'
export type { Vec3Input } from './world/math/vector3.ts'
export type { XYLike, XYZLike } from './world/math/likes.ts'
export { Vector2 } from './world/math/vector2.ts'
export type { CharacterMode } from './collision/characterModes.ts'
export type { BodyFacing } from './collision/characterFacing.ts'
export type { MaterialShadingModel } from './world/material/shadingModel.ts'
export type {
  SubsurfaceImplementation,
  SubsurfaceProfile,
} from './lighting/subsurfaceProfile/profile.ts'
export type { ToonColourKey, ToonCurveKey, ToonProfile } from './lighting/toonProfile/profile.ts'
