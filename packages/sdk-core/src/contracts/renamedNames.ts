/**
 * THE NAMES THE ENGINE RENAMED, each by its old name: what a page, a saved scene, an editor's project
 * or a quality file wrote under an old name is read under the new one, where it enters the engine —
 * `createWorld`'s options (`openWorld`), a family's object (`ruledSwitches`), a family written on the
 * world (`familyMembers`), `Fields.settings` and `Fields.set`, a material's and a light's parameters
 * (`Material`, `checkOptions`), a node's and a light's field written on it (`defineRenamedFields`), a saved node's
 * switches (`offsetSwitchValues`) and light (`readLight`), a module's word (`resolveModuleOption`,
 * the module manager), a material graph (`MaterialGraph`, `addNode`), a body's collision
 * (`resolveCollision`, `channelIndex`), a physics query (`physicsRaycast`, `physicsOverlap`) and
 * the view mode (`world.diagnostic.mode`, `setDiagnostic`). Each old name is said once on the
 * console, with the name it took; where an object
 * gives both, the new one holds.
 *
 * The rows are those of `scripts/rename/public-delta.md` that a page sends or a file holds (the
 * setting keys and families, the modules, the diagnostic modes), the two settings renamed before it,
 * and what that list leaves out: the fields of the objects by name and the values of the fields and
 * settings, read off the field tables (`FIELD_KINDS`) and the rules' lists before and after #1527.
 */

/** `named`, then each series `[old, new, count]`: `old1` to `old<count>`, each to the new name of
 *  the same number. One call marked pure, so a bundle that reads no earlier name keeps none of the
 *  table (a spread in the table's own literal would keep it). */
const withNumbered = (
  named: Record<string, string>,
  series: readonly (readonly [string, string, number])[],
): Record<string, string> => {
  const table = { ...named }
  for (const [old, name, count] of series)
    for (let i = 1; i <= count; i++) table[`${old}${i}`] = `${name}${i}`
  return table
}

/** Each table of old names, by what the name is. */
export const RENAMED = {
  /** A field of an object by name: a setting of the world (`createWorld`'s options, a family's
   *  object, `Fields.settings`), a material's, a light's, a mesh's, a node's switch, a module part's. */
  key: {
    acesSceneColorMultiplier: 'acesSceneColourGain',
    allowAssemblies: 'allowMeshAssemblies',
    allowSimpleLights: 'allowCheapLights',
    ambientOcclusionCompute: 'ambientOcclusionAsCompute',
    ambientOcclusionComputeSmooth: 'ambientOcclusionAsComputeSoftening',
    ambientOcclusionLevels: 'ambientOcclusionPassCount',
    ambientOcclusionMaxQuality: 'ambientOcclusionQualityCap',
    ambientOcclusionMethod: 'ambientOcclusionAlgorithm',
    ambientOcclusionMipLevelFactor: 'ambientOcclusionCoarseLevelBias',
    ambientOcclusionRadiusScale: 'ambientOcclusionRadiusFactor',
    ambientOcclusionStaticFraction: 'ambientOcclusionStaticShare',
    ambientOcclusionWithScreenProbes: 'ambientOcclusionWithViewProbes',
    bloomApplyLocalExposure: 'bloomFollowsLocalExposure',
    bloomCacheKernel: 'bloomKeptKernel',
    bloomScreenPercentage: 'bloomResolutionShare',
    cachedLightingPreExposure: 'storedLightExposure',
    capsuleDirectShadows: 'bodyDirectShadows',
    capsuleIndirectConeAngle: 'bodyIndirectConeAngle',
    capsuleIndirectShadows: 'bodyIndirectShadows',
    capsuleMaxDirectOcclusionDistance: 'bodyMaxDirectOcclusionDistance',
    capsuleMaxIndirectOcclusionDistance: 'bodyMaxIndirectOcclusionDistance',
    capsuleMinSkyAngle: 'bodyMinSkyAngle',
    capsuleShadowFadeAngleFromVertical: 'bodyShadowFadeAngleFromVertical',
    capsuleShadows: 'bodyShadows',
    capsuleShadowsFullResolution: 'bodyShadowsFullResolution',
    capsuleSkyAngleScale: 'bodySkyAngleScale',
    clearCoatNormal: 'coatLayerNormal',
    closuresPerPixel: 'surfaceLayersPerPixel',
    customDepth: 'markedDepth',
    customDepthTemporalAAJitter: 'markedDepthTemporalAAJitter',
    debugCursorX: 'debugPixelX',
    debugCursorY: 'debugPixelY',
    depthBlurAmount: 'blurByDepthAmount',
    depthBucketing: 'depthBinning',
    depthBucketsMaxZ: 'depthBinsMaxZ',
    depthBucketsMinZ: 'depthBinsMinZ',
    diffuseIndirectHalfRes: 'diffuseBounceHalfResolution',
    directLightingMeshDistanceFieldTrace: 'directLightingMeshFieldTrace',
    distanceFieldOcclusion: 'fieldSkyOcclusion',
    distanceFieldOcclusionHistoryDistanceThreshold: 'fieldSkyOcclusionHistoryDistanceThreshold',
    distanceFieldOcclusionHistoryStabilityPass: 'fieldSkyOcclusionHistoryStabilityPass',
    distanceFieldOcclusionHistoryWeight: 'fieldSkyOcclusionHistoryWeight',
    distanceFieldOcclusionJitterConeDirections: 'fieldSkyOcclusionJitterConeDirections',
    distanceFieldOcclusionMaxViewDistance: 'fieldSkyOcclusionMaxViewDistance',
    distanceFieldOcclusionObjects: 'fieldSkyOcclusionObjects',
    distanceFieldOcclusionObjectsPerCullTile: 'fieldSkyOcclusionObjectsPerCullTile',
    distanceFieldOcclusionQuality: 'fieldSkyOcclusionQuality',
    distanceFieldOcclusionSampleSet: 'fieldSkyOcclusionSampleSet',
    distanceFieldOcclusionSpecularMode: 'fieldSkyOcclusionSpecularMode',
    distanceFieldOcclusionStepExponentScale: 'fieldSkyOcclusionStepExponentScale',
    distanceFieldOcclusionTraverseMips: 'fieldSkyOcclusionTraverseMips',
    distanceFieldOcclusionUseHistory: 'fieldSkyOcclusionUseHistory',
    distanceFieldOcclusionUseJitter: 'fieldSkyOcclusionUseJitter',
    distanceFieldOcclusionViewFadeDistanceScale: 'fieldSkyOcclusionViewFadeDistanceScale',
    distanceFieldShadowCompactTiles: 'fieldShadowCompactTiles',
    distanceFieldShadowFullResolution: 'fieldShadowFullResolution',
    distanceFieldShadowObjectsPerTile: 'fieldShadowObjectsPerTile',
    distanceFieldShadowQuality: 'fieldShadowQuality',
    distanceFieldShadowSnapResolution: 'fieldShadowSnapResolution',
    distanceFieldShadowTileSize: 'fieldShadowTileSize',
    distanceFieldShadowTwoSidedBias: 'fieldShadowTwoSidedBias',
    distanceFieldShadowing: 'fieldShadowing',
    downsampledOcclusionQueries: 'reducedOcclusionQueries',
    filmGrainSequenceLength: 'filmGrainLoopLength',
    finalGatherMethod: 'finalGatherAlgorithm',
    fogScreenSpaceScattering: 'fogScatterInScreenSpace',
    fogSeparateComposition: 'fogOwnComposite',
    globalDistanceField: 'worldField',
    globalDistanceFieldAverageCulledObjectsPerCell: 'worldFieldAverageCulledObjectsPerCell',
    globalDistanceFieldCacheMostlyStaticSeparately: 'worldFieldCacheMostlyStaticSeparately',
    globalDistanceFieldCameraVelocityDecay: 'worldFieldCameraVelocityDecay',
    globalDistanceFieldClipmapExponent: 'worldFieldClipmapExponent',
    globalDistanceFieldClipmaps: 'worldFieldClipmaps',
    globalDistanceFieldCoveredExpandSurfaceScale: 'worldFieldCoveredExpandSurfaceScale',
    globalDistanceFieldDebugShowStats: 'worldFieldDebugShowStats',
    globalDistanceFieldDitheredTransparencyStepThreshold:
      'worldFieldDitheredTransparencyStepThreshold',
    globalDistanceFieldDitheredTransparencyTraceThreshold:
      'worldFieldDitheredTransparencyTraceThreshold',
    globalDistanceFieldFastCameraMode: 'worldFieldFastCameraMode',
    globalDistanceFieldForceFullUpdate: 'worldFieldForceFullUpdate',
    globalDistanceFieldForceRecacheOnStreaming: 'worldFieldForceRecacheOnStreaming',
    globalDistanceFieldForceUpdateOnce: 'worldFieldForceUpdateOnce',
    globalDistanceFieldMinMeshRadius: 'worldFieldMinMeshRadius',
    globalDistanceFieldMinMeshRadiusInVoxels: 'worldFieldMinMeshRadiusInVoxels',
    globalDistanceFieldMipFactor: 'worldFieldMipFactor',
    globalDistanceFieldNotCoveredExpandSurfaceScale: 'worldFieldNotCoveredExpandSurfaceScale',
    globalDistanceFieldNotCoveredMinStepScale: 'worldFieldNotCoveredMinStepScale',
    globalDistanceFieldOccupancyRatio: 'worldFieldOccupancyRatio',
    globalDistanceFieldPartialUpdates: 'worldFieldPartialUpdates',
    globalDistanceFieldRecacheOnStreaming: 'worldFieldRecacheOnStreaming',
    globalDistanceFieldResolution: 'worldFieldResolution',
    globalDistanceFieldSimpleCoverageBasedExpand: 'worldFieldSimpleCoverageBasedExpand',
    globalDistanceFieldStaggeredUpdates: 'worldFieldStaggeredUpdates',
    globalDistanceFieldStartDistance: 'worldFieldStartDistance',
    globalDistanceFieldTraceClipmapExtent: 'worldFieldTraceClipmapExtent',
    globalDistanceFieldTraceResolution: 'worldFieldTraceResolution',
    globalDistanceFieldTraceViewDistance: 'worldFieldTraceViewDistance',
    globalDistanceFieldUpdate: 'worldFieldUpdate',
    globalDistanceFieldUpdatesPerFrame: 'worldFieldUpdatesPerFrame',
    globalDistanceFieldViewDistance: 'worldFieldViewDistance',
    hairCustomDepthCoverageThreshold: 'hairMarkedDepthCoverageThreshold',
    hairLutAbsorptionCount: 'hairTableAbsorptionCount',
    hairLutIncidentAngleCount: 'hairTableIncidentAngleCount',
    hairLutRoughnessCount: 'hairTableRoughnessCount',
    hairLutSampleCountScale: 'hairTableSampleCountScale',
    hairRenderCustomDepth: 'hairRenderMarkedDepth',
    hardwareRayTracingHitLightingAllowed: 'hardwareRayTracingHitShadingAllowed',
    hardwareRayTracingHitLightingDirectLighting: 'hardwareRayTracingHitShadingDirectLighting',
    hardwareRayTracingHitLightingForceOpaque: 'hardwareRayTracingHitShadingForceOpaque',
    hardwareRayTracingHitLightingReflectionCaptures: 'hardwareRayTracingHitShadingCubeCaptures',
    hardwareRayTracingHitLightingShadowMode: 'hardwareRayTracingHitShadingShadowMode',
    hardwareRayTracingHitLightingShadowTranslucencyMode:
      'hardwareRayTracingHitShadingShadowTranslucencyMode',
    hardwareRayTracingHitLightingSkylight: 'hardwareRayTracingHitShadingSkylight',
    hardwareRayTracingLightingMode: 'hardwareTraceShadingMode',
    hardwareRayTracingPullbackBias: 'hardwareTraceBackoffBias',
    heterogeneousVolumes: 'densityVolumes',
    heterogeneousVolumesAllowed: 'densityVolumesAllowed',
    heterogeneousVolumesAmbientOcclusion: 'densityVolumesAmbientOcclusion',
    heterogeneousVolumesAmbientOcclusionDownsampleFactor:
      'densityVolumesAmbientOcclusionDownsampleFactor',
    heterogeneousVolumesAmbientOcclusionMaxStepCount: 'densityVolumesAmbientOcclusionMaxStepCount',
    heterogeneousVolumesAmbientOcclusionMaxTraceDistance:
      'densityVolumesAmbientOcclusionMaxTraceDistance',
    heterogeneousVolumesAmbientOcclusionRayCountX: 'densityVolumesAmbientOcclusionRayCountX',
    heterogeneousVolumesAmbientOcclusionRayCountY: 'densityVolumesAmbientOcclusionRayCountY',
    heterogeneousVolumesBottomLevelGridHomogeneousAggregation:
      'densityVolumesBottomLevelGridHomogeneousAggregation',
    heterogeneousVolumesBottomLevelGridHomogeneousAggregationThreshold:
      'densityVolumesBottomLevelGridHomogeneousAggregationThreshold',
    heterogeneousVolumesBottomLevelGridResolution: 'densityVolumesBottomLevelGridResolution',
    heterogeneousVolumesCLOD: 'densityVolumesCLOD',
    heterogeneousVolumesCLODBias: 'densityVolumesCLODBias',
    heterogeneousVolumesComposition: 'densityVolumesComposition',
    heterogeneousVolumesDebug: 'densityVolumesDebug',
    heterogeneousVolumesDepthSort: 'densityVolumesDepthSort',
    heterogeneousVolumesDownsampleFactor: 'densityVolumesDownsampleFactor',
    heterogeneousVolumesFarPlaneAutoTransition: 'densityVolumesFarPlaneAutoTransition',
    heterogeneousVolumesFilter: 'densityVolumesFilter',
    heterogeneousVolumesFilterWidth: 'densityVolumesFilterWidth',
    heterogeneousVolumesFogInscattering: 'densityVolumesFogInscattering',
    heterogeneousVolumesFrustumGrid: 'densityVolumesFrustumGrid',
    heterogeneousVolumesFrustumGridDepthSliceCount: 'densityVolumesFrustumGridDepthSliceCount',
    heterogeneousVolumesFrustumGridFarPlaneDistance: 'densityVolumesFrustumGridFarPlaneDistance',
    heterogeneousVolumesFrustumGridMaxBottomLevelMemoryInMegabytes:
      'densityVolumesFrustumGridMaxBottomLevelMemoryInMegabytes',
    heterogeneousVolumesFrustumGridNearPlaneDistance: 'densityVolumesFrustumGridNearPlaneDistance',
    heterogeneousVolumesFrustumGridShadingRate: 'densityVolumesFrustumGridShadingRate',
    heterogeneousVolumesHardwareRayTracing: 'densityVolumesHardwareRayTracing',
    heterogeneousVolumesHeightFog: 'densityVolumesHeightFog',
    heterogeneousVolumesIndirectionGrid: 'densityVolumesIndirectionGrid',
    heterogeneousVolumesIndirectionGridResolution: 'densityVolumesIndirectionGridResolution',
    heterogeneousVolumesIndirectLighting: 'densityVolumesIndirectLighting',
    heterogeneousVolumesIndirectLightingMode: 'densityVolumesIndirectLightingMode',
    heterogeneousVolumesJitter: 'densityVolumesJitter',
    heterogeneousVolumesLightDirectional: 'densityVolumesLightDirectional',
    heterogeneousVolumesLightingCache: 'densityVolumesLightingCache',
    heterogeneousVolumesLightingCacheDownsampleFactor:
      'densityVolumesLightingCacheDownsampleFactor',
    heterogeneousVolumesLightPoint: 'densityVolumesLightPoint',
    heterogeneousVolumesLightRect: 'densityVolumesLightRect',
    heterogeneousVolumesLightSpot: 'densityVolumesLightSpot',
    heterogeneousVolumesMajorantGrid: 'densityVolumesMajorantGrid',
    heterogeneousVolumesMajorantGridMax: 'densityVolumesMajorantGridMax',
    heterogeneousVolumesMaxShadowTraceDistance: 'densityVolumesMaxShadowTraceDistance',
    heterogeneousVolumesMaxStepCount: 'densityVolumesMaxStepCount',
    heterogeneousVolumesMaxTraceDistance: 'densityVolumesMaxTraceDistance',
    heterogeneousVolumesMinimumVoxelSizeInFrustum: 'densityVolumesMinimumVoxelSizeInFrustum',
    heterogeneousVolumesMinimumVoxelSizeOutsideFrustum:
      'densityVolumesMinimumVoxelSizeOutsideFrustum',
    heterogeneousVolumesOrthoGrid: 'densityVolumesOrthoGrid',
    heterogeneousVolumesOrthoGridMaxBottomLevelMemoryInMegabytes:
      'densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes',
    heterogeneousVolumesOrthoGridShadingRate: 'densityVolumesOrthoGridShadingRate',
    heterogeneousVolumesPreshading: 'densityVolumesPreshading',
    heterogeneousVolumesPreshadingCLOD: 'densityVolumesPreshadingCLOD',
    heterogeneousVolumesPreshadingMipLevel: 'densityVolumesPreshadingMipLevel',
    heterogeneousVolumesPreshadingPixelFormat: 'densityVolumesPreshadingPixelFormat',
    heterogeneousVolumesScalability: 'densityVolumesScalability',
    heterogeneousVolumesShadows: 'densityVolumesShadows',
    heterogeneousVolumesShadowsAbsoluteErrorThreshold:
      'densityVolumesShadowsAbsoluteErrorThreshold',
    heterogeneousVolumesShadowsCameraDownsampleFactor:
      'densityVolumesShadowsCameraDownsampleFactor',
    heterogeneousVolumesShadowsDebugTweak: 'densityVolumesShadowsDebugTweak',
    heterogeneousVolumesShadowsJitter: 'densityVolumesShadowsJitter',
    heterogeneousVolumesShadowsLightDirectional: 'densityVolumesShadowsLightDirectional',
    heterogeneousVolumesShadowsLightPoint: 'densityVolumesShadowsLightPoint',
    heterogeneousVolumesShadowsLightRect: 'densityVolumesShadowsLightRect',
    heterogeneousVolumesShadowsLightSpot: 'densityVolumesShadowsLightSpot',
    heterogeneousVolumesShadowsMaxSampleCount: 'densityVolumesShadowsMaxSampleCount',
    heterogeneousVolumesShadowsNearClippingDistance: 'densityVolumesShadowsNearClippingDistance',
    heterogeneousVolumesShadowsOutOfFrustumShadingRate:
      'densityVolumesShadowsOutOfFrustumShadingRate',
    heterogeneousVolumesShadowsPipeline: 'densityVolumesShadowsPipeline',
    heterogeneousVolumesShadowsPrecision: 'densityVolumesShadowsPrecision',
    heterogeneousVolumesShadowsRelativeErrorThreshold:
      'densityVolumesShadowsRelativeErrorThreshold',
    heterogeneousVolumesShadowsResolution: 'densityVolumesShadowsResolution',
    heterogeneousVolumesShadowsShadingRate: 'densityVolumesShadowsShadingRate',
    heterogeneousVolumesShadowsStepSize: 'densityVolumesShadowsStepSize',
    heterogeneousVolumesShadowStepSize: 'densityVolumesShadowStepSize',
    heterogeneousVolumesShadowsType: 'densityVolumesShadowsType',
    heterogeneousVolumesShadowsUseAvsmCompression:
      'densityVolumesShadowsUseAdaptiveVolumeShadowCompression',
    heterogeneousVolumesSparseVoxel: 'densityVolumesSparseVoxel',
    heterogeneousVolumesSparseVoxelGenerationMipBias: 'densityVolumesSparseVoxelGenerationMipBias',
    heterogeneousVolumesSparseVoxelPerTileCulling: 'densityVolumesSparseVoxelPerTileCulling',
    heterogeneousVolumesSparseVoxelRefinement: 'densityVolumesSparseVoxelRefinement',
    heterogeneousVolumesStepSize: 'densityVolumesStepSize',
    heterogeneousVolumesTopLevelBitmask: 'densityVolumesTopLevelBitmask',
    heterogeneousVolumesTranslucency: 'densityVolumesTranslucency',
    heterogeneousVolumesUpsample: 'densityVolumesUpsample',
    heterogeneousVolumesUseExistenceMask: 'densityVolumesUseExistenceMask',
    heterogeneousVolumesVelocity: 'densityVolumesVelocity',
    heterogeneousVolumesVolumeResolutionX: 'densityVolumesVolumeResolutionX',
    heterogeneousVolumesVolumeResolutionY: 'densityVolumesVolumeResolutionY',
    heterogeneousVolumesVolumeResolutionZ: 'densityVolumesVolumeResolutionZ',
    heterogeneousVolumesVolumetricFog: 'densityVolumesVolumetricFog',
    irisNormal: 'eyeNormal',
    irradianceFieldAdaptivePlacement: 'diffuseGridAdaptivePlacement',
    irradianceFieldAdaptivePlacementFeedbackTileSize:
      'diffuseGridAdaptivePlacementFeedbackTileSize',
    irradianceFieldClipmapDistributionBase: 'diffuseGridClipmapDistributionBase',
    irradianceFieldClipmapWorldExtent: 'diffuseGridClipmapWorldExtent',
    irradianceFieldGridResolution: 'diffuseGridResolution',
    irradianceFieldInterpolateDownsampleFactor: 'diffuseGridInterpolateDownsampleFactor',
    irradianceFieldIrradianceProbeResolution: 'diffuseGridIrradianceProbeResolution',
    irradianceFieldMarkProbesDownsampleFactor: 'diffuseGridMarkProbesDownsampleFactor',
    irradianceFieldMaxRoughnessToEvaluateRoughSpecular:
      'diffuseGridMaxRoughnessToEvaluateRoughSpecular',
    irradianceFieldNumClipmaps: 'diffuseGridNumClipmaps',
    irradianceFieldNumMipmaps: 'diffuseGridNumMipmaps',
    irradianceFieldNumProbesToTraceBudget: 'diffuseGridNumProbesToTraceBudget',
    irradianceFieldOcclusionProbeResolution: 'diffuseGridOcclusionProbeResolution',
    irradianceFieldProbeAtlasResolutionInProbes: 'diffuseGridProbeAtlasResolutionInProbes',
    irradianceFieldProbeOcclusionBias: 'diffuseGridProbeOcclusionBias',
    irradianceFieldProbeResolution: 'diffuseGridProbeResolution',
    irradianceFieldShortRangeAORadius: 'diffuseGridNearOcclusionRadius',
    lightGridDebug: 'lightGridHeatmap',
    lightGridDebugMaxThreshold: 'lightGridHeatmapMax',
    lightMaxDrawDistanceScale: 'lightCutoffDistanceScale',
    lightShaftBlurPasses: 'lightShaftSmoothPasses',
    lightShaftFirstPassDistance: 'lightShaftFirstStepDistance',
    lightingDataFormat: 'lightDataPacking',
    lutShaper: 'colourTableShaper',
    maxMeshCards: 'maxMeshImprints',
    meshCardMinDensity: 'meshImprintMinDensity',
    meshCardNormalThreshold: 'meshImprintNormalThreshold',
    lightFunctionAtlas: 'lightPatternAtlas',
    lightFunctionAtlasSize: 'lightPatternAtlasSize',
    lightFunctionBounce: 'lightPatternBounce',
    lightFunctionDeferred: 'lightPatternDeferred',
    lightFunctionFog: 'lightPatternFog',
    lightFunctionFogSupersample: 'lightPatternFogSupersample',
    lightFunctionFormat: 'lightPatternFormat',
    lightFunctionMaxLights: 'lightPatternMaxLights',
    lightFunctionSlotResolution: 'lightPatternSlotResolution',
    lightFunctionTranslucent: 'lightPatternTranslucent',
    localFogVolumeInVolume: 'fogSphereInVolume',
    localFogVolumeMaxCount: 'fogSphereMaxCount',
    localFogVolumeMaxVolumeDensity: 'fogSphereMaxVolumeDensity',
    localFogVolumeOnTranslucent: 'fogSphereOnTranslucent',
    localFogVolumes: 'fogSpheres',
    localFogVolumeStartDistance: 'fogSphereStartDistance',
    localFogVolumeSupport: 'fogSphereSupport',
    localFogVolumeTileSize: 'fogSphereTileSize',
    localFogVolumeUsesDepthPyramid: 'fogSphereUsesDepthPyramid',
    meshDistanceFieldBlockBricks: 'meshFieldBlockBricks',
    meshDistanceFieldBrickAtlasDepth: 'meshFieldBrickAtlasDepth',
    meshDistanceFieldBrickAtlasSize: 'meshFieldBrickAtlasSize',
    meshDistanceFieldDetailTraces: 'meshFieldDetailTraces',
    meshDistanceFieldForceMips: 'meshFieldForceMips',
    meshDistanceFieldMaxObjectRadius: 'meshFieldMaxObjectRadius',
    meshDistanceFieldReverseAllocation: 'meshFieldReverseAllocation',
    meshDistanceFieldSurfaceBiasExpand: 'meshFieldSurfaceBiasExpand',
    meshDistanceFieldTrace: 'meshFieldTrace',
    meshDistanceFieldTraceAllow: 'meshFieldTraceAllow',
    meshDistanceFieldTraceAverageCulledCount: 'meshFieldTraceAverageCulledCount',
    meshDistanceFieldTraceCullGridLogZOffset: 'meshFieldTraceCullGridLogZOffset',
    meshDistanceFieldTraceCullGridLogZScale: 'meshFieldTraceCullGridLogZScale',
    meshDistanceFieldTraceCullGridPixelSize: 'meshFieldTraceCullGridPixelSize',
    meshDistanceFieldTraceCullGridZScale: 'meshFieldTraceCullGridZScale',
    meshDistanceFieldTraceDistance: 'meshFieldTraceDistance',
    meshDistanceFieldTraceDitheredTransparencyStepThreshold:
      'meshFieldTraceDitheredTransparencyStepThreshold',
    meshDistanceFieldTraceEndDistance: 'meshFieldTraceEndDistance',
    meshDistanceFieldTraceNotCoveredExpandSurfaceScale:
      'meshFieldTraceNotCoveredExpandSurfaceScale',
    meshDistanceFieldTraceNotCoveredMinStepScale: 'meshFieldTraceNotCoveredMinStepScale',
    meshDistanceFieldTraceRadiusThreshold: 'meshFieldTraceRadiusThreshold',
    meshDistanceFieldUploadKiB: 'meshFieldUploadKiB',
    motionBlurDirections: 'motionBlurDirectionCount',
    motionBlurHalfResGather: 'motionBlurHalfResolutionGather',
    motionBlurHalfResInput: 'motionBlurHalfResolutionInput',
    motionBlurScatter: 'motionBlurSplat',
    motionBlurSeparable: 'motionBlurTwoPass',
    occlusionQueries: 'instanceOcclusionTests',
    oitSortedPixels: 'sortedTranslucentPixels',
    oitSortedPixelsEnable: 'sortedTranslucentPixelsEnabled',
    pathTracingAdaptiveSampling: 'pathTracingNoiseDrivenSampling',
    pathTracingAdaptiveSamplingErrorThreshold: 'pathTracingNoiseDrivenSamplingTolerance',
    pathTracingAdaptiveSamplingVisualize: 'pathTracingNoiseDrivenSamplingView',
    pathTracingApproximateCaustics: 'pathTracingSoftCaustics',
    pathTracingAtmosphereOpticalDepthLUTNumSamples: 'pathTracingSkyDepthTableSamples',
    pathTracingAtmosphereOpticalDepthLUTResolution: 'pathTracingSkyDepthTableSize',
    pathTracingBackgroundAlpha: 'pathTracingBackdropOpacity',
    pathTracingCloudAccelerationMapNumSamples: 'pathTracingCloudSkipMapSamples',
    pathTracingCloudAccelerationMapResolution: 'pathTracingCloudSkipMapSize',
    pathTracingCloudAccelerationMapVisualize: 'pathTracingCloudSkipMapView',
    pathTracingCloudMultipleScatterMode: 'pathTracingCloudBounceMode',
    pathTracingCloudRoughnessCutoff: 'pathTracingCloudRoughnessLimit',
    pathTracingCompactionDepth: 'pathTracingPackDepth',
    pathTracingDenoiser: 'pathTracingDenoiseKind',
    pathTracingDenoiserNormalSpace: 'pathTracingDenoiseNormalFrame',
    pathTracingDispatchSize: 'pathTracingTileSize',
    pathTracingEnableAtmosphereGround: 'pathTracingSkyGround',
    pathTracingEnableEmissive: 'pathTracingEmissiveLight',
    pathTracingEnableReferenceAtmosphere: 'pathTracingExactSky',
    pathTracingEnableReferenceClouds: 'pathTracingExactClouds',
    pathTracingExperimental: 'pathTracingUnstableFeatures',
    pathTracingFilterWidth: 'pathTracingPixelFilterWidth',
    pathTracingFrameIndependentTemporalSeed: 'pathTracingFixedSeed',
    pathTracingIndirectDispatch: 'pathTracingGpuDrivenDispatch',
    pathTracingLightGridAxis: 'pathTracingLightCellAxis',
    pathTracingLightGridMaxCount: 'pathTracingLightCellMaxLights',
    pathTracingLightGridResolution: 'pathTracingLightCellCount',
    pathTracingMISCompensation: 'pathTracingWeightingCorrection',
    pathTracingMISMode: 'pathTracingSampleWeighting',
    pathTracingMaxBounces: 'pathTracingBounceLimit',
    pathTracingMaxPathIntensity: 'pathTracingPathClamp',
    pathTracingMaxRaymarchSteps: 'pathTracingMarchStepLimit',
    pathTracingProgressDisplay: 'pathTracingProgressBar',
    pathTracingSamplerType: 'pathTracingSequenceKind',
    pathTracingSamplesPerPixel: 'pathTracingPixelSamples',
    pathTracingSkylightCaching: 'pathTracingSkyLightReuse',
    pathTracingSpatialDenoiser: 'pathTracingNeighbourDenoise',
    pathTracingTemporalDenoiser: 'pathTracingHistoryDenoise',
    pathTracingTemporalDenoiserAlpha: 'pathTracingHistoryDenoiseBlend',
    pathTracingTemporalDenoiserDeltaE: 'pathTracingHistoryDenoiseColourGap',
    pathTracingTemporalDenoiserDeltaEHighFrequency: 'pathTracingHistoryDenoiseColourGapDetail',
    pathTracingTemporalDenoiserDistanceMetrics: 'pathTracingHistoryDenoiseMetrics',
    pathTracingTemporalDenoiserEta: 'pathTracingHistoryDenoiseStep',
    pathTracingTemporalDenoiserKappa: 'pathTracingHistoryDenoiseSharpness',
    pathTracingTemporalDenoiserMode: 'pathTracingHistoryDenoiseMode',
    pathTracingTemporalDenoiserMotionOperation: 'pathTracingHistoryDenoiseMotionStep',
    pathTracingTemporalDenoiserPatchCount: 'pathTracingHistoryDenoiseWindowCount',
    pathTracingTemporalDenoiserSource: 'pathTracingHistoryDenoiseInput',
    pathTracingTemporalDenoiserSubPixelOffsetStartMip:
      'pathTracingHistoryDenoiseSubPixelFirstLevel',
    pathTracingTemporalDenoiserTotalVariation: 'pathTracingHistoryDenoiseVariationWeight',
    pathTracingTemporalDenoiserVisualizeMotionVector: 'pathTracingHistoryDenoiseMotionView',
    pathTracingUseAnalyticTransmittance: 'pathTracingClosedFormTransmittance',
    pathTracingVisibleLights: 'pathTracingShownLights',
    pathTracingVisualize: 'pathTracingDebugView',
    pathTracingVisualizeAmbientOcclusionMaxDistance: 'pathTracingDebugViewOcclusionRange',
    pathTracingVisualizeIncludeTranslucent: 'pathTracingDebugViewTranslucent',
    pathTracingVisualizeMaxCount: 'pathTracingDebugViewCap',
    pathTracingVisualizeSamplesPerPixel: 'pathTracingDebugViewSamples',
    pathTracingVolumeMISMode: 'pathTracingVolumeSampleWeighting',
    pathTracingWiperMode: 'pathTracingSweepMode',
    postProcessAllowBlendModes: 'postProcessPermitBlendModes',
    postProcessAllowStencilTest: 'postProcessPermitStencilTest',
    preExposureOverride: 'forcedPreExposure',
    radianceCacheIrradianceProbeOffsetMode: 'probeCacheIrradianceProbeOffsetMode',
    radianceCacheVisualize: 'probeCacheVisualize',
    radianceCacheVisualizeClipmapIndex: 'probeCacheVisualizeClipmapIndex',
    radianceCacheVisualizeRadiusScale: 'probeCacheVisualizeRadiusScale',
    rayTracedTranslucencyDownsampleFactor: 'tracedTranslucencyDownsample',
    rayTracedTranslucencyForceOpaque: 'tracedTranslucencyAsOpaque',
    rayTracedTranslucencyMaxPrimaryHitEvents: 'tracedTranslucencyPrimaryHitLimit',
    rayTracedTranslucencyMaxRayIntensity: 'tracedTranslucencyRayClamp',
    rayTracedTranslucencyMaxSecondaryHitEvents: 'tracedTranslucencySecondaryHitLimit',
    rayTracedTranslucencyPathThroughputThreshold: 'tracedTranslucencyThroughputCutoff',
    rayTracedTranslucencySampleTranslucentReflectionInReflections:
      'tracedTranslucencyNestedReflections',
    rayTracingCulling: 'atlasTraceCulling',
    rayTracingCullingAngle: 'atlasTraceCullingAngle',
    rayTracingCullingRadius: 'atlasTraceCullingRadius',
    rayTracingCullingUseDistanceToBox: 'atlasTraceCullingBoxDistance',
    rayTracingCullingUseMinDrawDistance: 'atlasTraceCullingNearDrawDistance',
    rayTracingEnable: 'rayTracingAllowed',
    rayTracingExcludeSky: 'atlasTraceSkipSky',
    rayTracingLightGridAxis: 'hitLightCellAxis',
    rayTracingLightGridMaxCount: 'hitLightCellMaxLights',
    rayTracingLightGridResolution: 'hitLightCellCount',
    rectLightAtlasDebug: 'rectLightAtlasView',
    rectLightAtlasDebugMipLevel: 'rectLightAtlasViewLevel',
    rectLightAtlasFilterQuality: 'rectLightAtlasSmoothing',
    rectLightAtlasForceUpdate: 'rectLightAtlasRebuildNow',
    rectLightAtlasFormat: 'rectLightAtlasTexelFormat',
    rectLightAtlasMaxResolution: 'rectLightAtlasSizeLimit',
    rectLightAtlasMaxTextureRatio: 'rectLightAtlasTextureShareLimit',
    rectLightAtlasResetOnChange: 'rectLightAtlasClearOnChange',
    reflectionCaptureDiffuse: 'cubeCaptureDiffuse',
    reflectionCaptureDiffuseReference: 'cubeCaptureDiffuseReference',
    reflectionCaptureLightFunctions: 'cubeCaptureLightPatterns',
    reflectionCaptureNearPlane: 'cubeCaptureNearPlane',
    reflectionCaptureResolution: 'cubeCaptureResolution',
    reflectionCaptures: 'cubeCaptures',
    reflectionCaptureSupersample: 'cubeCaptureSupersample',
    reflectionDownsampleCheckerboard: 'reflectionCheckerHalf',
    reflectionHardwareRayTracingHitLighting: 'reflectionHardwareRayTracingHitShading',
    reflectionMeshDistanceFieldTrace: 'reflectionMeshFieldTrace',
    reflectionMethod: 'reflectionTraceKind',
    reflectionRadianceCache: 'reflectionProbeCache',
    reflectionRadianceCacheMaxRoughness: 'reflectionProbeCacheMaxRoughness',
    reflectionRadianceCacheMaxTraceDistance: 'reflectionProbeCacheMaxTraceDistance',
    reflectionRadianceCacheMinRoughness: 'reflectionProbeCacheMinRoughness',
    reflectionRadianceCacheMinTraceDistance: 'reflectionProbeCacheMinTraceDistance',
    reflectionRadianceCacheReprojectionRadiusScale: 'reflectionProbeCacheReprojectionRadiusScale',
    reflectionRadianceCacheRoughnessFadeLength: 'reflectionProbeCacheRoughnessFadeLength',
    reflectionRadianceCacheStochasticInterpolation: 'reflectionProbeCacheStochasticInterpolation',
    reflectionTranslucencyRadianceCache: 'reflectionTranslucencyProbeCache',
    renderCurve: 'curveDrawing',
    renderCurveRasterMinCoverage: 'curveDrawingMinCoverage',
    renderCurveRasterNumBinners: 'curveDrawingBinnerCount',
    renderCurveRasterNumRasterizers: 'curveDrawingRasterizerCount',
    renderCurveSwRaster: 'curveDrawingSoftwareRaster',
    reservoirGatherBilateralFilter: 'resampledGatherBilateralFilter',
    reservoirGatherBilateralFilterDepthWeightScale:
      'resampledGatherBilateralFilterDepthWeightScale',
    reservoirGatherBilateralFilterNormalAngleThresholdScale:
      'resampledGatherBilateralFilterNormalAngleThresholdScale',
    reservoirGatherBilateralFilterNumSamples: 'resampledGatherBilateralFilterNumSamples',
    reservoirGatherBilateralFilterSpatialKernelRadius:
      'resampledGatherBilateralFilterSpatialKernelRadius',
    reservoirGatherBilateralFilterStrongBlurVarianceThreshold:
      'resampledGatherBilateralFilterStrongBlurVarianceThreshold',
    reservoirGatherClearHistoryEveryFrame: 'resampledGatherClearHistoryEveryFrame',
    reservoirGatherDownsampleFactor: 'resampledGatherDownsampleFactor',
    reservoirGatherFixedJitterIndex: 'resampledGatherFixedJitterIndex',
    reservoirGatherMaxRayIntensity: 'resampledGatherMaxRayIntensity',
    reservoirGatherResamplingAngleThreshold: 'resampledGatherResamplingAngleThreshold',
    reservoirGatherResamplingDepthErrorThreshold: 'resampledGatherResamplingDepthErrorThreshold',
    reservoirGatherShortRangeAO: 'resampledGatherNearOcclusion',
    reservoirGatherShortRangeAOMaxScreenTraceFraction:
      'resampledGatherNearOcclusionMaxScreenTraceFraction',
    reservoirGatherSpatialResampling: 'resampledGatherSpatialResampling',
    reservoirGatherSpatialResamplingKernelRadius: 'resampledGatherSpatialResamplingKernelRadius',
    reservoirGatherSpatialResamplingNumPasses: 'resampledGatherSpatialResamplingNumPasses',
    reservoirGatherSpatialResamplingNumSamples: 'resampledGatherSpatialResamplingNumSamples',
    reservoirGatherSpatialResamplingOcclusionScreenTraceDistance:
      'resampledGatherSpatialResamplingOcclusionScreenTraceDistance',
    reservoirGatherTemporal: 'resampledGatherTemporal',
    reservoirGatherTemporalDistanceThreshold: 'resampledGatherTemporalDistanceThreshold',
    reservoirGatherTemporalMaxFramesAccumulated: 'resampledGatherTemporalMaxFramesAccumulated',
    reservoirGatherTemporalResampling: 'resampledGatherTemporalResampling',
    reservoirGatherTemporalResamplingResetHistory: 'resampledGatherTemporalResamplingResetHistory',
    reservoirGatherUpsampleKernelSize: 'resampledGatherUpsampleKernelSize',
    reservoirGatherUpsampleMethod: 'resampledGatherUpsampleMethod',
    reservoirGatherUpsampleNumSamples: 'resampledGatherUpsampleNumSamples',
    reservoirGatherValidateTemporalReservoirsEveryNFrames:
      'resampledGatherValidateTemporalReservoirsEveryNFrames',
    runtimeMeshCards: 'runtimeMeshImprints',
    runtimeMeshDistanceFields: 'runtimeMeshFields',
    sampledLightsLightingChannels: 'sampledLightsLightGroups',
    sampledLightsPowerDeltaLightFunctions: 'sampledLightsPowerDeltaLightPatterns',
    sampledLightsTranslucencyVolume: 'sampledLightsTranslucentLightVolume',
    sampledLightsTranslucencyVolumeDownsample: 'sampledLightsTranslucentLightVolumeDownsample',
    sampledLightsTranslucencyVolumeGuideByHistory:
      'sampledLightsTranslucentLightVolumeGuideByHistory',
    sampledLightsTranslucencyVolumeMinSampleWeight:
      'sampledLightsTranslucentLightVolumeMinSampleWeight',
    sampledLightsTranslucencyVolumeSamplesPerVoxel:
      'sampledLightsTranslucentLightVolumeSamplesPerVoxel',
    sampledLightsVsmMarkPages: 'sampledLightsPagedShadowMarkPages',
    screenProbeAdaptiveFraction: 'viewProbeAdaptiveFraction',
    screenProbeBentNormal: 'viewProbeBentNormal',
    screenProbeClearHistoryEveryFrame: 'viewProbeClearHistoryEveryFrame',
    screenProbeDebugForceTracesMoving: 'viewProbeDebugForceTracesMoving',
    screenProbeDiffuseIntegralMethod: 'viewProbeDiffuseIntegralMethod',
    screenProbeDisocclusionFraction: 'viewProbeDisocclusionFraction',
    screenProbeDisocclusionMaxFrames: 'viewProbeDisocclusionMaxFrames',
    screenProbeDownsampleFactor: 'viewProbeDownsampleFactor',
    screenProbeExtraAmbientOcclusion: 'viewProbeExtraAmbientOcclusion',
    screenProbeExtraAmbientOcclusionExponent: 'viewProbeExtraAmbientOcclusionExponent',
    screenProbeExtraAmbientOcclusionMaxDistance: 'viewProbeExtraAmbientOcclusionMaxDistance',
    screenProbeFastUpdateFraction: 'viewProbeFastUpdateFraction',
    screenProbeFilteringWaveOps: 'viewProbeFilteringWaveOps',
    screenProbeFixedJitterIndex: 'viewProbeFixedJitterIndex',
    screenProbeFixedStateFrameIndex: 'viewProbeFixedStateFrameIndex',
    screenProbeFullResolutionJitterWidth: 'viewProbeFullResolutionJitterWidth',
    screenProbeFullSkylightLeakingDistance: 'viewProbeFullSkylightLeakingDistance',
    screenProbeGatherDebug: 'viewProbeGatherDebug',
    screenProbeGatherDebugProbePlacement: 'viewProbeGatherDebugProbePlacement',
    screenProbeGatherNumMips: 'viewProbeGatherNumMips',
    screenProbeGatherScale: 'viewProbeGatherScale',
    screenProbeGatherVisualizeTraces: 'viewProbeGatherVisualizeTraces',
    screenProbeGatherVisualizeTracesFreeze: 'viewProbeGatherVisualizeTracesFreeze',
    screenProbeHardwareRayTracing: 'viewProbeHardwareRayTracing',
    screenProbeHardwareRayTracingBias: 'viewProbeHardwareRayTracingBias',
    screenProbeHardwareRayTracingHairBias: 'viewProbeHardwareRayTracingHairBias',
    screenProbeHardwareRayTracingNormalBias: 'viewProbeHardwareRayTracingNormalBias',
    screenProbeHeightFogOnGI: 'viewProbeHeightFogOnGI',
    screenProbeHistoryDepthTestThickness: 'viewProbeHistoryDepthTestThickness',
    screenProbeHistoryDistanceThreshold: 'viewProbeHistoryDistanceThreshold',
    screenProbeHistoryDistanceThresholdForFoliage: 'viewProbeHistoryDistanceThresholdForFoliage',
    screenProbeImportanceIncomingLighting: 'viewProbeImportanceIncomingLighting',
    screenProbeImportanceSampling: 'viewProbeImportanceSampling',
    screenProbeIntegrateDownsampleFactor: 'viewProbeIntegrateDownsampleFactor',
    screenProbeIntegrationTileClassification: 'viewProbeIntegrationTileClassification',
    screenProbeInterpolateDownsampleFactor: 'viewProbeInterpolateDownsampleFactor',
    screenProbeInterpolationDepthWeight: 'viewProbeInterpolationDepthWeight',
    screenProbeInterpolationDepthWeightFallback: 'viewProbeInterpolationDepthWeightFallback',
    screenProbeInterpolationDepthWeightForFoliage: 'viewProbeInterpolationDepthWeightForFoliage',
    screenProbeIrradianceFormat: 'viewProbeIrradianceFormat',
    screenProbeMarkDownsampleFactor: 'viewProbeMarkDownsampleFactor',
    screenProbeMaterialAO: 'viewProbeMaterialAO',
    screenProbeMaxFastUpdate: 'viewProbeMaxFastUpdate',
    screenProbeMaxFramesAccumulated: 'viewProbeMaxFramesAccumulated',
    screenProbeMaxIterations: 'viewProbeMaxIterations',
    screenProbeMaxRayDirections: 'viewProbeMaxRayDirections',
    screenProbeMaxRayIntensity: 'viewProbeMaxRayIntensity',
    screenProbeMaxRoughnessToEvaluateRoughSpecular: 'viewProbeMaxRoughnessToEvaluateRoughSpecular',
    screenProbeMaxRoughnessToEvaluateRoughSpecularForFoliage:
      'viewProbeMaxRoughnessToEvaluateRoughSpecularForFoliage',
    screenProbeMaxTraceDistance: 'viewProbeMaxTraceDistance',
    screenProbeMeshDistanceFieldTrace: 'viewProbeMeshFieldTrace',
    screenProbeMinPdfToTrace: 'viewProbeMinPdfToTrace',
    screenProbeMinTraceDistance: 'viewProbeMinTraceDistance',
    screenProbeNormalThreshold: 'viewProbeNormalThreshold',
    screenProbeNumAdaptiveProbes: 'viewProbeNumAdaptiveProbes',
    screenProbeOcclusionClampScale: 'viewProbeOcclusionClampScale',
    screenProbeOcclusionFoliageStrength: 'viewProbeOcclusionFoliageStrength',
    screenProbeOcclusionForegroundFraction: 'viewProbeOcclusionForegroundFraction',
    screenProbeOcclusionForegroundPower: 'viewProbeOcclusionForegroundPower',
    screenProbeOcclusionHorizonSearch: 'viewProbeOcclusionHorizonSearch',
    screenProbeOcclusionIntensity: 'viewProbeOcclusionIntensity',
    screenProbeOcclusionMaxAlbedo: 'viewProbeOcclusionMaxAlbedo',
    screenProbeOcclusionPyramid: 'viewProbeOcclusionPyramid',
    screenProbeOcclusionSlices: 'viewProbeOcclusionSlices',
    screenProbeOcclusionSlopeCompareToleranceScale: 'viewProbeOcclusionSlopeCompareToleranceScale',
    screenProbeOcclusionSteps: 'viewProbeOcclusionSteps',
    screenProbeOcclusionTemporal: 'viewProbeOcclusionTemporal',
    screenProbeOcclusionVisibilityBitmask: 'viewProbeOcclusionVisibilityBitmask',
    screenProbeProbeRadianceHistory: 'viewProbeRadianceHistory',
    screenProbeQuality: 'viewProbeQuality',
    screenProbeRadianceCache: 'viewProbeCache',
    screenProbeRadianceCacheDownsampleDistance: 'viewProbeCacheDownsampleDistance',
    screenProbeRadianceCacheFilterHitAngle: 'viewProbeCacheFilterHitAngle',
    screenProbeRadianceCacheForceFullUpdate: 'viewProbeCacheForceFullUpdate',
    screenProbeRadianceCacheFramesToKeepProbes: 'viewProbeCacheFramesToKeepProbes',
    screenProbeRadianceCacheHardwareRayTracing: 'viewProbeCacheHardwareRayTracing',
    screenProbeRadianceCacheMipmaps: 'viewProbeCacheMipmaps',
    screenProbeRadianceCacheReprojectionRadiusScale: 'viewProbeCacheReprojectionRadiusScale',
    screenProbeRadianceCacheSkyVisibility: 'viewProbeCacheSkyVisibility',
    screenProbeRadianceCacheSortTraceTiles: 'viewProbeCacheSortTraceTiles',
    screenProbeRadianceCacheSpatialFilter: 'viewProbeCacheSpatialFilter',
    screenProbeRadianceCacheStats: 'viewProbeCacheStats',
    screenProbeRadianceCacheSupersampleDistance: 'viewProbeCacheSupersampleDistance',
    screenProbeRadianceCacheSupersampleTileBrdfThreshold:
      'viewProbeCacheSupersampleTileBrdfThreshold',
    screenProbeRadianceCacheTemporaryAtlasDownsampleFactor:
      'viewProbeCacheTemporaryAtlasDownsampleFactor',
    screenProbeRadianceCacheTraceTiles: 'viewProbeCacheTraceTiles',
    screenProbeRadianceCacheUpdate: 'viewProbeCacheUpdate',
    screenProbeReferenceMode: 'viewProbeExactMode',
    screenProbeRelativeDepthThickness: 'viewProbeRelativeDepthThickness',
    screenProbeRelativeSpeedThreshold: 'viewProbeRelativeSpeedThreshold',
    screenProbes: 'viewProbes',
    screenProbeSceneTraces: 'viewProbeSceneTraces',
    screenProbeScreenTraces: 'viewProbeScreenTraces',
    screenProbeScreenTracesHairBias: 'viewProbeScreenTracesHairBias',
    screenProbeScreenTracesHZBTraversal: 'viewProbeScreenTracesHZBTraversal',
    screenProbeScreenTracesMinimumOccupancy: 'viewProbeScreenTracesMinimumOccupancy',
    screenProbeShortRangeAOApplyDuringIntegration: 'viewProbeNearOcclusionApplyDuringIntegration',
    screenProbeShortRangeAODownsampleFactor: 'viewProbeNearOcclusionDownsampleFactor',
    screenProbeShortRangeAOHardwareRayTracing: 'viewProbeNearOcclusionHardwareRayTracing',
    screenProbeShortRangeAOHardwareRayTracingNormalBias:
      'viewProbeNearOcclusionHardwareRayTracingNormalBias',
    screenProbeShortRangeGI: 'viewProbeNearBounce',
    screenProbeShortRangeGIHistoryDepthTestRelativeThickness:
      'viewProbeNearBounceHistoryDepthTestRelativeThickness',
    screenProbeShortRangeGIMaxRayIntensity: 'viewProbeNearBounceMaxRayIntensity',
    screenProbeShortRangeGIMaxScreenFraction: 'viewProbeNearBounceMaxScreenFraction',
    screenProbeShortRangeOcclusion: 'viewProbeNearOcclusion',
    screenProbeSkipFoliageHits: 'viewProbeSkipFoliageHits',
    screenProbeSkipHairHits: 'viewProbeSkipHairHits',
    screenProbeSkipUnlitHits: 'viewProbeSkipUnlitHits',
    screenProbeSkylightLeakingRoughness: 'viewProbeSkylightLeakingRoughness',
    screenProbeSpatialFilter: 'viewProbeSpatialFilter',
    screenProbeSpatialFilterKernel: 'viewProbeSpatialFilterKernel',
    screenProbeSpatialFilterMaxHitAngle: 'viewProbeSpatialFilterMaxHitAngle',
    screenProbeSpatialFilterPasses: 'viewProbeSpatialFilterPasses',
    screenProbeSpatialFilterPositionWeightScale: 'viewProbeSpatialFilterPositionWeightScale',
    screenProbeSurfaceBias: 'viewProbeSurfaceBias',
    screenProbeTemporal: 'viewProbeTemporal',
    screenProbeTemporalFilterProbes: 'viewProbeTemporalFilterProbes',
    screenProbeTemporalFilterProbesHistoryWeight: 'viewProbeTemporalFilterProbesHistoryWeight',
    screenProbeThicknessCertaintySteps: 'viewProbeThicknessCertaintySteps',
    screenProbeThicknessScaleWithoutField: 'viewProbeThicknessScaleWithoutField',
    screenProbeTileDebugMode: 'viewProbeTileDebugMode',
    screenProbeTracingResolution: 'viewProbeTracingResolution',
    screenProbeTranslucencyReflectionsClipmapFadeSize:
      'viewProbeTranslucencyReflectionsClipmapFadeSize',
    screenProbeTranslucencyReflectionsHizOcclusionTest:
      'viewProbeTranslucencyReflectionsHizOcclusionTest',
    screenProbeTranslucencyReflectionsMarkDownsampleFactor:
      'viewProbeTranslucencyReflectionsMarkDownsampleFactor',
    screenProbeTranslucencyReflectionsRadianceCache: 'viewProbeTranslucencyReflectionsProbeCache',
    screenProbeTwoSidedFoliageBackfaceDiffuse: 'viewProbeTwoSidedFoliageBackfaceDiffuse',
    screenProbeUpdateSpeed: 'viewProbeUpdateSpeed',
    shadeBinningMode: 'shadeBatchMode',
    shadowCacheWpoPrimitives: 'shadowCacheMovedVertexPrimitives',
    shadowCsmCaching: 'shadowCascadeCaching',
    shadowCsmDepthBias: 'shadowCascadeDepthBias',
    shadowCsmMaxCascades: 'shadowCascadeLimit',
    shadowCsmReceiverBias: 'shadowCascadeReceiverBias',
    shadowCsmScrollingOverlapAreaThrottle: 'shadowCascadeScrollOverlapLimit',
    shadowCsmSlopeScaleDepthBias: 'shadowCascadeSlopeBias',
    shadowCsmSplitPenumbraScale: 'shadowCascadeSplitSoftness',
    shadowCsmTransitionScale: 'shadowCascadeBlendScale',
    shadowDynamicResolutionPerVsmBiasHistoryWeight:
      'shadowDynamicResolutionPerPagedShadowBiasHistoryWeight',
    shadowFadeExponent: 'shadowFadeCurve',
    shadowFadeResolution: 'shadowFadeStartSize',
    shadowMaxCsmResolution: 'shadowCascadeMaxResolution',
    shadowMaxPhysicalPages: 'shadowMaxPoolPages',
    shadowMaxSlopeScaleDepthBias: 'shadowSlopeBiasCap',
    shadowPointLightDepthBias: 'shadowPointDepthOffset',
    shadowPointLightSlopeScaleDepthBias: 'shadowPointSlopeOffset',
    shadowSmrtExtrapolateMaxSlopeDirectional: 'shadowMarchExtrapolateMaxSlopeDirectional',
    shadowSmrtExtrapolateMaxSlopeLocal: 'shadowMarchExtrapolateMaxSlopeLocal',
    shadowSmrtMaxRayAngleFromLight: 'shadowMarchMaxRayAngleFromLight',
    shadowSmrtMaxSlopeBiasLocal: 'shadowMarchMaxSlopeBiasLocal',
    shadowSmrtRayLengthScaleDirectional: 'shadowMarchRayLengthScaleDirectional',
    shadowSmrtSamplesPerRayHair: 'shadowMarchSamplesPerRayHair',
    shadowSmrtTexelDitherScaleDirectional: 'shadowMarchTexelDitherScaleDirectional',
    shadowSmrtTexelDitherScaleLocal: 'shadowMarchTexelDitherScaleLocal',
    shadowSpotLightDepthBias: 'shadowSpotDepthOffset',
    shadowSpotLightReceiverBias: 'shadowSpotReceiverOffset',
    shadowSpotLightTransitionScale: 'shadowSpotBlendScale',
    shadowTransitionScale: 'shadowBlendScale',
    singleLayerWater: 'thinWater',
    singleLayerWaterCloudShadow: 'thinWaterCloudShadow',
    singleLayerWaterDepthPrepass: 'thinWaterDepthPrepass',
    singleLayerWaterDistanceFieldShadow: 'thinWaterFieldShadow',
    singleLayerWaterOptimizedClear: 'thinWaterOptimizedClear',
    singleLayerWaterReflection: 'thinWaterReflection',
    singleLayerWaterReflectionCheckerboard: 'thinWaterReflectionCheckerboard',
    singleLayerWaterReflectionDenoising: 'thinWaterReflectionDenoising',
    singleLayerWaterReflectionDownsample: 'thinWaterReflectionDownsample',
    singleLayerWaterReflectionReconstruction: 'thinWaterReflectionReconstruction',
    singleLayerWaterReflectionTemporal: 'thinWaterReflectionTemporal',
    singleLayerWaterRefractionCulling: 'thinWaterRefractionCulling',
    singleLayerWaterRefractionDepthCulling: 'thinWaterRefractionDepthCulling',
    singleLayerWaterRefractionDepthCullingFadeRange: 'thinWaterRefractionDepthCullingFadeRange',
    singleLayerWaterRefractionDistanceCulling: 'thinWaterRefractionDistanceCulling',
    singleLayerWaterRefractionDistanceCullingFadeRange:
      'thinWaterRefractionDistanceCullingFadeRange',
    singleLayerWaterRefractionDownsample: 'thinWaterRefractionDownsample',
    singleLayerWaterRefractionFresnelCulling: 'thinWaterRefractionFresnelCulling',
    singleLayerWaterRefractionFresnelCullingFadeRange: 'thinWaterRefractionFresnelCullingFadeRange',
    singleLayerWaterShadersSupportDistanceFieldShadow: 'thinWaterShadersSupportFieldShadow',
    singleLayerWaterShadersSupportVsmFiltering: 'thinWaterShadersSupportPagedShadowFiltering',
    singleLayerWaterTiledComposite: 'thinWaterTiledComposite',
    singleLayerWaterTiledSceneColorCopy: 'thinWaterTiledSceneColorCopy',
    singleLayerWaterUnderwaterFogWhenCameraIsAboveWater:
      'thinWaterUnderwaterFogWhenCameraIsAboveWater',
    singleLayerWaterUnderwaterPreciseTraceDistance: 'thinWaterUnderwaterPreciseTraceDistance',
    singleLayerWaterUnderwaterTest: 'thinWaterUnderwaterTest',
    singleLayerWaterUnderwaterTraceDistance: 'thinWaterUnderwaterTraceDistance',
    singleLayerWaterVelocityOutputPass: 'thinWaterVelocityOutputPass',
    singleLayerWaterVsmFiltering: 'thinWaterPagedShadowFiltering',
    singleLayerWaterWaveOps: 'thinWaterWaveOps',
    skyLightCaptureLodDistanceScale: 'skyLightCaptureDetailDistanceScale',
    skyLightCubemapMaxResolution: 'skyLightCubemapSizeLimit',
    stochasticLightingFixedStateFrameIndex: 'randomLightingFrozenFrame',
    streamingBandwidthLimit: 'streamingByteRateLimit',
    streamingMaxPendingPages: 'streamingPendingPageLimit',
    streamingNumRetries: 'streamingRetryCount',
    surfaceCacheAllowCardDownsampleFromSelf: 'surfaceAtlasAllowImprintDownsampleFromSelf',
    surfaceCacheAllowCardSharing: 'surfaceAtlasAllowImprintSharing',
    surfaceCacheAtlasSize: 'surfaceAtlasSize',
    surfaceCacheCaptureLodScaleFactor: 'surfaceAtlasCaptureLodScaleFactor',
    surfaceCacheCardCaptureEnableInvalidation: 'surfaceAtlasImprintCaptureEnableInvalidation',
    surfaceCacheCardCaptureFactor: 'surfaceAtlasImprintCaptureFactor',
    surfaceCacheCardCaptureMargin: 'surfaceAtlasImprintCaptureMargin',
    surfaceCacheCardCaptureRefreshFraction: 'surfaceAtlasImprintCaptureRefreshFraction',
    surfaceCacheCardCapturesPerFrame: 'surfaceAtlasImprintCapturesPerFrame',
    surfaceCacheCardFixedDebugResolution: 'surfaceAtlasImprintFixedDebugResolution',
    surfaceCacheCardMaxResolution: 'surfaceAtlasImprintMaxResolution',
    surfaceCacheCardMaxTexelDensity: 'surfaceAtlasImprintMaxTexelDensity',
    surfaceCacheCardMinResolution: 'surfaceAtlasImprintMinResolution',
    surfaceCacheCardTexelDensityScale: 'surfaceAtlasImprintTexelDensityScale',
    surfaceCacheCompress: 'surfaceAtlasCompress',
    surfaceCacheCursorCard: 'surfaceAtlasCursorImprint',
    surfaceCacheCursorCardLayer: 'surfaceAtlasCursorImprintLayer',
    surfaceCacheDiffuseColorBoost: 'surfaceAtlasDiffuseColorBoost',
    surfaceCacheDilationMode: 'surfaceAtlasDilationMode',
    surfaceCacheDirectLighting: 'surfaceAtlasDirectLighting',
    surfaceCacheDirectLightingBatchShadows: 'surfaceAtlasDirectLightingBatchShadows',
    surfaceCacheDirectLightingCloudTransmittance: 'surfaceAtlasDirectLightingCloudTransmittance',
    surfaceCacheDirectLightingCullToTileDepthRange:
      'surfaceAtlasDirectLightingCullToTileDepthRange',
    surfaceCacheDirectLightingGlobalSdfShadowRayBias:
      'surfaceAtlasDirectLightingGlobalSdfShadowRayBias',
    surfaceCacheDirectLightingHardwareRayTracing: 'surfaceAtlasDirectLightingHardwareRayTracing',
    surfaceCacheDirectLightingHardwareRayTracingAdaptiveShadowTracing:
      'surfaceAtlasDirectLightingHardwareRayTracingAdaptiveShadowTracing',
    surfaceCacheDirectLightingHardwareRayTracingEndBias:
      'surfaceAtlasDirectLightingHardwareRayTracingEndBias',
    surfaceCacheDirectLightingHardwareRayTracingForceTwoSided:
      'surfaceAtlasDirectLightingHardwareRayTracingForceTwoSided',
    surfaceCacheDirectLightingHardwareRayTracingShadowRayBias:
      'surfaceAtlasDirectLightingHardwareRayTracingShadowRayBias',
    surfaceCacheDirectLightingMaxLightsPerTile: 'surfaceAtlasDirectLightingMaxLightsPerTile',
    surfaceCacheDirectLightingMeshSdfShadowRayBias:
      'surfaceAtlasDirectLightingMeshSdfShadowRayBias',
    surfaceCacheDirectLightingOffscreenShadowingTraceMeshSdfs:
      'surfaceAtlasDirectLightingOffscreenShadowingTraceMeshSdfs',
    surfaceCacheDirectLightingStochastic: 'surfaceAtlasDirectLightingStochastic',
    surfaceCacheDirectLightingStochasticMinWeight: 'surfaceAtlasDirectLightingStochasticMinWeight',
    surfaceCacheDirectLightingStochasticSamplePerTexel:
      'surfaceAtlasDirectLightingStochasticSamplePerTexel',
    surfaceCacheDirectLightingStochasticTemporal: 'surfaceAtlasDirectLightingStochasticTemporal',
    surfaceCacheDirectLightingStochasticTemporalMaxFramesAccumulated:
      'surfaceAtlasDirectLightingStochasticTemporalMaxFramesAccumulated',
    surfaceCacheDirectLightingStochasticTemporalNeighborhoodClampScale:
      'surfaceAtlasDirectLightingStochasticTemporalNeighborhoodClampScale',
    surfaceCacheDirectLightingUpdateFactor: 'surfaceAtlasDirectLightingUpdateFactor',
    surfaceCacheFastCameraMode: 'surfaceAtlasFastCameraMode',
    surfaceCacheFeedback: 'surfaceAtlasFeedback',
    surfaceCacheFeedbackHiResLevelBias: 'surfaceAtlasFeedbackHiResLevelBias',
    surfaceCacheFeedbackMinPageHits: 'surfaceAtlasFeedbackMinPageHits',
    surfaceCacheFeedbackResLevelBias: 'surfaceAtlasFeedbackResLevelBias',
    surfaceCacheFeedbackTileSize: 'surfaceAtlasFeedbackTileSize',
    surfaceCacheFeedbackUniqueElements: 'surfaceAtlasFeedbackUniqueElements',
    surfaceCacheForceEvictHiResPages: 'surfaceAtlasForceEvictHiResPages',
    surfaceCacheFreeze: 'surfaceAtlasFreeze',
    surfaceCacheFreezeUpdateFrame: 'surfaceAtlasFreezeUpdateFrame',
    surfaceCacheGpuDrivenUpdate: 'surfaceAtlasGpuDrivenUpdate',
    surfaceCacheHardwareRayTracingAvoidSelfIntersections:
      'surfaceAtlasHardwareRayTracingAvoidSelfIntersections',
    surfaceCacheHardwareRayTracingMaxIterations: 'surfaceAtlasHardwareRayTracingMaxIterations',
    surfaceCacheHardwareRayTracingMeshSectionVisibilityTest:
      'surfaceAtlasHardwareRayTracingMeshSectionVisibilityTest',
    surfaceCacheHardwareRayTracingMinTraceDistanceToSampleSurfaceCache:
      'surfaceAtlasHardwareRayTracingMinTraceDistanceToSampleSurfaceAtlas',
    surfaceCacheHardwareRayTracingSkipBackFaceHitDistance:
      'surfaceAtlasHardwareRayTracingSkipBackFaceHitDistance',
    surfaceCacheHardwareRayTracingSkipTwoSidedHitDistance:
      'surfaceAtlasHardwareRayTracingSkipTwoSidedHitDistance',
    surfaceCacheHardwareRayTracingSurfaceCacheSamplingDepthBias:
      'surfaceAtlasHardwareRayTracingSurfaceAtlasSamplingDepthBias',
    surfaceCacheLightingFeedback: 'surfaceAtlasLightingFeedback',
    surfaceCacheLightingForceFullUpdate: 'surfaceAtlasLightingForceFullUpdate',
    surfaceCacheLightingMaxDistanceFromFrustumToPrioritize:
      'surfaceAtlasLightingMaxDistanceFromFrustumToPrioritize',
    surfaceCacheLightingQuality: 'surfaceAtlasLightingQuality',
    surfaceCacheLightingStats: 'surfaceAtlasLightingStats',
    surfaceCacheLightingUpdateSpeed: 'surfaceAtlasLightingUpdateSpeed',
    surfaceCacheMeshCardsCullFaces: 'surfaceAtlasMeshImprintsCullFaces',
    surfaceCacheMeshCardsMinSize: 'surfaceAtlasMeshImprintsMinSize',
    surfaceCacheNumFramesToKeepUnusedPages: 'surfaceAtlasNumFramesToKeepUnusedPages',
    surfaceCacheOrthographicCardMinResolution: 'surfaceAtlasOrthographicImprintMinResolution',
    surfaceCachePropagateGlobalLightingChange: 'surfaceAtlasPropagateGlobalLightingChange',
    surfaceCacheRadiosity: 'surfaceAtlasRadiosity',
    surfaceCacheRadiosityDistanceFieldSurfaceBias: 'surfaceAtlasRadiosityDistanceFieldSurfaceBias',
    surfaceCacheRadiosityDistanceFieldSurfaceSlopeBias:
      'surfaceAtlasRadiosityDistanceFieldSurfaceSlopeBias',
    surfaceCacheRadiosityHardwareRayTracing: 'surfaceAtlasRadiosityHardwareRayTracing',
    surfaceCacheRadiosityHardwareRayTracingBias: 'surfaceAtlasRadiosityHardwareRayTracingBias',
    surfaceCacheRadiosityHardwareRayTracingNormalBias:
      'surfaceAtlasRadiosityHardwareRayTracingNormalBias',
    surfaceCacheRadiosityHemisphereProbeResolution:
      'surfaceAtlasRadiosityHemisphereProbeResolution',
    surfaceCacheRadiosityMaxRayIntensity: 'surfaceAtlasRadiosityMaxRayIntensity',
    surfaceCacheRadiosityProbeOcclusion: 'surfaceAtlasRadiosityProbeOcclusion',
    surfaceCacheRadiosityProbeOcclusionStrength: 'surfaceAtlasRadiosityProbeOcclusionStrength',
    surfaceCacheRadiosityProbePlaneWeighting: 'surfaceAtlasRadiosityProbePlaneWeighting',
    surfaceCacheRadiosityProbePlaneWeightingDepthScale:
      'surfaceAtlasRadiosityProbePlaneWeightingDepthScale',
    surfaceCacheRadiosityProbeSpacing: 'surfaceAtlasRadiosityProbeSpacing',
    surfaceCacheRadiositySpatialFilterProbes: 'surfaceAtlasRadiositySpatialFilterProbes',
    surfaceCacheRadiositySpatialFilterProbesKernelSize:
      'surfaceAtlasRadiositySpatialFilterProbesKernelSize',
    surfaceCacheRadiosityTemporal: 'surfaceAtlasRadiosityTemporal',
    surfaceCacheRadiosityTemporalFixedJitterIndex: 'surfaceAtlasRadiosityTemporalFixedJitterIndex',
    surfaceCacheRadiosityTemporalMaxFramesAccumulated:
      'surfaceAtlasRadiosityTemporalMaxFramesAccumulated',
    surfaceCacheRadiosityUpdateFactor: 'surfaceAtlasRadiosityUpdateFactor',
    surfaceCacheRadiosityVisualizeProbeRadius: 'surfaceAtlasRadiosityVisualizeProbeRadius',
    surfaceCacheRadiosityVisualizeProbes: 'surfaceAtlasRadiosityVisualizeProbes',
    surfaceCacheRadiosityVisualizeProbesShowInvalid:
      'surfaceAtlasRadiosityVisualizeProbesShowInvalid',
    surfaceCacheRecaptureEveryFrame: 'surfaceAtlasRecaptureEveryFrame',
    surfaceCacheRemovesPerFrame: 'surfaceAtlasRemovesPerFrame',
    surfaceCacheResampleLighting: 'surfaceAtlasResampleLighting',
    surfaceCacheReset: 'surfaceAtlasReset',
    surfaceCacheResetEveryNthFrame: 'surfaceAtlasResetEveryNthFrame',
    surfaceCacheResolution: 'surfaceAtlasResolution',
    surfaceCacheSceneDetail: 'surfaceAtlasSceneDetail',
    surfaceCacheSceneStats: 'surfaceAtlasSceneStats',
    surfaceCacheUpdateViewOrigin: 'surfaceAtlasUpdateViewOrigin',
    surfaceCacheViewCards: 'surfaceAtlasViewImprints',
    surfaceCacheViewOriginDistanceThreshold: 'surfaceAtlasViewOriginDistanceThreshold',
    surfaceCacheViewTiles: 'surfaceAtlasViewTiles',
    surfaceCacheVisualizePrimitiveGroups: 'surfaceAtlasVisualizePrimitiveGroups',
    targetFps: 'motionBlurTargetFrameRate',
    toonProfileResolution: 'toonRampSize',
    toonUnifiedDiffuse: 'toonSingleDiffuse',
    translucencyGi: 'translucentBounce',
    translucencyGiEndDistance: 'translucentBounceEndDistance',
    translucencyGiGridCenterOffsetFromDepthBuffer:
      'translucentBounceGridCenterOffsetFromDepthBuffer',
    translucencyGiGridDistributionLogZOffset: 'translucentBounceGridDistributionLogZOffset',
    translucencyGiGridDistributionLogZScale: 'translucentBounceGridDistributionLogZScale',
    translucencyGiGridDistributionZScale: 'translucentBounceGridDistributionZScale',
    translucencyGiGridPixelSize: 'translucentBounceGridPixelSize',
    translucencyGiHardwareRayTracing: 'translucentBounceHardwareRayTracing',
    translucencyGiLightingDataFormat: 'translucentBounceLightingDataFormat',
    translucencyGiMaxRayIntensity: 'translucentBounceMaxRayIntensity',
    translucencyGiOffsetThresholdToAcceptDepthBufferOffset:
      'translucentBounceOffsetThresholdToAcceptDepthBufferOffset',
    translucencyGiRadianceCache: 'translucentBounceProbeCache',
    translucencyGiRadianceCacheClipmapBias: 'translucentBounceProbeCacheClipmapBias',
    translucencyGiRadianceCacheClipmapDistributionBase:
      'translucentBounceProbeCacheClipmapDistributionBase',
    translucencyGiRadianceCacheClipmapWorldExtent: 'translucentBounceProbeCacheClipmapWorldExtent',
    translucencyGiRadianceCacheGridResolution: 'translucentBounceProbeCacheGridResolution',
    translucencyGiRadianceCacheNumMipmaps: 'translucentBounceProbeCacheNumMipmaps',
    translucencyGiRadianceCacheNumProbesToTraceBudget:
      'translucentBounceProbeCacheNumProbesToTraceBudget',
    translucencyGiRadianceCacheProbeAtlasResolutionInProbes:
      'translucentBounceProbeCacheProbeAtlasResolutionInProbes',
    translucencyGiRadianceCacheProbeResolution: 'translucentBounceProbeCacheProbeResolution',
    translucencyGiRadianceCacheReprojectionRadiusScale:
      'translucentBounceProbeCacheReprojectionRadiusScale',
    translucencyGiShareRadianceCacheWithOpaque: 'translucentBounceShareProbeCacheWithOpaque',
    translucencyGiSpatialFilter: 'translucentBounceSpatialFilter',
    translucencyGiSpatialFilterSampleCount: 'translucentBounceSpatialFilterSampleCount',
    translucencyGiSpatialFilterStandardDeviation: 'translucentBounceSpatialFilterStandardDeviation',
    translucencyGiTemporalHistoryWeight: 'translucentBounceTemporalHistoryWeight',
    translucencyGiTemporalJitter: 'translucentBounceTemporalJitter',
    translucencyGiTemporalMaxRayDirections: 'translucentBounceTemporalMaxRayDirections',
    translucencyGiTemporalReprojection: 'translucentBounceTemporalReprojection',
    translucencyGiTraceFromVolume: 'translucentBounceTraceFromVolume',
    translucencyGiTracingResolution: 'translucentBounceTracingResolution',
    translucencyHoldoutLocation: 'translucentHoldoutStage',
    translucencyRefraction: 'translucentRefractionTrace',
    translucencyScreenPercentageBasis: 'translucencyResolutionBasis',
    translucencyVolume: 'translucentLightVolume',
    translucencyVolumeAdaptToPerspective: 'translucentLightVolumeAdaptToPerspective',
    translucencyVolumeBlur: 'translucentLightVolumeBlur',
    translucencyVolumeDebug: 'translucentLightVolumeDebug',
    translucencyVolumeDebugFreezePosition: 'translucentLightVolumeDebugFreezePosition',
    translucencyVolumeDim: 'translucentLightVolumeDim',
    translucencyVolumeFovSnap: 'translucentLightVolumeFovSnap',
    translucencyVolumeHistoryWeight: 'translucentLightVolumeHistoryWeight',
    translucencyVolumeInnerDistance: 'translucentLightVolumeInnerDistance',
    translucencyVolumeMarkVoxels: 'translucentLightVolumeMarkVoxels',
    translucencyVolumeMinFov: 'translucentLightVolumeMinFov',
    translucencyVolumeOuterDistance: 'translucentLightVolumeOuterDistance',
    translucencyVolumePositionOffsetRadius: 'translucentLightVolumePositionOffsetRadius',
    translucencyVolumeTemporal: 'translucentLightVolumeTemporal',
    translucencyVolumeVisualize: 'translucentLightVolumeVisualize',
    translucencyVolumeVisualizeCascadeIndex: 'translucentLightVolumeVisualizeCascadeIndex',
    translucencyVolumeVisualizeRadiusScale: 'translucentLightVolumeVisualizeRadiusScale',
    visualizeCullingMode: 'showCullingMode',
    visualizeHiResSurface: 'showFineSurface',
    visualizeLightShapeFadeDuration: 'lightShapeViewFadeTime',
    visualizeLightShapeMaxDelay: 'lightShapeViewMaxWait',
    visualizeLightShapeMaxDelayDistance: 'lightShapeViewMaxWaitDistance',
    visualizeLightShapeMaxOpacity: 'lightShapeViewMaxOpacity',
    visualizeMaxTraceDistance: 'showTraceDistanceMax',
    visualizeMinTraceDistance: 'showTraceDistanceMin',
    visualizeSceneTraceRadianceCache: 'visualizeSceneTraceProbeCache',
    visualizeSurfaceCacheFeedback: 'visualizeSurfaceAtlasFeedback',
    visualizeToneMap: 'showToneMapped',
    visualizeUseShaderPrintForTraces: 'showTracesInText',
    volumetricFogInjectRaytracedLights: 'volumetricFogTracedLightInjection',
    volumetricFogRectLightTexture: 'volumetricFogAreaLightTexture',
    volumetricLightmap: 'bakedLightVolume',
    volumetricLightmapBrickMemory: 'bakedLightVolumeBrickMemory',
    volumetricLightmapLoadingRange: 'bakedLightVolumeLoadingRange',
    volumetricLightmapVisualize: 'bakedLightVolumeVisualize',
    volumetricLightmapVisualizeMinScreenFraction: 'bakedLightVolumeVisualizeMinScreenFraction',
    volumetricLightmapVisualizeRadiusScale: 'bakedLightVolumeVisualizeRadiusScale',
    contactShadowBendSurfaceThickness: 'contactShadowSurfaceThickness',
    contactShadowBendMaxLights: 'contactShadowMaxLights',
    translucencyLighting: 'litFrom',
    lightingChannels: 'lightGroups',
    lightFunction: 'lightPattern',
    lightFunctionScale: 'lightPatternScale',
    lightFunctionFadeDistance: 'lightPatternFadeDistance',
    lightFunctionDisabledBrightness: 'lightPatternDisabledBrightness',
    lightFunctionConeAngle: 'lightPatternConeAngle',
    distanceFieldShadows: 'fieldShadowCascade',
    distanceFieldShadowDistance: 'fieldShadowDistance',
    distanceFieldShadowTraceDistance: 'fieldShadowTraceDistance',
    distanceFieldShadowRayStartOffsetDepthScale: 'fieldShadowRayStartOffsetDepthScale',
    renderCustomDepth: 'renderMarkedDepth',
    customDepthStencilValue: 'markedDepthStencilValue',
    customDepthStencilWriteMask: 'markedDepthStencilWriteMask',
    inReflectionCaptures: 'inCubeCaptures',
  },
  /** A family of the world's settings, as `Fields.settings` names it. */
  family: {
    customDepth: 'markedDepth',
    distanceFieldOcclusion: 'fieldSkyOcclusion',
    globalDistanceField: 'worldField',
    heterogeneousVolumeRendering: 'densityVolumeRendering',
    lightFunction: 'lightPattern',
    meshDistanceFieldTrace: 'meshFieldTrace',
    reflectionCapture: 'cubeCapture',
    singleLayerWater: 'thinWater',
    surfaceCache: 'surfaceAtlas',
    translucencyGi: 'translucentBounce',
    translucencyVolume: 'translucentLightVolume',
    volumetricLightmap: 'bakedLightVolume',
  },
  /** An engine module, as `world.modules` names it. */
  module: {
    lightFunctions: 'lightPatterns',
    pawn: 'avatar',
    reflectionCaptures: 'cubeCaptures',
    translucencyVolume: 'translucentLightVolume',
    worldPartition: 'worldGrid',
  },
  /** A view mode of `world.diagnostic.mode`. */
  diagnosticMode: {
    'heterogeneous-volumes-dda-marching': 'density-volumes-dda-marching',
    'heterogeneous-volumes-delta-tracking': 'density-volumes-delta-tracking',
    'heterogeneous-volumes-ratio-tracking': 'density-volumes-ratio-tracking',
    'heterogeneous-volumes-sample-majorant': 'density-volumes-sample-majorant',
    'heterogeneous-volumes-sample-majorant-dda': 'density-volumes-sample-majorant-dda',
    'heterogeneous-volumes-sample-marching': 'density-volumes-sample-marching',
    'heterogeneous-volumes-sample-max-majorant': 'density-volumes-sample-max-majorant',
    'heterogeneous-volumes-spectral-ratio-tracking': 'density-volumes-spectral-ratio-tracking',
    'heterogeneous-volumes-tracking-majorant-dda': 'density-volumes-tracking-majorant-dda',
    'radiance-cache-probes': 'probe-cache-probes',
    'radiance-cache-stats': 'probe-cache-stats',
    'sampled-lights-complexity-translucency-volume':
      'sampled-lights-complexity-translucent-light-volume',
    'screen-probe-gather-debug': 'view-probe-gather-debug',
    'screen-probe-history-frames': 'view-probe-history-frames',
    'screen-probe-placement': 'view-probe-placement',
    'screen-probe-tile-stats': 'view-probe-tile-stats',
    'screen-probe-traces': 'view-probe-traces',
    'surface-cache-age': 'surface-atlas-age',
    'surface-cache-albedo': 'surface-atlas-albedo',
    'surface-cache-cards': 'surface-atlas-imprints',
    'surface-cache-depth': 'surface-atlas-depth',
    'surface-cache-direct-lighting-stats': 'surface-atlas-direct-lighting-stats',
    'surface-cache-direct-stats': 'surface-atlas-direct-stats',
    'surface-cache-fill': 'surface-atlas-fill',
    'surface-cache-indirect-stats': 'surface-atlas-indirect-stats',
    'surface-cache-normal': 'surface-atlas-normal',
    'surface-cache-primitive-groups': 'surface-atlas-primitive-groups',
    'surface-cache-scene-stats': 'surface-atlas-scene-stats',
    'virtual-shadow-map-cached-page': 'paged-shadow-map-cached-page',
    'virtual-shadow-map-clipmap-or-mip': 'paged-shadow-map-clipmap-or-mip',
    'virtual-shadow-map-clipmap-virtual-space': 'paged-shadow-map-clipmap-virtual-space',
    'virtual-shadow-map-dirty-page': 'paged-shadow-map-dirty-page',
    'virtual-shadow-map-general-debug': 'paged-shadow-map-general-debug',
    'virtual-shadow-map-gpu-invalidated-page': 'paged-shadow-map-gpu-invalidated-page',
    'virtual-shadow-map-merged-page': 'paged-shadow-map-merged-page',
    'virtual-shadow-map-overdraw': 'paged-shadow-map-overdraw',
    'virtual-shadow-map-ray-count': 'paged-shadow-map-ray-count',
    'virtual-shadow-map-shadow-casters': 'paged-shadow-map-shadow-casters',
    'virtual-shadow-map-shadow-factor': 'paged-shadow-map-shadow-factor',
    'virtual-shadow-map-virtual-page': 'paged-shadow-map-virtual-page',
  },
  /** A material domain, a material graph's (`MaterialGraph`), and the kind of the material of it. */
  materialDomain: {
    lightFunction: 'lightPattern',
  },
  /** The image a scene texture node of a material graph reads (`sceneTexture`, `sceneTextureSize`). */
  sceneTexture: {
    customDepth: 'markedDepth',
  },
  /** A body's collision profile (`CollisionOptions.profile`). */
  collisionProfile: {
    Pawn: 'avatar',
    IgnoreOnlyPawn: 'walkThrough',
    OverlapOnlyPawn: 'avatarZone',
    NoCollision: 'ghost',
    BlockAll: 'solid',
    OverlapAll: 'zone',
    BlockAllDynamic: 'movingSolid',
    OverlapAllDynamic: 'movingZone',
    IgnoreOnlyAvatar: 'walkThrough',
    OverlapOnlyAvatar: 'avatarZone',
    Avatar: 'avatar',
    Spectator: 'observer',
    CharacterMesh: 'avatarSkin',
    PhysicsActor: 'prop',
    Destructible: 'breakable',
    InvisibleWall: 'clearWall',
    InvisibleWallDynamic: 'movingClearWall',
    Trigger: 'trigger',
    Ragdoll: 'ragdoll',
    Vehicle: 'vehicle',
    UI: 'interface',
  },
  /** A collision channel by name (`CollisionOptions.channel`, `responses`, a query's `channels`):
   *  the first eight's, then the six reserved and the fifty a game names, by their number. */
  collisionChannel: /* @__PURE__ */ withNumbered(
    {
      pawn: 'avatar',
      worldStatic: 'scenery',
      worldDynamic: 'mover',
      visibility: 'sight',
      physicsBody: 'prop',
      destructible: 'breakable',
    },
    [
      ['engineTrace', 'reserved', 6],
      ['gameTrace', 'custom', 50],
    ],
  ),
  /** What a body's collision turns on (`CollisionOptions.enabled`). */
  collisionEnabled: {
    noCollision: 'off',
    queryOnly: 'queries',
    physicsOnly: 'simulation',
    queryAndPhysics: 'both',
  },
  /** What a body answers to a channel (`CollisionOptions.responses`, `RESPONSE`). */
  collisionResponse: {
    overlap: 'sense',
    block: 'stop',
  },
  /** A field of a body's collision (`CollisionOptions`), read where it is settled
   *  (`resolveCollision`, `currentKeys`). */
  collisionField: {
    objectType: 'channel',
  },
  /** A field of a physics query's options (`world.raycast` asked of the physics,
   *  `world.physics.overlap`), read where the query is written (`currentKeys`). */
  queryField: {
    channel: 'collision',
    objectTypes: 'channels',
  },
  /** What an overlap query stops at (`OverlapOptions.mode`). */
  overlapMode: {
    blocking: 'stopping',
  },
} as const satisfies Record<string, Readonly<Record<string, string>>>

/** The manifest sections of a cache's sidecar files by the name they had in cache formats 11 and 12,
 *  read under their new one (`PREVIOUS_FORMAT_VERSION`): the file names are in the sections, which
 *  the manifest still holds as they were written. Not a table of `RENAMED`: a page never writes one.
 *  @internal */
export const RENAMED_SIDECARS: Readonly<Record<string, string>> = {
  meshCards: 'meshImprints',
  volumetricLightmap: 'bakedLightVolume',
}

/** The name `section` had in the earlier cache formats, none where it was never renamed. */
export const earlierSidecarKey = (section: string) =>
  Object.keys(RENAMED_SIDECARS).find((old) => RENAMED_SIDECARS[old] === section)

/** What a table of `RENAMED` names. */
export type RenamedKind = keyof typeof RENAMED

/** A name a row of the table of renamed fields gives (`RENAMED.key`). */
type RenamedFieldName = (typeof RENAMED.key)[keyof typeof RENAMED.key]

/** The names of `RENAMED.key` the engine removed since they were given: a field written under one, or under the name it had
 *  before, is said removed and never read (`removedName`). The table keeps their rows: they tell a name removed from one
 *  that never was, and a name no row gives is no name of the list (`RenamedFieldName`, checked where it is written). Held as
 *  names, read with any name a page writes. */
const REMOVED_KEYS: ReadonlySet<string> = /* @__PURE__ */ new Set<string>([
  'viewProbeFullResolutionJitterWidth',
  'viewProbeTemporalFilterProbes',
  'viewProbeTemporalFilterProbesHistoryWeight',
  'surfaceAtlasFeedbackResLevelBias',
  'thinWaterOptimizedClear',
] satisfies RenamedFieldName[])

/** Whether `written`, a field's name, names a field the engine removed (`REMOVED_KEYS`): under the name it last had, or
 *  under one it had before it was renamed. What says so: the rename's notice (`currentKeys`), a family's word of an unknown
 *  setting and the refusal of a setting written by name. */
export const removedName = (written: string) =>
  REMOVED_KEYS.has(written) ||
  (Object.hasOwn(RENAMED.key, written) &&
    REMOVED_KEYS.has((RENAMED.key as Readonly<Record<string, string>>)[written]!))

/** The values renamed, by the field or setting (its new name) that takes them (`renamedValue`).
 *  @internal */
export const RENAMED_VALUES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  litFrom: {
    forward: 'lights',
    volume: 'volumeSurface',
    volumetric: 'volumeMedium',
    volumetricNonDirectional: 'volumeAmbient',
  },
  shadingModel: { singleLayerWater: 'thinWater' },
  finalGatherAlgorithm: { screenProbes: 'viewProbes', irradianceField: 'diffuseGrid' },
  hardwareTraceShadingMode: {
    surfaceCache: 'surfaceAtlas',
    hitLighting: 'hitShading',
    hitLightingForReflections: 'hitShadingForReflections',
  },
  probeCacheIrradianceProbeOffsetMode: { globalDistanceField: 'worldField' },
  sampledLightsShadowMethod: { virtualShadowMap: 'pagedShadowMap' },
  pathTracingDebugView: { LightingChannelMask: 'LightGroupMask' },
}

/** The old names said already, by kind, a plain rename apart from one whose new name held: each is
 *  said once, nothing allocated once it was. */
const said = new Map<string, Set<string>>()
const saidHeld = new Map<string, Set<string>>()

/** Says once that `old`, a name of `what`, is read as `name`; `held` where the new name was given too
 *  and holds, said once apart: a plain rename said already never hides it. A field the engine removed since
 *  (`removedName`) is said removed and left out, its new name never named. */
function say(what: string, old: string, name: string, held = false) {
  const kinds = held ? saidHeld : said
  let names = kinds.get(what)
  if (!names) kinds.set(what, (names = new Set()))
  if (names.has(old)) return
  names.add(old)
  console.warn(
    what === 'key' && removedName(old)
      ? `[trillion3d] "${old}" was removed: left out`
      : held
        ? `[trillion3d] "${old}" is now "${name}", given too: "${name}" holds and "${old}" is left out`
        : `[trillion3d] "${old}" is now "${name}": read as "${name}"`,
  )
}

/** `name` under the name it took where `table`, the names of `what`, renamed it (said once, `say`);
 *  anything else as it came — a field renamed then removed (`removedName`) too, unsaid: its reader refuses it as removed. */
function renamedIn<T>(table: Readonly<Record<string, string>>, what: string, name: T): T {
  if (typeof name !== 'string' || !Object.hasOwn(table, name)) return name
  if (what === 'key' && removedName(name)) return name
  say(what, name, table[name]!)
  return table[name] as T
}

/** `name` under the name it took where `kind`'s table renamed it (said once, `say`); anything else
 *  as it came — a name of no table, a value that is not a name —, for its reader to take or refuse. */
export function renamed<T>(kind: RenamedKind, name: T): T {
  return renamedIn(RENAMED[kind], kind, name)
}

/** The value `value` of the field or setting `field` (its new name) under the name it took, where
 *  the field's values were renamed (`RENAMED_VALUES`, said once); anything else as it came. */
export function renamedValue(field: string, value: unknown): unknown {
  return Object.hasOwn(RENAMED_VALUES, field)
    ? renamedIn(RENAMED_VALUES[field]!, field, value)
    : value
}

/**
 * Gives `proto`, a class's prototype (a node's, a light's, a material's), each field the engine
 * renamed (`RENAMED.key`) that its objects hold under its new name (`holds`: by default a member of
 * `proto`, called once the prototype holds its members; a material's own fields, its field table)
 * under its old one too: an accessor, never enumerable, that says the old name once (`say`) and
 * reads and writes the new member, the value written renamed under it (`renamedValue`) — a page's
 * `mesh.renderCustomDepth = true` is the mesh's `renderMarkedDepth`, never an inert field of its
 * own. A name `proto` holds already, its own or inherited, is left as it is.
 */
export function defineRenamedFields(
  proto: object,
  holds: (name: string) => boolean = (name) => Reflect.has(proto, name),
) {
  for (const [old, name] of Object.entries(RENAMED.key)) {
    if (!holds(name) || old in proto) continue
    Object.defineProperty(proto, old, {
      configurable: true,
      get(this: Record<string, unknown>) {
        say('key', old, name)
        return this[name]
      },
      set(this: Record<string, unknown>, value: unknown) {
        say('key', old, name)
        this[name] = renamedValue(name, value)
      },
    })
  }
}

/** The tables of `RENAMED` whose names are the fields of an object: the objects by name of the
 *  world, a material, a light, a mesh (`key`), a body's collision (`collisionField`) and a physics
 *  query's options (`queryField`), each read apart: a field's name means another thing in each. */
export type RenamedFields = 'key' | 'collisionField' | 'queryField'

/** The name the field `field` of an object by name took (`RENAMED.key`, or the fields of `kind`),
 *  `field` itself where it kept it; nothing said: what `currentKeys` reads `field` as, for a caller
 *  to name the field the page wrote beside it. */
export const currentKey = (field: string, kind: RenamedFields = 'key'): string => {
  const keys: Readonly<Record<string, string>> = RENAMED[kind]
  return Object.hasOwn(keys, field) ? keys[field]! : field
}

/**
 * `options`, an object of fields by name, with each field the engine renamed under its new name
 * (`RENAMED.key`, or the fields of `kind`) and each value renamed under its field (`renamedValue`),
 * each said once; the new name, given too, holds, the old one left out, as is the old name of a field removed since
 * (`removedName`), said removed. `options` itself where none
 * was: no copy, its identity kept, which a page writing the same object each tick allocates nothing
 * for.
 */
export function currentKeys<T extends object>(options: T, kind: RenamedFields = 'key'): T {
  let current: Record<string, unknown> | undefined
  const given = options as Readonly<Record<string, unknown>>
  for (const field in given) {
    if (!Object.hasOwn(given, field)) continue
    const name = currentKey(field, kind)
    // An old name of a field removed since, or the old name given beside its new one, is left out, its value never read.
    if (name !== field && ((kind === 'key' && removedName(field)) || Object.hasOwn(given, name))) {
      current ??= { ...given }
      delete current[field]
      say(kind, field, name, true)
      continue
    }
    const value = given[field]
    const taken = renamedValue(name, value)
    if (name === field && taken === value) continue
    current ??= { ...given }
    if (name !== field) {
      delete current[field]
      say(kind, field, name)
    }
    current[name] = taken
  }
  return (current ?? options) as T
}
