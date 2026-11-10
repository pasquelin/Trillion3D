// The surface cache's capture and lighting kernels fit WebGPU's default limits (`stageLimitsKernels.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createCaptureKernels } from '../../lighting/surfaceCache/copy.ts'
import { createAtlasViewer } from '../../lighting/surfaceCache/debug.ts'
import { CLEAR_BLOCKS_WGSL, ENCODE_WGSL } from '../../lighting/surfaceCache/compressWgsl.ts'
import {
  COPY_COMPRESSED_WGSL,
  COPY_WGSL,
  lightsProgramOf,
  resampleProgramOf,
  resampleLightingProgramOf,
  RESOLVE_WGSL,
} from '../../lighting/surfaceCache/copyWgsl.ts'
import {
  fieldShadowKernels,
  fieldShadowMeshKernel,
  fixedKernels,
  shapedKernels,
  tracedRadiosityKernels,
  tracedShadowKernels,
} from '../../lighting/surfaceCache/lighting/kernels.ts'
import { MESH_SUN_STORAGE_BUFFERS } from '../../lighting/surfaceCache/lighting/meshShadowWgsl.ts'
import { wgslComputeLayout } from './wgslBindings.fixture.ts'
import { storageBufferCount, withinDefaults } from './stageLimits.fixture.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'
import { SURFACE_CACHE_SHADERS as S } from './engineShaders.surfaceCache.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
const RESAMPLE_WGSL = resampleProgramOf(false, WORD_LIGHT_FORMAT)
const RESAMPLE_COMPRESSED_WGSL = resampleProgramOf(true, WORD_LIGHT_FORMAT)
const RESAMPLE_LIGHTING_WGSL = resampleLightingProgramOf(false, WORD_LIGHT_FORMAT)
const RESAMPLE_LIGHTING_COMPRESSED_WGSL = resampleLightingProgramOf(true, WORD_LIGHT_FORMAT)
const LIGHTS_WGSL = lightsProgramOf(WORD_LIGHT_FORMAT)

test("the surface cache's capture kernels and atlas view fit WebGPU's default limits", () => {
  // The kernels of an atlas, plain and compressed, and the viewer are built on their own layouts; the
  // programs declare, beside, every binding they name — the resamples' read library holds layers they never
  // read, the clear of the blocks the pages' lists it does not use.
  const { device, pipelineLayouts: layouts } = fakeDevice()
  const kernels = [false, true].map((compressed) =>
    createCaptureKernels(device, compressed, WORD_LIGHT_FORMAT),
  )
  createAtlasViewer(device)
  withinDefaults(layouts, 'the surface cache')
  for (const [name, text] of [
    ['the resolve', RESOLVE_WGSL],
    ['the resample', RESAMPLE_WGSL],
    ['the resample of a compressed atlas', RESAMPLE_COMPRESSED_WGSL],
    ['the resample of the light', RESAMPLE_LIGHTING_WGSL],
    ['the resample of the light of a compressed atlas', RESAMPLE_LIGHTING_COMPRESSED_WGSL],
    ['the copy', COPY_WGSL],
    ['the copy of a compressed atlas', COPY_COMPRESSED_WGSL],
    ['the encoders of the blocks', ENCODE_WGSL],
    ['the clear of the blocks', CLEAR_BLOCKS_WGSL],
    ['the lights', LIGHTS_WGSL],
  ] as const)
    withinDefaults([wgslComputeLayout(text)], name)
  for (const set of kernels) set.dispose()
})

test("the suns' shadow through the meshes' fields fits the storage buffers a device that grants ten has", () => {
  // The pass that traces the suns binds the lists (one buffer) and the fields (four) beside its five (the tables, the light tiles' counters, the light tiles, the masks and the lights).
  // A device that grants less shadows the suns through the global field (`MESH_SUN_STORAGE_BUFFERS`).
  const granted = { maxStorageBuffersPerShaderStage: MESH_SUN_STORAGE_BUFFERS }
  const { device, pipelineLayouts: layouts } = fakeDevice({ limits: granted })
  fieldShadowMeshKernel(device, 'grey')
  fieldShadowMeshKernel(device, 'colour')
  fieldShadowKernels(device, 'grey')
  assert.ok(layouts.length > 0)
  for (const layout of layouts)
    assert.ok((storageBufferCount(layout) ?? 0) <= MESH_SUN_STORAGE_BUFFERS)
  assert.equal(
    maxOf(layouts.map((layout) => storageBufferCount(layout) ?? 0)),
    MESH_SUN_STORAGE_BUFFERS,
  )
})

test("the surface cache's lighting kernels fit WebGPU's default limits", () => {
  // The kernels are built on their own layouts, the ray of the radiosity binding the cache's read library, the
  // global field, the sky and the object grid: the most of any program of the cache. The programs declare, beside,
  // every binding they name, those the layouts leave out — two layers a trace never reads — counted too.
  const { device, pipelineLayouts: layouts } = fakeDevice({
    features: ['texture-formats-tier1'],
  })
  // The light stored in each of its formats: the layers a pass binds change their sample type and storage format, never their count.
  for (const light of ['r32uint', 'rg11b10ufloat', 'rgba16float', 'rgba32float'] as const) {
    fixedKernels(device, 'grey', light)
    fixedKernels(device, 'colour', light)
    tracedRadiosityKernels(device, light)
    shapedKernels(device, 8, false, light)
    shapedKernels(device, 8, true, light)
  }
  // The kernels that cast rays through triangles, the shadows' and the radiosity's: the trace binds the scene trace's group
  // beside its own, its own with the cut's tables.
  tracedShadowKernels(device, 'grey')
  tracedShadowKernels(device, 'colour')
  withinDefaults(layouts, 'the surface cache lighting')
  for (const [name, text] of [
    ['the update context', S.SURFACE_CACHE_CONTEXT_WGSL],
    ['the pages cut into tiles', S.SURFACE_CACHE_SPLICE_WGSL],
    ['the depth ranges of the tiles', S.SURFACE_CACHE_TILE_DEPTH_RANGE],
    ['the lights of the tiles', S.SURFACE_CACHE_CULL],
    ['the counters of the light tiles', S.SURFACE_CACHE_LIGHT_TILE_COUNTS],
    ['the light tiles compacted', S.SURFACE_CACHE_LIGHT_TILE_COMPACT],
    ['the direct light', S.SURFACE_CACHE_DIRECT_WGSL],
    ['the direct light over coloured masks', S.SURFACE_CACHE_DIRECT_COLOURED_WGSL],
    ['the shadow masks', S.SURFACE_CACHE_SHADOW_MASK_WGSL],
    [
      'the shadow masks of a light function apart from the atlas',
      S.SURFACE_CACHE_SHADOW_MASK_STANDALONE_WGSL,
    ],
    ['the same, over a map and coloured masks', S.SURFACE_CACHE_SHADOW_MASK_STANDALONE_MAPPED_WGSL],
    ['the shadow masks of the coloured atlas', S.SURFACE_CACHE_SHADOW_MASK_COLOURED_WGSL],
    ['the shadow trace arguments', S.SURFACE_CACHE_SHADOW_ARGS_WGSL],
    ['the shadow trace', S.SURFACE_CACHE_SHADOW_TRACE_WGSL],
    ['the shadow trace over coloured masks', S.SURFACE_CACHE_SHADOW_TRACE_COLOURED_WGSL],
    ['the final light', S.SURFACE_CACHE_COMBINE],
    ['the final light of a compressed atlas', S.SURFACE_CACHE_COMBINE_COMPRESSED],
    ['the radiosity tiles', S.SURFACE_CACHE_RADIOSITY_BUILD_WGSL],
    ['the radiosity trace', S.SURFACE_CACHE_RADIOSITY_TRACE_WGSL],
    ['the radiosity trace through triangles', S.SURFACE_CACHE_RADIOSITY_TRACED_WGSL],
    ['the radiosity filter and harmonics', S.SURFACE_CACHE_RADIOSITY_FILTER_WGSL],
    ['the radiosity integration', S.SURFACE_CACHE_RADIOSITY_INTEGRATE_WGSL],
  ] as const)
    withinDefaults([wgslComputeLayout(text)], name)
})
