// The surface cache and the passes that read its light, in the word format, write the text, layouts and textures they held before `lightingDataFormat` moved them: golden digests taken before the setting reached them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { digest } from './lightAtlasFormat.digest.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ENGINE_SHADERS } from './engineShaders.fixture.ts'
import { ensureSurfaceAtlases } from '../../lighting/surfaceCache/atlases.ts'
import { createCaptureKernels } from '../../lighting/surfaceCache/copy.ts'
import {
  fieldShadowKernels,
  fieldShadowMeshKernel,
  fixedKernels,
  shapedKernels,
  stochasticKernels,
  tracedRadiosityKernels,
  tracedShadowKernels,
} from '../../lighting/surfaceCache/lighting/kernels.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'

/** Every text of the surface cache and of the passes whose rays read its light at their hits, keyed by name in `ENGINE_SHADERS`, as the passes held it before the setting existed. */
// The seven REFLECTION_TRACE_* digests are re-pinned: the front layer's traced format went from rg32uint to rgba32uint and the bilateral pass writes the front depth in its third word (`frontLayer.ts`, `bilateralWgsl.ts`, `viewLayout.ts`). Rebuilt on those files as they were at HEAD, the programs give the old digests exactly, so the surface cache's word format left their text as it was.
// Re-pinned again after other agents changed shared libraries these programs include, none of them in the surface cache: the direct-lights struct and its GGX energy table (frame/backend/state/lightBufferLayout.ts), the shared `sinFromCosUnclamped` helper (lighting/direct/lightDrawWgsl.ts), the virtual-texture `colorFetch` footprint and `entryLevel` (materials/texture/samplingFootprint.ts), the sky cube's face permutation tables (modules/sky/skyLight/cubeWgsl.ts), the depth pyramid's `hizFoldOf`/`hizCellFurthest` and the screen probe's tile word (bounce/screen), plus the front layer's traced format. The cull's group maximum is reduced by `workgroupSumLoop` (the shared de-duplication P1-13, the same computation). The surface cache's own programs are otherwise unchanged.
// SURFACE_CACHE_RADIOSITY_FILTER_WGSL is re-pinned: the radiosity's filter lists the declarations its kernels share (`radiosityKernelDeclarations`) before its own, so they come in another order; the declarations are the same.
// Re-pinned 29/10 for the traces the morning's sweeps changed: their shared text, not the surface cache's word format.
// Re-pinned 30/10: no commit since the last pin touches the surface cache or `lightAtlasFormat.ts`. The traces' and the passes' texts moved with shared libraries (the distance field's control word `CONTROL.updated`, the reflections' census of steps and screen ends, the traced volumetric fog); `layoutsShadow` and `layoutsRadiosityTraced` with the distance field's control block, one word longer, which they bind.
// Re-pinned 04/11: the lobe traced takes its widths where it is read, so that it keeps its shape under `reflectionSmoothBias` (`reflectionTopLobe`): the rays' lobe alone, not the surface cache's word format.
// Re-pinned 29/10 for the march's hit, which names the object of the grid whose cards lit it (`ScHitSurface.instance`): every trace that reads a hit of the field.
// Re-pinned 7/11 for the translucency volume's trace: the probes it reads of the radiance cache stand in the surface's plane (`spCacheRead`, 4198c8631d).
// Re-pinned 29/10 (diff of the generated programs against HEAD): the scene trace's geometry in one buffer and its any-hit test (`stMaskKeeps`, `rays/sceneTrace/sceneMaskWgsl.ts`) changed only the programs that list the scene trace — SURFACE_CACHE_SHADOW_TRACE*, SURFACE_CACHE_RADIOSITY_TRACED, REFLECTION_TRACE_HARDWARE_SHADER and CACHE_TRACED_PROGRAM; the others changed for the hit read's `hiRes` argument of `scEvaluate` (every program that lists the surface cache's hit: SURFACE_CACHE_RESAMPLE*, TRANSLUCENCY_GI_TRACE*, CACHE_TRACE_PROGRAM), the lobes' `coatSampleAlpha2` (every REFLECTION_TRACE_* shader) and the radiosity trace's comments (SURFACE_CACHE_RADIOSITY_TRACE_WGSL).
// Re-pinned 01/11, none of it the surface cache's word format: a box of a walk is tested from where its ray starts (`rayBoxFrom`), in every program that walks the scene's trees; the reflections' scene stage lists its mirror rays for the triangles (`trace/trace.ts`).
const WORD_PROGRAMS = {
  REFLECTION_TRACE_SHADER: 'da8ce46599058617',
  REFLECTION_TRACE_STATISTICS_SHADER: '3ea2153304321d92',
  SURFACE_CACHE_RESOLVE_WGSL: '5eb7647790a0b781',
  SURFACE_CACHE_RESAMPLE_WGSL: 'f251a94f1c7f371c',
  SURFACE_CACHE_RESAMPLE_COMPRESSED_WGSL: 'ca53ed82efb677b1',
  SURFACE_CACHE_RESAMPLE_LIGHTING_WGSL: '4183c478e21f2cbe',
  SURFACE_CACHE_RESAMPLE_LIGHTING_COMPRESSED_WGSL: 'db99617a086255a6',
  SURFACE_CACHE_COPY_WGSL: 'b7911e82d61f6103',
  SURFACE_CACHE_COPY_COMPRESSED_WGSL: 'c51c2bfeced1892c',
  SURFACE_CACHE_LIGHTS_WGSL: 'b4e653e9141b0662',
  SURFACE_CACHE_ENCODE_WGSL: '698e60b9e535debe',
  SURFACE_CACHE_CLEAR_BLOCKS_WGSL: '16ab7759053daabd',
  SURFACE_CACHE_ATLAS_VIEW_WGSL: '703f205f47d1b706',
  SURFACE_CACHE_FEEDBACK_COMPACTION_SHADER: 'd7d88317e54f0487',
  SURFACE_CACHE_CONTEXT_WGSL: '1ceaa8e59f4bdf3b',
  SURFACE_CACHE_SPLICE_WGSL: '4771140dcf5c0bd1',
  SURFACE_CACHE_DIRECT_WGSL: '2cfba0d5c279787f',
  SURFACE_CACHE_DIRECT_COLOURED_WGSL: '44c0e6420a8acd09',
  SURFACE_CACHE_SHADOW_MASK_WGSL: 'cbbd582e42b717b6',
  SURFACE_CACHE_SHADOW_MASK_COLOURED_WGSL: '59c53568a4628532',
  SURFACE_CACHE_SHADOW_ARGS_WGSL: 'e748644cfeec6aa4',
  SURFACE_CACHE_SHADOW_TRACE_WGSL: 'cc8b66ee6e59b7de',
  SURFACE_CACHE_SHADOW_TRACE_COLOURED_WGSL: '3c1c2caf5b4e71cd',
  SURFACE_CACHE_STOCHASTIC_GENERATE_WGSL: '8ad2001552e4fb53',
  SURFACE_CACHE_STOCHASTIC_COMPACT_WGSL: '63623ec4c29fa2bf',
  SURFACE_CACHE_STOCHASTIC_COMPACT_COLOURED_WGSL: 'b94d4f827513a8f9',
  SURFACE_CACHE_STOCHASTIC_SHADE_WGSL: '20a00ff1366b5643',
  SURFACE_CACHE_STOCHASTIC_SHADE_COLOURED_WGSL: 'd9ab808588189017',
  SURFACE_CACHE_STOCHASTIC_TEMPORAL_WGSL: 'a56b3f99563278ab',
  SURFACE_CACHE_RADIOSITY_BUILD_WGSL: 'f5b5ddbbc2041500',
  SURFACE_CACHE_RADIOSITY_TRACE_WGSL: '1f2dbe9d69d29dbd',
  SURFACE_CACHE_RADIOSITY_TRACED_WGSL: 'da8d15e6eddc887c',
  SURFACE_CACHE_RADIOSITY_FILTER_WGSL: 'b4fb5e5496e2e7b5',
  SURFACE_CACHE_RADIOSITY_INTEGRATE_WGSL: '014b65b2cfb9cc5e',
  SURFACE_CACHE_TILE_DEPTH_RANGE: '4c5ec16d5eb973a9',
  SURFACE_CACHE_CULL: 'f05634a7b9fa93b9',
  SURFACE_CACHE_LIGHT_TILE_COUNTS: '0637a1d86f091a1b',
  SURFACE_CACHE_LIGHT_TILE_COMPACT: '3f284a690974065a',
  SURFACE_CACHE_COMBINE: 'ea6e1e372eb3d0e2',
  SURFACE_CACHE_COMBINE_COMPRESSED: 'a201efe327f6d6c7',
  TRANSLUCENCY_GI_TRACE: 'a66501ebd9a6d09e',
  TRANSLUCENCY_GI_TRACE_PACKED: '5d225e698d000810',
  REFLECTION_TRACE_HARDWARE_SHADER: 'e520aa870298079b',
  REFLECTION_TRACE_NATIVE_SHADER: '4934b1f64260adad',
  REFLECTION_TRACE_NATIVE_STATISTICS_SHADER: '1adf67e4de88c1a9',
  REFLECTION_TRACE_POLYFILL_SHADER: 'f87627348901ed46',
  REFLECTION_TRACE_POLYFILL_STATISTICS_SHADER: '812f7ada2a3f8af5',
  CACHE_TRACED_PROGRAM: '693cb7b3411432bd',
  CACHE_TRACE_PROGRAM: 'e7ec83fa5f59c1a1',
}

/** The layouts the surface cache's kernels are made with, and the textures of its atlases, recorded on a device that grants every limit. */
const recorded = () => {
  const limits = {
    maxStorageBuffersPerShaderStage: 64,
    maxStorageTexturesPerShaderStage: 64,
    maxSampledTexturesPerShaderStage: 64,
    maxBindGroups: 8,
    maxBindingsPerBindGroup: 1000,
    maxUniformBuffersPerShaderStage: 32,
  }
  const layoutsOf = (make: (device: GPUDevice) => unknown) => {
    const f = fakeDevice({ limits })
    make(f.device as unknown as GPUDevice)
    return digest(f.bindGroupLayouts.map((layout) => layout.entries))
  }
  const atlasesOf = (compressed: boolean) => {
    const f = fakeDevice()
    ensureSurfaceAtlases(
      undefined,
      f.device as unknown as GPUDevice,
      512,
      256,
      compressed,
      8,
      WORD_LIGHT_FORMAT,
    )
    return digest(f.textures.map((t) => [t.label ?? '', t.size, t.format, t.usage]))
  }
  return {
    layoutsFixedGrey: layoutsOf((d) => fixedKernels(d, 'grey', WORD_LIGHT_FORMAT)),
    layoutsFixedColour: layoutsOf((d) => fixedKernels(d, 'colour', WORD_LIGHT_FORMAT)),
    layoutsField: layoutsOf((d) => {
      fieldShadowKernels(d, 'grey')
      fieldShadowMeshKernel(d, 'grey')
    }),
    layoutsShadow: layoutsOf((d) => tracedShadowKernels(d, 'grey')),
    layoutsRadiosityTraced: layoutsOf((d) => tracedRadiosityKernels(d, WORD_LIGHT_FORMAT)),
    layoutsShaped: layoutsOf((d) => {
      shapedKernels(d, 16, false, WORD_LIGHT_FORMAT)
      shapedKernels(d, 16, true, WORD_LIGHT_FORMAT)
    }),
    layoutsStochastic: layoutsOf((d) => stochasticKernels(d, 'grey', WORD_LIGHT_FORMAT)),
    layoutsCapture: layoutsOf((d) => {
      createCaptureKernels(d, false, WORD_LIGHT_FORMAT)
      createCaptureKernels(d, true, WORD_LIGHT_FORMAT)
    }),
    atlasesfalse: atlasesOf(false),
    atlasestrue: atlasesOf(true),
  }
}

test('the word format writes, in the surface cache and the passes that read it, the text, layouts and textures they held before the setting existed (golden digests)', () => {
  const got = Object.fromEntries(
    Object.keys(WORD_PROGRAMS).map((name) => [name, digest(ENGINE_SHADERS[name])]),
  )
  assert.deepEqual(got, WORD_PROGRAMS)
  // Re-pinned after the cleanup of 28/10 (the cache trace's shared mesh distance-field read, c9's deduplication, the front layer's depth in its
  // traced radiance): the surface cache's own programs unchanged. Re-pinned after c9's deduplication sweeps of 29/10: the shared helpers
  // (table words, depth, segment-box span, vignette, held layers) declared once, the same operations; the direct mesh pass's layout lost the
  // view cascade's subsurface colour, which only its transmission read, never on for the cards.
  // Re-pinned for the panes in the cards and the screen's hits left to the scene trace (5/11): the resolve multiplies a card's diffuse colour by the
  // cover its capture wrote (`SURFACE_CACHE_RESOLVE_WGSL`), the trace leaves a march hit on what the fields hold to the scene (`REFLECTION_TRACE_*`).
  // Re-pinned for the shadows through the distance fields (30/10): the direct light reads the masks alone (no light function, cloud, profile or field
  // binding, no ray of its own), the shadow trace's text is shared with the passes of `fieldShadowWgsl.ts` (the byte answered by `traceAnswer`), and the
  // direct mesh pass's layout gave way to those passes' (`layoutsField`); the traced shadows' layouts (`layoutsShadow`) are unchanged.
  assert.deepEqual(recorded(), {
    layoutsFixedGrey: 'e4010dec0611a24a',
    layoutsFixedColour: 'e4010dec0611a24a',
    layoutsField: 'c8a19d87e4b66a9d',
    layoutsShadow: 'ef257a0b5bbe8268',
    layoutsRadiosityTraced: '04e144a3739a50ce',
    layoutsShaped: 'b6ac6fd920be7f38',
    layoutsStochastic: '1896c80f0db5a6a6',
    layoutsCapture: '6f12f59be6e73943',
    atlasesfalse: '258f71d26e8c25c8',
    atlasestrue: 'f402ebe2d203e0d1',
  })
})
