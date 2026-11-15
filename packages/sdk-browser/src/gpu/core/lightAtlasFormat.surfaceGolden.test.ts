// The word format, the default of `lightingDataFormat`, changes nothing in the surface cache and the passes that read its light: their
// programs name no word another format writes into them, each word proven named by a program of that format, so the proof follows the
// setting and no edit of the rest of a program moves it; their layouts and the atlases' textures are those they held before the setting
// existed (golden digests). The programs were pinned by digest too, broken by every edit of a reflection or a trace shader (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { digest } from './lightAtlasFormat.digest.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ENGINE_SHADERS } from './engineShaders.fixture.ts'
import { LIGHT_FORMAT_SHADERS } from './engineShaders.lightFormat.fixture.ts'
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

/** The surface cache's programs and those of the passes whose rays read its light at their hits, keyed by name in `ENGINE_SHADERS`, each
 *  as the word format makes it. */
const WORD_PROGRAMS = [
  'REFLECTION_TRACE_SHADER',
  'REFLECTION_TRACE_STATISTICS_SHADER',
  'SURFACE_CACHE_RESOLVE_WGSL',
  'SURFACE_CACHE_RESAMPLE_WGSL',
  'SURFACE_CACHE_RESAMPLE_COMPRESSED_WGSL',
  'SURFACE_CACHE_RESAMPLE_LIGHTING_WGSL',
  'SURFACE_CACHE_RESAMPLE_LIGHTING_COMPRESSED_WGSL',
  'SURFACE_CACHE_COPY_WGSL',
  'SURFACE_CACHE_COPY_COMPRESSED_WGSL',
  'SURFACE_CACHE_LIGHTS_WGSL',
  'SURFACE_CACHE_ENCODE_WGSL',
  'SURFACE_CACHE_CLEAR_BLOCKS_WGSL',
  'SURFACE_CACHE_ATLAS_VIEW_WGSL',
  'SURFACE_CACHE_FEEDBACK_COMPACTION_SHADER',
  'SURFACE_CACHE_CONTEXT_WGSL',
  'SURFACE_CACHE_SPLICE_WGSL',
  'SURFACE_CACHE_DIRECT_WGSL',
  'SURFACE_CACHE_DIRECT_COLOURED_WGSL',
  'SURFACE_CACHE_SHADOW_MASK_WGSL',
  'SURFACE_CACHE_SHADOW_MASK_COLOURED_WGSL',
  'SURFACE_CACHE_SHADOW_ARGS_WGSL',
  'SURFACE_CACHE_SHADOW_TRACE_WGSL',
  'SURFACE_CACHE_SHADOW_TRACE_COLOURED_WGSL',
  'SURFACE_CACHE_STOCHASTIC_GENERATE_WGSL',
  'SURFACE_CACHE_STOCHASTIC_COMPACT_WGSL',
  'SURFACE_CACHE_STOCHASTIC_COMPACT_COLOURED_WGSL',
  'SURFACE_CACHE_STOCHASTIC_SHADE_WGSL',
  'SURFACE_CACHE_STOCHASTIC_SHADE_COLOURED_WGSL',
  'SURFACE_CACHE_STOCHASTIC_TEMPORAL_WGSL',
  'SURFACE_CACHE_RADIOSITY_BUILD_WGSL',
  'SURFACE_CACHE_RADIOSITY_TRACE_WGSL',
  'SURFACE_CACHE_RADIOSITY_TRACED_WGSL',
  'SURFACE_CACHE_RADIOSITY_FILTER_WGSL',
  'SURFACE_CACHE_RADIOSITY_INTEGRATE_WGSL',
  'SURFACE_CACHE_TILE_DEPTH_RANGE',
  'SURFACE_CACHE_CULL',
  'SURFACE_CACHE_LIGHT_TILE_COUNTS',
  'SURFACE_CACHE_LIGHT_TILE_COMPACT',
  'SURFACE_CACHE_COMBINE',
  'SURFACE_CACHE_COMBINE_COMPRESSED',
  'TRANSLUCENCY_GI_TRACE',
  'TRANSLUCENCY_GI_TRACE_PACKED',
  'REFLECTION_TRACE_HARDWARE_SHADER',
  'REFLECTION_TRACE_NATIVE_SHADER',
  'REFLECTION_TRACE_NATIVE_STATISTICS_SHADER',
  'REFLECTION_TRACE_POLYFILL_SHADER',
  'REFLECTION_TRACE_POLYFILL_STATISTICS_SHADER',
  'CACHE_TRACED_PROGRAM',
  'CACHE_TRACE_PROGRAM',
]

/** What another format writes into those programs (`lightAtlasFormat.ts`, `lightWords.ts`): the native format's texel, the value its word
 *  decodes to; the light read as floats where the word reads a word; the final light stored in a float format; the indirect light read and
 *  written in two or three words. Not the native format's language extension, which the packed translucency volume asks for its own texels
 *  (`TRANSLUCENCY_GI_TRACE_PACKED`). */
const OTHER_FORMAT_WORDS: readonly RegExp[] = [
  /vec4f\(unpackLight\(packLight\(/,
  /var (?:scFinalAtlas|directAtlas|cacheFinal|finalAtlas|finalIn):texture_2d<f32>/,
  /var outFinal:texture_storage_2d<(?:rg11b10ufloat|rgba16float|rgba32float),write>/,
  /fn indirectRead\(/,
  /\bindirectWriteInPlace\(/,
]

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

test('the word format names, in the surface cache’s programs and those of the passes that read its light, no word another format writes, each named by a program of that format', () => {
  const others = Object.entries(LIGHT_FORMAT_SHADERS)
    .filter(([name]) => !name.includes(WORD_LIGHT_FORMAT))
    .map(([, text]) => text)
  for (const word of OTHER_FORMAT_WORDS) {
    assert.ok(
      others.some((text) => word.test(text)),
      `${word}, named by a program of another format`,
    )
    for (const name of WORD_PROGRAMS)
      assert.ok(!word.test(ENGINE_SHADERS[name]!), `${word} in ${name}, in the word format`)
  }
})

test('the word format makes the layouts and the atlases’ textures the surface cache held before the setting existed (golden digests)', () => {
  // The direct mesh pass's layout lost the view cascade's subsurface colour, which only its transmission read, never on for the cards, then gave
  // way to the passes' of `fieldShadowWgsl.ts` (`layoutsField`, 30/10); the traced shadows' layouts (`layoutsShadow`) and the traced radiosity's
  // bind the distance field's control block, one word longer (30/10).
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
