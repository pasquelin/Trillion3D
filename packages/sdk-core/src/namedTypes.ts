/**
 * The named types a public signature reads — a field's, a parameter's, a result's — that no other
 * line of the entry carries: published so a caller can name what it passes and receives
 * (`tests/integration/public-types-audit.test.ts`). Types alone: nothing reaches the bundle.
 */
export type { AmbientOcclusionMethod } from './contracts/ambientOcclusionHorizon.ts'
export type { CastRayTracedShadow } from './contracts/rayTracedShadowOptions.ts'
export type { ClipPlaneVector } from './contracts/viewOptions.ts'
export type { CustomDepthStencilWriteMask } from './contracts/customDepthAbi.ts'
export type { CutOptions } from './contracts/cutOptions.ts'
export type { DisplacementEdgeSplit } from './contracts/displacementBakeAbi.ts'
export type { EngineErrorCode } from './contracts/errorCodes.ts'
export type { ExposureMeterMaskImage } from './contracts/exposureMeterMask.ts'
export type { HairEndingPointOption } from './contracts/hairEndingPointOptions.ts'
export type { HairGroupsOption } from './contracts/hairGroupsOptions.ts'
export type {
  HlodApproximationUvMethod,
  HlodBaseCapping,
  HlodBuilder,
  HlodEmptyTexels,
  HlodGroundClipping,
  HlodLodSelection,
  HlodMergeUvMethod,
  HlodOcclusion,
  HlodSimplification,
  HlodSizeFilter,
  HlodTextureSizing,
  HlodTranslucency,
} from './contracts/hlodAbi.ts'
export type { HlodShapePreservation } from './contracts/meshBuildAbi.ts'
export type { MaterialDomain } from './contracts/volumeMaterial.ts'
export type { ObjectMobility } from './contracts/objectAbi.ts'
export type { PartitionStreamBounds } from './contracts/partitionGridRules.ts'
export type { ResponsiveLevel } from './contracts/materialAbi.ts'
export type { Simplification } from './contracts/compilerAbi.ts'
export type { WorldStreaming } from './contracts/worldStreamingOptions.ts'
export type {
  CollisionChannel,
  CollisionProfileName,
  CollisionResponse,
} from './physics/collisionChannels.ts'
export type { LightMobility } from './scene/light/contracts.ts'
export type { ReflectionCaptureShape } from './scene/reflectionCapture/contracts.ts'
export type { ScreenProbeLevel } from './bounce/screenProbeLevels.ts'
export type { StoredLayout } from './texture/previewFormat.ts'
export type { TexelFormat } from './texture/texelFormats.ts'
export type { FamilyName } from './runtime/settingFamilies.ts'
export type { QualityGroup } from './runtime/renderSettings.ts'
export type { QualityLevel } from './runtime/qualityLevels.ts'
export type { QualityPreset, ResolutionMode } from './runtime/qualityNames.ts'
export type {
  BlendableLocation,
  SceneTextureId,
  StencilCompare,
} from './world/material/postProcessMaterial.ts'
export type { ClosureNodeInput, ClosureOutput } from './world/material/graph/closures.ts'
export type { GraphOutput } from './world/material/graph/outputs.ts'
export type { NoiseFunction } from './world/material/graph/nodeSpecs.ts'
export type { LightNumber } from './world/light/lightNumbers.ts'
export type { LightShadowParameters } from './world/light/lightShadowSettings.ts'
export type { Optic } from './world/camera/camera.ts'
export type { SubsurfaceProfileInput } from './lighting/subsurfaceProfile/profile.ts'
export type { ToonProfileInput } from './lighting/toonProfile/profile.ts'
export type { SettingOptions, SettingRange, SettingValues } from './contracts/settingRules.ts'
