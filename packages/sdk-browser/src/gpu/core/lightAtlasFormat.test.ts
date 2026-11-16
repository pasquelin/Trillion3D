// The format an atlas of light is stored in: chosen by the setting and the device, one WGSL source for the four, and the word format making the layouts and sizes the passes held before the setting.
import test from 'node:test'
import assert from 'node:assert/strict'
import { digest } from './lightAtlasFormat.digest.fixture.ts'
import { cacheFilterProgram } from '../../lighting/bounce/cache/cacheFilterWgsl.ts'
import { cacheFixupProgram } from '../../lighting/bounce/cache/cacheFixupWgsl.ts'
import {
  cacheFilterEntries,
  cacheFixupEntries,
  cacheSplatEntries,
  cacheTilesEntries,
  cacheTraceEntries,
} from '../../lighting/bounce/cache/cacheBindings.ts'
import {
  cacheBytes,
  cacheTempBytes,
  cacheTraceBytes,
  radianceCacheFormats,
  radianceCacheTempFormats,
} from '../../lighting/bounce/cache/cacheLayout.ts'
import {
  fieldGatherEntries,
  fieldGatherProgram,
} from '../../lighting/bounce/irradianceField/gatherWgsl.ts'
import {
  irradianceEntries,
  irradianceProgram,
  occlusionEntries,
} from '../../lighting/bounce/irradianceField/mapsWgsl.ts'
import { raysEntries, raysShader } from '../../lighting/bounce/screen/importanceWgsl.ts'
import { traceMeshEntries } from '../../lighting/bounce/screen/traceMeshWgsl.ts'
import { traceSceneEntries, traceSceneShader } from '../../lighting/bounce/screen/traceSceneWgsl.ts'
import { traceGiEntries, traceGiProgram } from '../../lighting/translucencyGi/traceWgsl.ts'
import { lightWordsOf } from './lightWords.ts'
import {
  WORD_LIGHT_FORMAT,
  lightAtlasDeps,
  lightAtlasFormat,
  lightAtlasSampleType,
  lightOfTexel,
  lightTexel,
  withLightAtlasEntry,
  type LightAtlasFormat,
} from './lightAtlasFormat.ts'
const TIER1 = { has: (name: string) => name === 'texture-formats-tier1' }
const NONE = { has: () => false }

test('the setting and the device choose the format: native 11-11-10 with the tier, the word without it, the floats as asked', () => {
  assert.equal(lightAtlasFormat('r11g11b10', TIER1), 'rg11b10ufloat')
  assert.equal(lightAtlasFormat('r11g11b10', NONE), 'r32uint')
  for (const features of [TIER1, NONE]) {
    assert.equal(lightAtlasFormat('rgba16', features), 'rgba16float')
    assert.equal(lightAtlasFormat('rgba32', features), 'rgba32float')
  }
  assert.equal(lightAtlasSampleType('r32uint'), 'uint')
  for (const format of ['rg11b10ufloat', 'rgba16float', 'rgba32float'] as const)
    assert.equal(lightAtlasSampleType(format), 'unfilterable-float')
})

test('the word format makes the layouts and the sizes the passes held before the setting existed (golden digests)', () => {
  // Their programs are proven, not pinned: each program another format makes binds what its twin in the word format binds, its
  // atlases of light alone in its own types, and no word program names a function a wider format reads its light through
  // (`lightAtlasFormat.surfaceGolden.test.ts`, over `formatPrograms`). Pinned by digest, they broke at every edit of a trace or a
  // reflection shader that left the word format alone. The rays' layout binds the probes' light of the image before, which a
  // direction's importance reads by direction (16/11).
  const shape = { resolution: 16, mipmaps: 3, skyVisibility: true, light: WORD_LIGHT_FORMAT }
  const formats = [
    radianceCacheFormats(WORD_LIGHT_FORMAT),
    radianceCacheTempFormats(WORD_LIGHT_FORMAT),
  ]
  const got = {
    entries: digest([
      cacheFixupEntries(),
      cacheFilterEntries(),
      cacheTraceEntries(undefined, false),
      cacheSplatEntries(),
      cacheTilesEntries(),
      irradianceEntries(),
      occlusionEntries(false),
      fieldGatherEntries(),
      raysEntries(),
      traceSceneEntries(false, undefined, false),
      traceSceneEntries(true, undefined, false),
      traceMeshEntries(),
      traceGiEntries('rgba16float', undefined, false),
    ]),
    formats: digest([
      ...formats,
      cacheBytes(shape, 4096),
      cacheTempBytes(shape, { row: 8, probes: 64 }),
      cacheTraceBytes(512, WORD_LIGHT_FORMAT),
    ]),
  }
  assert.deepEqual(got, { entries: '32a8216cf2610b59', formats: '1f3697191cf3afc0' })
})

test('the native 11-11-10 texel holds what the word decodes to: the same rounding, stored exactly', () => {
  assert.equal(lightTexel('r32uint', 'c', 'e'), 'vec4u(packLight(ditherLight(c,e)),0u,0u,0u)')
  assert.equal(
    lightTexel('rg11b10ufloat', 'c', 'e'),
    'vec4f(unpackLight(packLight(ditherLight(c,e))),1.0)',
  )
  // The half and single floats store the light as it is: no rounding to 11-11-10 mantissas, so no dither.
  for (const format of ['rgba16float', 'rgba32float'] as const)
    assert.equal(lightTexel(format, 'c', 'e'), 'vec4f(c,1.0)')
  assert.equal(lightOfTexel('r32uint', 't'), 'unpackLight(t.r)')
  assert.equal(lightOfTexel('rg11b10ufloat', 't'), 't.rgb')
})

test('each format makes the passes it reaches: the declarations, the storage format and the language extension follow it', () => {
  const formats: LightAtlasFormat[] = ['r32uint', 'rg11b10ufloat', 'rgba16float', 'rgba32float']
  for (const format of formats) {
    const fixup = cacheFixupProgram(format)
    const filter = cacheFilterProgram(format)
    assert.match(fixup, new RegExp(`texture_storage_2d<${format},write> *;`))
    assert.match(filter, new RegExp(`filteredOut:texture_storage_2d<${format},write>`))
    assert.equal(/requires texture_formats_tier1;/.test(fixup), format === 'rg11b10ufloat')
    assert.equal(/fn packLight\(/.test(fixup), format === 'r32uint' || format === 'rg11b10ufloat')
    // The raw atlas is read as words whatever the format.
    assert.match(fixup, /fn unpackLight\(/)
    assert.match(filter, /fn unpackLight\(/)
    const wordly = format === 'r32uint'
    assert.match(
      raysShader(8, 8, [4, 4], format),
      new RegExp(`var cacheFinal:texture_2d<${wordly ? 'u32' : 'f32'}>`),
    )
    assert.match(
      traceSceneShader(8, [4, 4], false, [], format, false),
      new RegExp(`var cacheFinal:texture_2d<${wordly ? 'u32' : 'f32'}>`),
    )
    assert.match(
      irradianceProgram(8, format),
      new RegExp(`var finalIn:texture_2d<${wordly ? 'u32' : 'f32'}>`),
    )
    assert.match(
      fieldGatherProgram(format),
      new RegExp(`var finalAtlas:texture_2d<${wordly ? 'u32' : 'f32'}>`),
    )
    assert.match(
      traceGiProgram('rgba16float', format, false),
      new RegExp(`var cacheFinal:texture_2d<${wordly ? 'u32' : 'f32'}>`),
    )
    // The layouts bind what the programs declare.
    const sample = (entries: readonly GPUBindGroupLayoutEntry[], binding: number) =>
      entries.find((entry) => entry.binding === binding)?.texture?.sampleType
    assert.equal(sample(cacheFixupEntries(format), 5), lightAtlasSampleType(format))
    assert.equal(
      cacheFixupEntries(format).find((entry) => entry.binding === 7)?.storageTexture?.format,
      format,
    )
    assert.equal(
      cacheFilterEntries(format).find((entry) => entry.binding === 5)?.storageTexture?.format,
      format,
    )
    assert.equal(sample(irradianceEntries(format), 4), lightAtlasSampleType(format))
    assert.equal(sample(raysEntries(format), 13), lightAtlasSampleType(format))
    assert.equal(sample(traceSceneEntries(false, format, false), 18), lightAtlasSampleType(format))
    assert.equal(
      sample(traceGiEntries('rgba16float', format, false), 18),
      lightAtlasSampleType(format),
    )
  }
  assert.deepEqual(
    lightAtlasDeps('rgba16float').map((decl) => decl.name),
    ['unpackLight'],
  )
})

test('the maps are stored in the format, the raw atlas holds the light in its words beside the distance, and the bytes follow the format', () => {
  const base = { resolution: 16, mipmaps: 3, skyVisibility: true }
  const bytes = (light: LightAtlasFormat) => cacheBytes({ ...base, light }, 4096)
  assert.equal(bytes('rg11b10ufloat'), bytes('r32uint'))
  assert.ok(bytes('rgba16float') > bytes('r32uint'))
  assert.ok(bytes('rgba32float') > bytes('rgba16float'))
  for (const light of ['r32uint', 'rg11b10ufloat', 'rgba16float', 'rgba32float'] as const) {
    assert.equal(radianceCacheFormats(light).final, light)
    // The raw atlas holds the light's words and the distance word: two words where the light is one, four else.
    assert.equal(
      radianceCacheFormats(light).raw,
      lightWordsOf(light) === 1 ? 'rg32uint' : 'rgba32uint',
    )
    assert.equal(radianceCacheTempFormats(light).trace, radianceCacheFormats(light).raw)
    assert.equal(radianceCacheTempFormats(light).filtered, light)
  }
  assert.equal(withLightAtlasEntry([], 3, 'r32uint').length, 0)
})
