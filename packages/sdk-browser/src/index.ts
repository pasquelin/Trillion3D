// The world and its families: what a page writes. One barrel per family folder.
export * from './session/world/index.ts'
export * from '../../sdk-core/src/world/math/index.ts'
export * from '../../sdk-core/src/world/geometry/index.ts'
export * from '../../sdk-core/src/world/buffer/index.ts'
// The page's `object`: the core's, with the meshes laid along a curve.
export * from './api/objectFamily.ts'
export { Group, Object3D } from '../../sdk-core/src/world/object/object3d.ts'
export { Mesh, type Primitive } from '../../sdk-core/src/world/object/mesh.ts'
export { InstancedMesh } from '../../sdk-core/src/world/object/instancedMesh.ts'
export type { InstancePlacements } from '../../sdk-core/src/world/object/instancePlacements.ts'
export type { InstancedModel, InstancesOptions } from '../../sdk-core/src/world/object/instances.ts'
export { Sprite } from '../../sdk-core/src/world/object/sprite.ts'
export type { SceneLink } from '../../sdk-core/src/world/object/sceneLink.ts'
export { TransformNode } from '../../sdk-core/src/world/object/transformNode.ts'
export * from '../../sdk-core/src/world/material/index.ts'
// The page's `material`: the matter's, with a graph's check and cost, over the one exported above.
export {
  material,
  type GraphBlend,
  type GraphBudget,
  type GraphCalls,
  type GraphCost,
  type GraphProblem,
  type GraphReadingOptions,
  type GraphStageCost,
} from './api/materialFamily.ts'
export { light, Light, type LightParameters } from '../../sdk-core/src/world/light/light.ts'
export type { LightProfile } from '../../sdk-core/src/world/light/lightProfile.ts'
export * from '../../sdk-core/src/world/effect/index.ts'
export * from '../../sdk-core/src/world/camera/index.ts'
export * from './api/animationExports.ts'
// The page's `camera`, the cine camera's with it, over the core's exported above.
export { camera } from './api/cinematicsFamily.ts'
export { Skeleton } from '../../sdk-core/src/world/animation/skeleton.ts'
export type { WindOptions } from '../../sdk-core/src/world/animation/wind.ts'
export * from '../../sdk-core/src/world/constants/index.ts'
export * from './materials/live/index.ts'
export * from './api/loaderFamily.ts'
export * from './api/helperFamily.ts'
export { GUIDE_VERTEX_CEILING, type Guides, type GuideAddOptions } from './guides/guideSet.ts'
export type { GuideHandle, GuideShapeHandle, GuideLines, GuidePoints } from './guides/guideSet.ts'
export * from './guides/transform/index.ts'
export * from './geometry/runtime/index.ts'
export * from './api/budgetFamily.ts'
export * from '../../sdk-core/src/physics/index.ts'
export type { ParticleHandle } from './particles/emitterSet.ts'
export type {
  ParticleEmitterSpec,
  ParticleEmitterUpdate,
  ParticleSpawn,
} from '../../sdk-core/src/fluids/emitter.ts'
export type * from '../../sdk-core/src/fluids/particleModules.ts'
export type { ParticleBlend } from '../../sdk-core/src/fluids/particles.ts'
export type { ParticlePoolSpec, ParticleSpace } from '../../sdk-core/src/fluids/poolShape.ts'
export type { WorldPhysics } from './physics/worldPhysics.ts'
export type { ReferenceMode, ReferenceOptions } from './frame/reference/referenceMode.ts'
export type { OverlapHit, OverlapOptions, OverlapResult } from './physics/overlap.ts'
export type { OverlapShape } from './physics/raycast.ts'
export type { WorldPhysicsOptions, GravityInput } from './physics/worldPhysicsOptions.ts'
export type { WaterSpec } from '../../sdk-core/src/fluids/buoyancy.ts'
export type { WaveSpec, Waves } from '../../sdk-core/src/fluids/waves.ts'
export type { WaterSurface } from '../../sdk-core/src/fluids/waterSurface.ts'
export type { WaterBodyOptions } from '../../sdk-core/src/fluids/waterBody.ts'
export type {
  WaterExclusionMode,
  WaterExclusionVolume,
} from '../../sdk-core/src/world/object/waterExclusionVolume.ts'
export * from '../../sdk-core/src/world/object/placedObjects.ts'
export type { PhysicsStats } from './physics/protocol.ts'
export type * from './physics/ragdoll/ragdollTypes.ts'
// The page's `ragdoll`: an asset's check, and its fit (`api/ragdollFamily.ts`).
export * from './api/ragdollFamily.ts'
export * from './api/metricFamily.ts'
export * from './diagnostic/world/index.ts'
export * from './api/capability/index.ts'
export * from './api/capture/index.ts'
export * from './api/poseFamily.ts'
export * from './api/terrainFamily.ts'
export * from './api/batchFamily.ts'
export * from './api/fieldsFamily.ts'
export type { CreatedMaterial } from './api/createdMaterials.ts'
export type { SceneMaterial, SceneMaterialPatch } from './api/materialValues.ts'
export { EngineProfiler } from './diagnostic/time/telemetry.ts'
export type { TelemetryReport } from './diagnostic/time/telemetryTypes.ts'
export type { AssetScope, StablePreview } from '../../sdk-core/src/contracts/base.ts'
export type { FrameMetrics, ViewFrameMetrics } from '../../sdk-core/src/contracts/metrics.ts'
export type { ClusterManifest } from '../../sdk-core/src/contracts/geometry.ts'
export type { EngineDiagnostic, DiagnosticDetail } from './diagnostic/events/types.ts'
export type { PointOfInterest } from './session/options.ts'
/** Placement rows, a cell's decoded rows and how a frame grows them in place, from the scene. */
export type { PlacementRows } from './placement/rows/rows.ts'
/** A row of a scene's instance buffer that follows its parent, composed on the GPU. */
export type { PlacementLink } from './placement/compose/gpuCompose.ts'
/** What the engine draws, source by source (`geometry/selection/drawSource.ts`). */
export type { DrawAssociations, DrawRanks, DrawSource } from './geometry/selection/drawSource.ts'
export type { CellRows } from './geometry/partition/cellDecode.ts'
export type { CellBudget, CellFrameIo, CellPrimeIo } from './geometry/partition/cellsPrime.ts'
export type { HlodCellView } from './geometry/hlod/hlodCellView.ts'
export type { PlacementGrowth } from './placement/engineSceneUpdates.ts'
/** The meshes a page draws, wearing the engine's surface records (`geometry/pages/pageMesh.ts`). */
export type { PageMaterials, PageMesh } from './geometry/pages/pageMesh.ts'
/** The surface record a mesh of the engine's graph wears (`geometry/pages/surface.ts`), holding the core's
 *  texture records; its nodes are the core's. Its three parts are named: the shaded fields
 *  (`VisMaterial`), the raster facts (`SurfaceFacts`) and its release (`Releasable`). */
export type { PageSurface, SurfaceFacts, SurfaceFamily } from './geometry/pages/surface.ts'
export type { VisMaterial } from './visibility/materialType.ts'
export type { Releasable } from '../../sdk-core/src/runtime/releasable.ts'
export { declareSurface } from './geometry/pages/surfaceRecord.ts'
export type { SurfaceColour, SurfaceDeclaration } from './geometry/pages/surfaceDeclaration.ts'
export type { MatrixElements } from './session/host/matrixElements.ts'
export { gpuPassBlockOf, gpuPassStageOf } from './diagnostic/time/stage/mapping.ts'
export { gpuPassBlockTotals, type GpuPassBlockTotals } from './gpu/core/passBlocks.ts'
export type { GpuPassBlock } from './diagnostic/time/stage/passDeclaration.ts'
export { createDiagnosticChannel } from './diagnostic/events/channel.ts'
export type {
  DiagnosticChannel,
  DiagnosticChannelOptions,
  DiagnosticObserver,
} from './diagnostic/events/channel.ts'
export type { SurfaceBuffer, SurfaceCapture } from './materials/surface/surfaceBuffer.ts'
export type {
  GeometryPool,
  MemoryBudgets,
  MemoryBudgetsReport,
  PoolClamp,
} from './session/memory/pools.ts'
export type { TexturePool } from './geometry/residency/memoryBudgets.ts'
export type { BudgetCanvas } from './session/memory/memoryBudget.ts'
export type {
  FrameInspection,
  InspectedCamera,
  InspectedClusters,
  InspectedLight,
  InspectedReflections,
  InspectedShadowMap,
} from './diagnostic/inspection/types.ts'
export { CLUSTER_STATE } from './diagnostic/inspection/types.ts'
export type {
  WhyCountsByName,
  WhyHandle,
  WhyImage,
  WhyProgress,
  WhyViewRole,
  WhyWindow,
} from './diagnostic/why/types.ts'
export type { TransparentOcclusionAudit } from './blend/transparent/occlusionAudit.ts'
export type { CpuStepSummary } from './diagnostic/time/stage/profiler.ts'
export type { ArrivalPlan } from './geometry/integration/host.ts'
export type { DecodedGeometryPage } from './geometry/codec/geometryPage.ts'
export type {
  TextureLevel,
  TextureLevelAddress,
  TextureLevelReader,
  TextureLevelRequest,
  TextureLevelStore,
} from './materials/texture/levelReader.ts'
export type {
  AtlasLanes,
  LaneCounts,
  TextureCompression,
} from './materials/texture/blockFormats.ts'
export type { TextureCache } from './materials/texture/textureCaches.ts'
export type { WorldCells } from './geometry/dag/worlds/worldCells.ts'
export type { ActorWarmth } from './geometry/dag/worlds/worldWarm.ts'
export type {
  HostRetentionDelta,
  PageStreamerOptions,
  StreamPage,
} from './geometry/streaming/types.ts'
export type { BatchRead } from './geometry/streaming/types.ts'
export type { BoxTransformLot, MultiplyLot } from './geometry/decode/batchRuntime.ts'
export { framingFromBounds } from './camera/framing.ts'
export { presentationColorDiagnostic } from './diagnostic/events/presentationDiagnostic.ts'
export { createGpuPageCache, type GpuPageCacheOptions } from './geometry/pages/pool/pages.ts'
export type { ResidentPage } from './geometry/pages/pool/types.ts'
export type { EvictionOrder } from './geometry/pages/pool/eviction.ts'
export type { PageHome, PageHomes, PageUnit, PageUnitsOf } from './geometry/pages/pool/homes.ts'
export type { GrownPages } from './geometry/pages/pool/resize.ts'
export type { RootSlots } from './geometry/pages/pool/placement.ts'
// The animation banks a mesh's track (`Mesh.bank`) names and the clock they play by, and the setting
// rules the run-time options are resolved by: named where the public signatures carry them.
export type {
  AnimationBanks,
  BankBake,
  BankItem,
  BankTrack,
  DecodedBanks,
} from '../../sdk-core/src/scene/core/animationBanks.ts'
export type { BankClock } from '../../sdk-core/src/world/animation/bankClock.ts'
export type {
  RulesByField,
  SettingOptions,
  SettingRange,
  SettingValues,
} from '../../sdk-core/src/contracts/settingRules.ts'
// The sun's shadow settings (`world.shadows`, `WorldOptions`): their rules; and those of a light's own
// shadows (`LightParameters`): the shadow distance it names and its default, the rules and the
// options of the rest.
export { SHADOW_RULES, type ShadowOptions } from '../../sdk-core/src/contracts/shadowOptions.ts'
export {
  LIGHT_SHADOW_RULES,
  SHADOW_DISTANCE_DEFAULT,
  type LightShadowOptions,
  type ShadowDistanceOption,
} from '../../sdk-core/src/contracts/lightShadowOptions.ts'
// A light's own contact shadows (`LightParameters`): the rules and the options of the fields.
export {
  LIGHT_CONTACT_SHADOW_RULES,
  type LightContactShadowOptions,
} from '../../sdk-core/src/contracts/lightContactShadowOptions.ts'
export { createPageStreamer } from './geometry/streaming/pageStreamer.ts'
// The page cache a streamer reads through, its owner's (`PageStreamerOptions.cache`).
export {
  createPageCache,
  type CacheSession,
  type PageCache,
} from './geometry/streaming/pageCache.ts'
export type { RangeAsk, ReadRange } from './geometry/cluster/ranged.ts'
export type { ByteMeter } from './geometry/cluster/byteMeter.ts'
export { LOD_QUALITY } from '../../sdk-core/src/lod/policy.ts'
export type { LightingCapabilities } from '../../sdk-core/src/scene/light/capabilities.ts'
// A job around a load — cancellation, a status to observe — for pages built on the runtime.
export { createJob } from '../../sdk-core/src/runtime/jobs/jobs.ts'
export type { JobProgress, JobSnapshot, JobStatus } from '../../sdk-core/src/runtime/jobs/jobs.ts'
export { detectCapabilities, type GpuCapabilities } from './api/capability/capabilities.ts'
export type { PathRun } from './camera/path.ts'
// The camera controllers a session hands out: their contract is public because
// `explorer.controls()` and its four siblings return it (`docs/SDK.md`, "Camera controllers").
export type { ChangeListener, PivotCameraControls } from './camera/controls/types.ts'
export type { GestureChord, PivotGestures } from './camera/controls/gestures.ts'
export type { OrbitCameraControls } from './camera/controls/orbitControls.ts'
export type { FlyCameraControls } from './camera/controls/flyControls.ts'
export type { FirstPersonCameraControls } from './camera/controls/firstPersonControls.ts'
export type { HeadSettings, PersonHead } from './camera/controls/look.ts'
export type { CharacterCameraControls } from './camera/controls/characterControls.ts'
export type { CharacterArmSettings } from './camera/controls/characterArm.ts'
export type { SpringArmSettings } from '../../sdk-core/src/collision/springArmSettings.ts'
export type { CharacterControlInput } from './camera/controls/characterGiven.ts'
export type { Pawn, PawnInput, PawnTarget } from './camera/pawn/pawn.ts'
export type { PawnCameraControls } from './camera/pawn/pawnControls.ts'
export type { TrackballCameraControls } from './camera/controls/trackballControls.ts'
export type { PanZoomCameraControls } from './camera/controls/panZoomControls.ts'

/** Named by signatures of the public API (the profiler, the world's settings, the proxies a scene lends,
 *  a surface's displacement): exported so a caller can name what it is handed. */
export type { CpuStepReader } from './diagnostic/time/stage/profiler.ts'
export type { ModuleName } from './session/world/worldModules.ts'
export type { SurfaceDisplacement } from './visibility/materialType.ts'
export type { WorldImageSettings } from './session/world/worldImageTypes.ts'
export type { WorldSceneSettings } from './session/world/worldSceneTypes.ts'
export type { ViewSet } from '../../sdk-core/src/world/camera/viewSet.ts'
/** The graph a material is wired from: its nodes, pins and options. */
export type {
  GraphData,
  GraphNode,
  ParameterValue,
  Pin,
} from '../../sdk-core/src/world/material/graph/graph.ts'
export type { NodeKind, NodeProp } from '../../sdk-core/src/world/material/graph/nodeSpecs.ts'
export type {
  MipMode,
  NoiseOptions,
  PannerOptions,
  RotatorOptions,
  TextureSampleOptions,
} from '../../sdk-core/src/world/material/graph/inputs.ts'
export type { Wire } from '../../sdk-core/src/world/material/graph/wired.ts'
export type { CollectionValue } from '../../sdk-core/src/world/material/graph/collections.ts'
export type {
  FunctionData,
  FunctionInputOptions,
  FunctionInputType,
  FunctionOutput,
} from '../../sdk-core/src/world/material/graph/functions.ts'
export type {
  GraphNodePreview,
  GraphNodePreviewOptions,
} from './materials/graph/preview/previewRun.ts'
export type { TexelKind } from './materials/texture/floatTexels.ts'

/** The model compiler in the page: the native compiler in WebAssembly, `prepare`'s options, events
 *  and result with every type they name, and the node list of a source
 *  (`docs/compiler/in-a-browser.md`). */
export {
  BROWSER_RAM_BUDGET_MB,
  listNodesInBrowser,
  prepareInBrowser,
} from './compiler/browserCompile.ts'
export type {
  BrowserCompilation,
  BrowserListOptions,
  BrowserPrepareOptions,
  BrowserSource,
} from './compiler/browserCompile.ts'
export type {
  CompiledNode,
  CompiledNodeList,
  CompiledNodeSettings,
} from '../../sdk-core/src/contracts/compilerJob.ts'
export type * from '../../sdk-core/src/contracts/prepareTypes.ts'
