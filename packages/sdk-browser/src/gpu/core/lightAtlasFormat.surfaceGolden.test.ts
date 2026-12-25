// The word format, the default of `lightDataPacking`, changes nothing in the surface atlas and the passes that read its light. Its words
// are derived from the format table (`lightAtlasFormat.ts`, `lightWords.ts`), never listed by hand: each program another format makes
// binds what its word-format twin binds, the bindings that differ its atlases of light alone, declared in that format's types and in the
// word's by the twin, one law of the table on both sides (`lightAtlasScalar`, `radianceRawFormat`, `diffuseGridFormat`), so a word
// program can neither read a float atlas nor store the native texel, nor store one atlas in another's format; and no word program
// names a function a wider format reads its light through (`lightWordsWgsl`, `indirectWordsWgsl`), each proven named by a program of that
// format. Their layouts and the atlases' textures are those they held before the setting existed (golden digests). The programs were
// pinned by digest too, broken by every edit of a reflection or a trace shader (#1598).
import test from 'node:test'
import assert from 'node:assert/strict'
import { digest } from './lightAtlasFormat.digest.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ENGINE_SHADERS } from './engineShaders.fixture.ts'
import {
  FORMATS,
  formatPrograms,
  LIGHT_FORMAT_SHADERS,
} from './engineShaders.lightFormat.fixture.ts'
import { bindingsOf } from './copyWords.fixture.ts'
import { lightWordsOf, lightWordsWgsl } from './lightWords.ts'
import { indirectWordsWgsl } from '../../lighting/surfaceAtlas/indirectWords.ts'
import { radianceRawFormat } from '../../lighting/bounce/cache/cacheLayout.ts'
import { diffuseGridFormat } from '../../modules/bounce/kit.fixture.ts'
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
import { lightAtlasScalar, WORD_LIGHT_FORMAT, type LightAtlasFormat } from './lightAtlasFormat.ts'

/** The surface atlas's programs and those of the passes whose rays read its light at their hits, keyed by name in `ENGINE_SHADERS`, each
 *  as the word format makes it. */
const WORD_PROGRAMS = [
  'REFLECTION_TRACE_SHADER',
  'REFLECTION_TRACE_STATISTICS_SHADER',
  'SURFACE_ATLAS_RESOLVE_WGSL',
  'SURFACE_ATLAS_RESAMPLE_WGSL',
  'SURFACE_ATLAS_RESAMPLE_COMPRESSED_WGSL',
  'SURFACE_ATLAS_RESAMPLE_LIGHTING_WGSL',
  'SURFACE_ATLAS_RESAMPLE_LIGHTING_COMPRESSED_WGSL',
  'SURFACE_ATLAS_COPY_WGSL',
  'SURFACE_ATLAS_COPY_COMPRESSED_WGSL',
  'SURFACE_ATLAS_LIGHTS_WGSL',
  'SURFACE_ATLAS_ENCODE_WGSL',
  'SURFACE_ATLAS_CLEAR_BLOCKS_WGSL',
  'SURFACE_ATLAS_VIEW_WGSL',
  'SURFACE_ATLAS_FEEDBACK_COMPACTION_SHADER',
  'SURFACE_ATLAS_CONTEXT_WGSL',
  'SURFACE_ATLAS_SPLICE_WGSL',
  'SURFACE_ATLAS_DIRECT_WGSL',
  'SURFACE_ATLAS_DIRECT_COLOURED_WGSL',
  'SURFACE_ATLAS_SHADOW_MASK_WGSL',
  'SURFACE_ATLAS_SHADOW_MASK_COLOURED_WGSL',
  'SURFACE_ATLAS_SHADOW_ARGS_WGSL',
  'SURFACE_ATLAS_SHADOW_TRACE_WGSL',
  'SURFACE_ATLAS_SHADOW_TRACE_COLOURED_WGSL',
  'SURFACE_ATLAS_STOCHASTIC_GENERATE_WGSL',
  'SURFACE_ATLAS_STOCHASTIC_COMPACT_WGSL',
  'SURFACE_ATLAS_STOCHASTIC_COMPACT_COLOURED_WGSL',
  'SURFACE_ATLAS_STOCHASTIC_SHADE_WGSL',
  'SURFACE_ATLAS_STOCHASTIC_SHADE_COLOURED_WGSL',
  'SURFACE_ATLAS_STOCHASTIC_TEMPORAL_WGSL',
  'SURFACE_ATLAS_RADIOSITY_BUILD_WGSL',
  'SURFACE_ATLAS_RADIOSITY_TRACE_WGSL',
  'SURFACE_ATLAS_RADIOSITY_TRACED_WGSL',
  'SURFACE_ATLAS_RADIOSITY_FILTER_WGSL',
  'SURFACE_ATLAS_RADIOSITY_INTEGRATE_WGSL',
  'SURFACE_ATLAS_TILE_DEPTH_RANGE',
  'SURFACE_ATLAS_CULL',
  'SURFACE_ATLAS_LIGHT_TILE_COUNTS',
  'SURFACE_ATLAS_LIGHT_TILE_COMPACT',
  'SURFACE_ATLAS_COMBINE',
  'SURFACE_ATLAS_COMBINE_COMPRESSED',
  'TRANSLUCENT_BOUNCE_TRACE',
  'TRANSLUCENT_BOUNCE_TRACE_PACKED',
  'REFLECTION_TRACE_HARDWARE_SHADER',
  'REFLECTION_TRACE_NATIVE_SHADER',
  'REFLECTION_TRACE_NATIVE_STATISTICS_SHADER',
  'REFLECTION_TRACE_POLYFILL_SHADER',
  'REFLECTION_TRACE_POLYFILL_STATISTICS_SHADER',
  'CACHE_TRACED_PROGRAM',
  'CACHE_TRACE_PROGRAM',
]

/** The types an atlas of light of `format` is declared with, one a law of the format table, in one
 *  order whatever the format: sampled (`lightAtlasScalar`), stored in the format, stored as the
 *  probe cache's raw words (`radianceRawFormat`), or stored as the diffuse grid's maps
 *  (`diffuseGridFormat`). */
const atlasTypes = (format: LightAtlasFormat) => [
  `texture_2d<${lightAtlasScalar(format)}>`,
  `texture_storage_2d<${format},`,
  // The probe cache's raw atlas, the light's words and the ray's distance word in one texel.
  `texture_storage_2d<${radianceRawFormat(format)},`,
  // The irradiance maps, half floats but in single floats where the light is.
  `texture_storage_2d<${diffuseGridFormat(format)},`,
]
/** Whether a binding a program of `format` declares `theirs` and its word twin `own` is one atlas of
 *  light: declared by the same law in both, each in its format's type. */
const isAtlasPair = (theirs: string, own: string, format: LightAtlasFormat) => {
  const word = atlasTypes(WORD_LIGHT_FORMAT)
  return atlasTypes(format).some(
    (type, law) => theirs.startsWith(type) && own.startsWith(word[law]!),
  )
}

/** The functions a format of light more than one word wide is read and written through (`lightWordsOf`): the light's words and the
 *  indirect layer's (`lightWordsWgsl`, `indirectWordsWgsl`), by the names their declarations give. */
const wideFunctions = (format: LightAtlasFormat) => {
  const words = lightWordsOf(format)
  if (words === 1) return []
  const texts = [lightWordsWgsl(words).text, indirectWordsWgsl(words).text]
  return texts.flatMap((text) => [...text.matchAll(/\bfn\s+(\w+)/g)].map(([, name]) => name!))
}

/** Each program another format makes, beside its twin in the word format: the main list's passes of the same rank
 *  (`formatPrograms`), the others by their name in the word format. */
function twins() {
  const word = formatPrograms(WORD_LIGHT_FORMAT)
  return FORMATS.flatMap((format) => [
    ...formatPrograms(format).map(([, text], at) => ({ format, word: word[at]![1], text })),
    ...Object.entries(LIGHT_FORMAT_SHADERS).flatMap(([name, text]) => {
      const twin = LIGHT_FORMAT_SHADERS[name.replace(`_${format}`, `_${WORD_LIGHT_FORMAT}`)]
      return name.includes(`_${format}`) && twin ? [{ format, word: twin, text }] : []
    }),
  ])
}
const TWINS = twins()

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

test('a program of another format binds what its word-format twin binds, its atlases of light alone in its own types, the twin’s in the word’s', () => {
  const differing = new Map(FORMATS.map((format) => [format, 0]))
  for (const { format, word, text } of TWINS) {
    const own = bindingsOf(word),
      theirs = bindingsOf(text)
    assert.deepEqual([...theirs.keys()], [...own.keys()], `${format}: the same bindings`)
    for (const [binding, declaration] of theirs) {
      if (own.get(binding) === declaration) continue
      differing.set(format, differing.get(format)! + 1)
      assert.ok(
        isAtlasPair(declaration, own.get(binding)!, format),
        `${format}, ${binding}: ${declaration}, the word's ${own.get(binding)}`,
      )
    }
  }
  for (const [format, count] of differing) assert.ok(count > 0, `${format} binds its atlases`)
})

test('the word format names, in the surface atlas’s programs and those of the passes that read its light, no function a wider format reads its light through, each named by a program of that format', () => {
  const words = [
    ...WORD_PROGRAMS.map((name) => ENGINE_SHADERS[name]!),
    ...TWINS.map(({ word }) => word),
  ]
  for (const format of FORMATS) {
    const others = TWINS.filter((twin) => twin.format === format).map(({ text }) => text)
    for (const name of wideFunctions(format)) {
      const named = new RegExp(`\\b${name}\\s*\\(`)
      assert.ok(
        others.some((text) => named.test(text)),
        `${name}, named in ${format}`,
      )
      for (const text of words) assert.ok(!named.test(text), `${name} in the word format`)
    }
  }
})

test('the word format makes the layouts and the atlases’ textures the surface atlas held before the setting existed (golden digests)', () => {
  // The direct mesh pass's layout lost the view cascade's subsurface colour, which only its transmission read, never on for the imprints, then gave
  // way to the passes' of `fieldShadowWgsl.ts` (`layoutsField`, 30/10); the traced shadows' layouts (`layoutsShadow`) and the traced radiosity's
  // bind the distance field's control block, one word longer (30/10). The shaped lights' layouts and the capture's (`layoutsShaped`,
  // `layoutsCapture`) bind the capture atlas's normal and the lights' block: an imprint's texel sends back the environment's light (16/11).
  // The traced shadows' and the traced radiosity's any-hit test binds the graph frame (`graphFrameEntry`), whose uniform took the word
  // that says whether the rows that arrive are dithered (`GRAPH_FRAME_BYTES`, 48 to 64, its buffer with it): the same bindings, one
  // binding size alone (#1677). The distance field's view took the box of what the field holds, two vectors (464 to 496): that one
  // binding's size alone in `layoutsFixedGrey`, `layoutsFixedColour` and `layoutsField` (#1768).
  assert.deepEqual(recorded(), {
    layoutsFixedGrey: '22c3ba538f7ccc18',
    layoutsFixedColour: '22c3ba538f7ccc18',
    layoutsField: '259990c97972f462',
    layoutsShadow: '1b7ccea7431ec599',
    layoutsRadiosityTraced: '6e97c00d20e2a27e',
    layoutsShaped: 'bf3803f32988f395',
    layoutsStochastic: '1896c80f0db5a6a6',
    layoutsCapture: '48d0e72b170ce83a',
    atlasesfalse: '268faf4e0eda27ea',
    atlasestrue: '12e8213e02e42529',
  })
})
