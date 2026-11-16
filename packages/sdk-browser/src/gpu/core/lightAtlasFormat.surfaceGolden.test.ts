// The surface atlas and the passes that read its light, in the word format, write the text, layouts and textures they held before `lightingDataFormat` moved them: golden digests taken before the setting reached them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { digest } from './lightAtlasFormat.digest.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ENGINE_SHADERS } from './engineShaders.fixture.ts'
import { ensureSurfaceAtlases } from '../../lighting/surfaceAtlas/atlases.ts'
import { createCaptureKernels } from '../../lighting/surfaceAtlas/copy.ts'
import {
  fieldShadowKernels,
  fieldShadowMeshKernel,
  fixedKernels,
  shapedKernels,
  stochasticKernels,
  tracedRadiosityKernels,
  tracedShadowKernels,
} from '../../lighting/surfaceAtlas/lighting/kernels.ts'
import { WORD_LIGHT_FORMAT } from './lightAtlasFormat.ts'

/** Every text of the surface atlas and of the passes whose rays read its light at their hits, keyed by name in `ENGINE_SHADERS`, as the passes held it before the setting existed. */
// The seven REFLECTION_TRACE_* digests are re-pinned: the front layer's traced format went from rg32uint to rgba32uint and the bilateral pass writes the front depth in its third word (`frontLayer.ts`, `bilateralWgsl.ts`, `viewLayout.ts`). Rebuilt on those files as they were at HEAD, the programs give the old digests exactly, so the surface atlas's word format left their text as it was.
// Re-pinned again after other agents changed shared libraries these programs include, none of them in the surface atlas: the direct-lights struct and its GGX energy table (frame/backend/state/lightBufferLayout.ts), the shared `sinFromCosUnclamped` helper (lighting/direct/lightDrawWgsl.ts), the virtual-texture `colorFetch` footprint and `entryLevel` (materials/texture/samplingFootprint.ts), the sky cube's face permutation tables (modules/sky/skyLight/cubeWgsl.ts), the depth pyramid's `hizFoldOf`/`hizCellFurthest` and the view probe's tile word (bounce/viewProbes), plus the front layer's traced format. The cull's group maximum is reduced by `workgroupSumLoop` (the shared de-duplication P1-13, the same computation). The surface atlas's own programs are otherwise unchanged.
// SURFACE_ATLAS_RADIOSITY_FILTER_WGSL is re-pinned: the radiosity's filter lists the declarations its kernels share (`radiosityKernelDeclarations`) before its own, so they come in another order; the declarations are the same.
// Re-pinned 29/10 for the traces the morning's sweeps changed: their shared text, not the surface atlas's word format.
// Re-pinned 30/10: no commit since the last pin touches the surface atlas or `lightAtlasFormat.ts`. The traces' and the passes' texts moved with shared libraries (the distance field's control word `CONTROL.updated`, the reflections' census of steps and screen ends, the traced volumetric fog); `layoutsShadow` and `layoutsRadiosityTraced` with the distance field's control block, one word longer, which they bind.
// Re-pinned 04/11: the lobe traced takes its widths where it is read, so that it keeps its shape under `reflectionSmoothBias` (`reflectionTopLobe`): the rays' lobe alone, not the surface atlas's word format.
// Re-pinned 29/10 for the march's hit, which names the object of the grid whose imprints lit it (`ScHitSurface.instance`): every trace that reads a hit of the field.
// Re-pinned 7/11 for the translucent light volume's trace: the probes it reads of the probe cache stand in the surface's plane (`spCacheRead`, 4198c8631d).
// Re-pinned 29/10 (diff of the generated programs against HEAD): the scene trace's geometry in one buffer and its any-hit test (`stMaskKeeps`, `rays/sceneTrace/sceneMaskWgsl.ts`) changed only the programs that list the scene trace — SURFACE_ATLAS_SHADOW_TRACE*, SURFACE_ATLAS_RADIOSITY_TRACED, REFLECTION_TRACE_HARDWARE_SHADER and CACHE_TRACED_PROGRAM; the others changed for the hit read's `hiRes` argument of `scEvaluate` (every program that lists the surface atlas's hit: SURFACE_ATLAS_RESAMPLE*, TRANSLUCENT_BOUNCE_TRACE*, CACHE_TRACE_PROGRAM), the lobes' `coatSampleAlpha2` (every REFLECTION_TRACE_* shader) and the radiosity trace's comments (SURFACE_ATLAS_RADIOSITY_TRACE_WGSL).
// Re-pinned 01/11, none of it the surface atlas's word format: a box of a walk is tested from where its ray starts (`rayBoxFrom`), in every program that walks the scene's trees; the reflections' scene stage lists its mirror rays for the triangles (`trace/trace.ts`).
// Re-pinned 10/11, none of it the surface atlas's word format: a rect light's barn doors (`rectBarnDoorsWgsl.ts`, read by `rectLightWgsl.ts`, the sampled lights' `lightTraceWgsl.ts` and the ray-traced shadows' `rayTracedWgsl.ts`) and the classic filter's sharpen (`pcfWgsl.ts`), in every program that lights a hit or a texel by the scene's lights.
// Re-pinned 12/11, none of it the surface atlas's word format: a screen hit of a reflection is kept against the depth its march walked (`reflectionKeptDepth`, `lighting/reflections/past.ts`, 45b9f62e8f), so a ray that meets a pane folded into the depth shows that pane: the seven reflection traces alone.
// Re-pinned 12/11, none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` and the cache trace's light codec unmoved since 10/11): ec34fe7008 turned the cache's dither on the noise's clock (`cacheDither` reads `bounce.frame.x` in `CACHE_WORDS_WGSL`), which the cache traces list (`cacheTraceWgsl.ts`) and the translucent bounce's traces through the view probes' cache read (`spCacheRead`).
// Re-pinned 13/11 at 816eb6a440, none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` unmoved since the 12/11 pins), nine digests and no other: the seven REFLECTION_TRACE_* for the reflections' own text — red since the near mirrors' and the screen hits' lots of 13/11 (031c303d3b, e6ed046901, acaa9f563c, fd434671c3, 4f5e6469ef, ea1851206a, 1904a76491 among them), then the accumulation at rest (bd83bc3ac2 the edge read, 03395072c2 the still image's hits, 8a24e92144 the moment carried with the clamp, b92b0af33a the box at rest, all in `REFLECTION_TEMPORAL_WGSL`, which every reflection trace lists); TRANSLUCENT_BOUNCE_TRACE(_PACKED) for the reflection view's structure their view probes' bindings declare (`radianceInverse`, 031c303d3b) and the view probes' blocks (e0f24dc5ac), none of the accumulation's.
// Re-pinned 13/11 at 6e6381fd4a, none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` unmoved), the seven REFLECTION_TRACE_* and no
// other: the reflection of what moves by itself followed whatever the lobe (8c910d4346, `REFLECTION_TEMPORAL_WGSL`) and a ray grazing a mirror traced
// through the meshes' fields past their reach (3f5fbb3a32, `trace/meshesWgsl.ts`), both in the text every reflection trace lists.
// Re-pinned 14/11 at 7185b9f6e1, none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` unmoved), the seven REFLECTION_TRACE_* and no
// other: the transparents' front layer reads its hit at rest unless a see-through surface moves by itself (`reflectionFrontStill`, the third bit of
// `ReflectionView.temporal.w`), in `REFLECTION_TEMPORAL_WGSL`, which every reflection trace lists.
// Re-pinned 14/11, none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` and the cache's layout unmoved since 12/11): a still screen hit is read in the last image at the pixel it was found at, the change of sub-pixel jitter taken out (`stillPast`, `screenPast`, `lighting/bounce/viewProbes/vectorsWgsl.ts`, which `reflectionPast` in `lighting/reflections/past.ts` reads, 2b796b6e3f, 2bd65ce5af): the seven reflection traces alone.
// Re-pinned 14/11 at the head that merged develop (503f27ac39), none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` unmoved on
// either side): the seven REFLECTION_TRACE_* for develop's pin of the still screen hit and the branch's of the front layer at rest (7185b9f6e1) both
// in their text, and the front surface standing pixel by pixel where the layer covering it drew no motion (`frontStillAt`, b3de96b3b7), in
// `REFLECTION_TEMPORAL_WGSL`; TRANSLUCENT_BOUNCE_TRACE(_PACKED) for the view probes' blocks their cache read lists (e0f24dc5ac, 01d9e35bb6,
// 4d04d24b2c, a54455223c); SURFACE_ATLAS_CULL for its rounds of the reduction stopped at the first that picks none (`keepKey`, b194ec7df3), the
// same lights kept in the same order.
// Re-pinned 15/11 at be6fc28ced, none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` unmoved): the seven REFLECTION_TRACE_* and
// no other — the far screen trace reads the screen only on an image whose screen is traced (8ea0aad18f) and is a ray's own, cast unless the
// ray reads the probe cache or the screen walked it as far as the trace looks (be6fc28ced, `lighting/reflections/seen.ts`).
// Re-pinned again at d4e25c7570, the same seven and no other: a hit no imprint lights takes the lit image or the sky's light (7d27e659bd,
// `rayLightWgsl.ts`), and a mirror's screen hit is the screen's (2bfbbb0334, `reflectionSceneAnswers`).
const WORD_PROGRAMS = {
  REFLECTION_TRACE_SHADER: 'f4ab2fb2047da19d',
  REFLECTION_TRACE_STATISTICS_SHADER: '034e00603b830a23',
  SURFACE_ATLAS_RESOLVE_WGSL: '5eb7647790a0b781',
  SURFACE_ATLAS_RESAMPLE_WGSL: 'f251a94f1c7f371c',
  SURFACE_ATLAS_RESAMPLE_COMPRESSED_WGSL: 'ca53ed82efb677b1',
  SURFACE_ATLAS_RESAMPLE_LIGHTING_WGSL: '4183c478e21f2cbe',
  SURFACE_ATLAS_RESAMPLE_LIGHTING_COMPRESSED_WGSL: 'db99617a086255a6',
  SURFACE_ATLAS_COPY_WGSL: 'b7911e82d61f6103',
  SURFACE_ATLAS_COPY_COMPRESSED_WGSL: 'c51c2bfeced1892c',
  SURFACE_ATLAS_LIGHTS_WGSL: 'b4e653e9141b0662',
  SURFACE_ATLAS_ENCODE_WGSL: '698e60b9e535debe',
  SURFACE_ATLAS_CLEAR_BLOCKS_WGSL: '16ab7759053daabd',
  SURFACE_ATLAS_ATLAS_VIEW_WGSL: '703f205f47d1b706',
  SURFACE_ATLAS_FEEDBACK_COMPACTION_SHADER: 'd7d88317e54f0487',
  SURFACE_ATLAS_CONTEXT_WGSL: '1ceaa8e59f4bdf3b',
  SURFACE_ATLAS_SPLICE_WGSL: '4771140dcf5c0bd1',
  SURFACE_ATLAS_DIRECT_WGSL: '70d4ddefb5482b87',
  SURFACE_ATLAS_DIRECT_COLOURED_WGSL: 'bdbc72c75a2d3187',
  SURFACE_ATLAS_SHADOW_MASK_WGSL: 'c7695765ee89d0d3',
  SURFACE_ATLAS_SHADOW_MASK_COLOURED_WGSL: '77a7f980735159db',
  SURFACE_ATLAS_SHADOW_ARGS_WGSL: 'e748644cfeec6aa4',
  SURFACE_ATLAS_SHADOW_TRACE_WGSL: 'd800eb908747fc32',
  SURFACE_ATLAS_SHADOW_TRACE_COLOURED_WGSL: '68fafc3226582cc0',
  SURFACE_ATLAS_STOCHASTIC_GENERATE_WGSL: '7f24a6dc49ea1f0c',
  SURFACE_ATLAS_STOCHASTIC_COMPACT_WGSL: '63623ec4c29fa2bf',
  SURFACE_ATLAS_STOCHASTIC_COMPACT_COLOURED_WGSL: 'b94d4f827513a8f9',
  SURFACE_ATLAS_STOCHASTIC_SHADE_WGSL: '20a00ff1366b5643',
  SURFACE_ATLAS_STOCHASTIC_SHADE_COLOURED_WGSL: 'd9ab808588189017',
  SURFACE_ATLAS_STOCHASTIC_TEMPORAL_WGSL: 'a56b3f99563278ab',
  SURFACE_ATLAS_RADIOSITY_BUILD_WGSL: 'f5b5ddbbc2041500',
  SURFACE_ATLAS_RADIOSITY_TRACE_WGSL: '6811ec81d5255e03',
  SURFACE_ATLAS_RADIOSITY_TRACED_WGSL: '5e42449c65708859',
  SURFACE_ATLAS_RADIOSITY_FILTER_WGSL: 'b4fb5e5496e2e7b5',
  SURFACE_ATLAS_RADIOSITY_INTEGRATE_WGSL: '014b65b2cfb9cc5e',
  SURFACE_ATLAS_TILE_DEPTH_RANGE: '4c5ec16d5eb973a9',
  SURFACE_ATLAS_CULL: '8fc7bfe4185b4983',
  SURFACE_ATLAS_LIGHT_TILE_COUNTS: '0637a1d86f091a1b',
  SURFACE_ATLAS_LIGHT_TILE_COMPACT: '3f284a690974065a',
  SURFACE_ATLAS_COMBINE: 'ea6e1e372eb3d0e2',
  SURFACE_ATLAS_COMBINE_COMPRESSED: 'a201efe327f6d6c7',
  TRANSLUCENT_BOUNCE_TRACE: '86f225a7c3ba5565',
  TRANSLUCENT_BOUNCE_TRACE_PACKED: 'eda8662380fe8361',
  REFLECTION_TRACE_HARDWARE_SHADER: '19795457ee5a7990',
  REFLECTION_TRACE_NATIVE_SHADER: '2ab1585df10cab69',
  REFLECTION_TRACE_NATIVE_STATISTICS_SHADER: '7793d0e194f43fd5',
  REFLECTION_TRACE_POLYFILL_SHADER: '7ab5790dec1fa695',
  REFLECTION_TRACE_POLYFILL_STATISTICS_SHADER: '4b7932991da4c831',
  CACHE_TRACED_PROGRAM: '44f9fbac9c45daaf',
  CACHE_TRACE_PROGRAM: '6930cbdc7fe04ef4',
}

/** The layouts the surface atlas's kernels are made with, and the textures of its atlases, recorded on a device that grants every limit. */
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

test('the word format writes, in the surface atlas and the passes that read it, the text, layouts and textures they held before the setting existed (golden digests)', () => {
  const got = Object.fromEntries(
    Object.keys(WORD_PROGRAMS).map((name) => [name, digest(ENGINE_SHADERS[name])]),
  )
  assert.deepEqual(got, WORD_PROGRAMS)
  // Re-pinned after the cleanup of 28/10 (the cache trace's shared mesh field read, c9's deduplication, the front layer's depth in its
  // traced radiance): the surface atlas's own programs unchanged. Re-pinned after c9's deduplication sweeps of 29/10: the shared helpers
  // (table words, depth, segment-box span, vignette, held layers) declared once, the same operations; the direct mesh pass's layout lost the
  // view cascade's subsurface colour, which only its transmission read, never on for the imprints.
  // Re-pinned for the panes in the imprints and the screen's hits left to the scene trace (5/11): the resolve multiplies an imprint's diffuse colour by the
  // cover its capture wrote (`SURFACE_ATLAS_RESOLVE_WGSL`), the trace leaves a march hit on what the fields hold to the scene (`REFLECTION_TRACE_*`).
  // Re-pinned for the shadows through the distance fields (30/10): the direct light reads the masks alone (no light pattern, cloud, profile or field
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
