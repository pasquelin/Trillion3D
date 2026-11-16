// The density volumes' contract: the reference component's defaults, the refusals, the store
// and the animation.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DENSITY_VOLUME_RULES } from '../../contracts/densityVolumeOptions.ts'
import { resolveSettings } from '../../contracts/settingRules.ts'
import { densityVolumeBounds, resolveDensityVolume } from './contracts.ts'
import { advanceDensityVolumeFrame } from './playback.ts'
import { createSceneDensityVolumeStore } from './store.ts'

test('a volume that names only its source takes the reference component defaults', () => {
  const volume = resolveDensityVolume({ id: 'smoke', source: 3 })
  assert.deepEqual(
    { ...volume, matrix: undefined },
    {
      id: 'smoke',
      source: 3,
      matrix: undefined,
      frame: 0,
      frameRate: 24,
      startFrame: 0,
      endFrame: undefined,
      playing: false,
      looping: false,
      streamingMipBias: 0,
      blockingRequests: false,
      pivotAtCentroid: false,
      stepFactor: 1,
      shadowStepFactor: 2,
      shadowBiasFactor: 0.5,
      lightingDownsampleFactor: 2,
      castShadow: true,
      visible: true,
      holdout: false,
    },
  )
  assert.equal(volume.matrix.length, 16)
})

test('a field that is not what the contract takes is refused by name', () => {
  const refused = (patch: object, field: string) =>
    assert.throws(() => resolveDensityVolume({ id: 'a', source: 0, ...patch }), {
      code: 'INVALID_SCENE_DENSITY_VOLUME',
      message: new RegExp(field),
    })
  refused({ source: -1 }, 'source')
  refused({ matrix: [1, 2] }, 'matrix')
  refused({ frame: -1 }, 'frame')
  refused({ endFrame: 1, startFrame: 2 }, 'endFrame')
  refused({ stepFactor: 0 }, 'stepFactor')
  refused({ lightingDownsampleFactor: 0.5 }, 'lightingDownsampleFactor')
  refused({ playing: 1 }, 'playing')
  assert.throws(() => resolveDensityVolume({ id: '', source: 0 }), {
    code: 'INVALID_SCENE_DENSITY_VOLUME',
  })
})

test('the store refuses a duplicate and an unknown name and counts a change once', () => {
  const store = createSceneDensityVolumeStore()
  store.add({ id: 'a', source: 1 })
  assert.throws(() => store.add({ id: 'a', source: 1 }), {
    code: 'DUPLICATE_SCENE_DENSITY_VOLUME',
  })
  const revision = store.revision
  store.set('a', { source: 1 })
  assert.equal(store.revision, revision)
  store.set('a', { playing: true })
  assert.equal(store.revision, revision + 1)
  assert.throws(() => store.remove('b'), { code: 'UNKNOWN_SCENE_DENSITY_VOLUME' })
})

test('the bounds are the voxels from the corner, or around the centre', () => {
  assert.deepEqual(densityVolumeBounds([4, 6, 8], false), {
    min: [0, 0, 0],
    max: [4, 6, 8],
  })
  assert.deepEqual(densityVolumeBounds([4, 6, 8], true), {
    min: [-2, -3, -4],
    max: [2, 3, 4],
  })
})

test('a playing volume advances by the frame rate, loops or stays within its frames', () => {
  const at = (patch: object) => resolveDensityVolume({ id: 'a', source: 0, ...patch })
  assert.equal(advanceDensityVolumeFrame(at({ frame: 2 }), 10, 1), 2)
  assert.equal(advanceDensityVolumeFrame(at({ frame: 2, playing: true }), 10, 0.25), 8)
  assert.equal(advanceDensityVolumeFrame(at({ frame: 2, playing: true }), 10, 1), 9)
  assert.equal(
    advanceDensityVolumeFrame(at({ frame: 8, playing: true, looping: true }), 10, 0.25),
    4,
  )
})

test('the settings default to the reference cvars', () => {
  assert.deepEqual(resolveSettings(DENSITY_VOLUME_RULES, {}), {
    densityVolumes: true,
    densityVolumesAllowed: true,
    densityVolumesShadows: false,
    densityVolumesShadowsResolution: 512,
    densityVolumesShadowsPrecision: 0,
    densityVolumesShadowsNearClippingDistance: 1,
    densityVolumesShadowsStepSize: 2,
    densityVolumesTranslucency: false,
    densityVolumesVelocity: false,
    densityVolumesComposition: 0,
    densityVolumesDownsampleFactor: 1,
    densityVolumesJitter: true,
    densityVolumesMaxStepCount: 512,
    densityVolumesStepSize: -1,
    densityVolumesShadowStepSize: -1,
    densityVolumesMaxTraceDistance: 30000,
    densityVolumesMaxShadowTraceDistance: 30000,
    densityVolumesLightingCache: 2,
    densityVolumesLightingCacheDownsampleFactor: 0,
    densityVolumesDepthSort: true,
    densityVolumesHeightFog: true,
    densityVolumesVolumetricFog: true,
    densityVolumesFogInscattering: 2,
    densityVolumesIndirectLightingMode: 0,
    densityVolumesIndirectLighting: 0,
    densityVolumesScalability: 3,
    densityVolumesUseExistenceMask: true,
    densityVolumesAmbientOcclusion: false,
    densityVolumesAmbientOcclusionDownsampleFactor: 4,
    densityVolumesAmbientOcclusionRayCountX: 4,
    densityVolumesAmbientOcclusionRayCountY: 4,
    densityVolumesAmbientOcclusionMaxTraceDistance: 1000,
    densityVolumesAmbientOcclusionMaxStepCount: 64,
    densityVolumesPreshading: false,
    densityVolumesPreshadingMipLevel: 0,
    densityVolumesPreshadingPixelFormat: 2,
    densityVolumesPreshadingCLOD: 1,
    densityVolumesCLOD: true,
    densityVolumesCLODBias: 0,
    densityVolumesVolumeResolutionX: 0,
    densityVolumesVolumeResolutionY: 0,
    densityVolumesVolumeResolutionZ: 0,
    densityVolumesLightDirectional: true,
    densityVolumesLightPoint: true,
    densityVolumesLightSpot: true,
    densityVolumesLightRect: true,
    densityVolumesUpsample: 2,
    densityVolumesFilter: 2,
    densityVolumesFilterWidth: 3,
    densityVolumesShadowsPipeline: 0,
    densityVolumesFrustumGrid: true,
    densityVolumesFrustumGridShadingRate: 4,
    densityVolumesFrustumGridNearPlaneDistance: 1,
    densityVolumesFrustumGridFarPlaneDistance: -1,
    densityVolumesFrustumGridDepthSliceCount: 512,
    densityVolumesOrthoGrid: true,
    densityVolumesOrthoGridShadingRate: 4,
    densityVolumesBottomLevelGridResolution: 4,
    densityVolumesIndirectionGrid: true,
    densityVolumesIndirectionGridResolution: 4,
    densityVolumesMinimumVoxelSizeInFrustum: 0.1,
    densityVolumesMinimumVoxelSizeOutsideFrustum: 100,
    densityVolumesFarPlaneAutoTransition: true,
    densityVolumesTopLevelBitmask: false,
    densityVolumesMajorantGrid: true,
    densityVolumesMajorantGridMax: false,
    densityVolumesSparseVoxel: false,
    densityVolumesSparseVoxelGenerationMipBias: 0,
    densityVolumesSparseVoxelPerTileCulling: false,
    densityVolumesSparseVoxelRefinement: false,
    densityVolumesShadowsCameraDownsampleFactor: 2,
    densityVolumesShadowsMaxSampleCount: 8,
    densityVolumesShadowsAbsoluteErrorThreshold: 0,
    densityVolumesShadowsRelativeErrorThreshold: 0.05,
    densityVolumesShadowsUseAdaptiveVolumeShadowCompression: true,
    densityVolumesShadowsDebugTweak: 0,
    densityVolumesShadowsShadingRate: 1,
    densityVolumesShadowsOutOfFrustumShadingRate: 2,
    densityVolumesShadowsJitter: false,
    densityVolumesOrthoGridMaxBottomLevelMemoryInMegabytes: 128,
    densityVolumesFrustumGridMaxBottomLevelMemoryInMegabytes: 128,
    densityVolumesBottomLevelGridHomogeneousAggregation: true,
    densityVolumesBottomLevelGridHomogeneousAggregationThreshold: 0.001,
    densityVolumesShadowsLightDirectional: true,
    densityVolumesShadowsLightPoint: true,
    densityVolumesShadowsLightSpot: true,
    densityVolumesShadowsLightRect: true,
    densityVolumesDebug: 0,
    densityVolumesShadowsType: 1,
    densityVolumesHardwareRayTracing: false,
  })
  assert.throws(() =>
    resolveSettings(DENSITY_VOLUME_RULES, { densityVolumes: 2 as never }),
  )
  assert.throws(() =>
    resolveSettings(DENSITY_VOLUME_RULES, { densityVolumesDownsampleFactor: 9 }),
  )
})
