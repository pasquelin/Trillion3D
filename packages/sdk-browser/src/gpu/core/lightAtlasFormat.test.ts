// The format an atlas of light is stored in: chosen by the setting and the device, one WGSL source for the four, and the word format writing the text the passes held before the setting.
import test from 'node:test'
import assert from 'node:assert/strict'
import { digest } from './lightAtlasFormat.digest.fixture.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import {
  cacheFilterEntries,
  cacheFilterProgram,
  cacheFixupEntries,
  cacheFixupProgram,
  cacheSplatEntries,
  cacheSplatProgramOf,
  cacheTilesEntries,
  cacheTracedProgramOf,
  cacheTraceEntries,
  cacheTraceProgramOf,
  irradianceEntries,
  irradianceProgram,
  occlusionEntries,
  occlusionProgram,
  raysEntries,
  raysShader,
  screenStageShader,
  traceGiEntries,
  traceGiProgram,
  traceMeshShader,
  traceSceneEntries,
  traceSceneShader,
} from '../../modules/bounce/kit.fixture.ts'
import {
  cacheBytes,
  cacheTempBytes,
  cacheTraceBytes,
  probeCacheFormats,
  probeCacheTempFormats,
} from '../../lighting/bounce/cache/cacheLayout.ts'
import {
  fieldGatherEntries,
  fieldGatherProgram,
} from '../../lighting/bounce/diffuseGrid/gatherWgsl.ts'
import { traceMeshEntries } from '../../lighting/rays/meshTrace/stageLayout.ts'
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
const CACHE_TRACE_PROGRAM = cacheTraceProgramOf(WORD_LIGHT_FORMAT, false)
const CACHE_TRACED_PROGRAM = cacheTracedProgramOf(WORD_LIGHT_FORMAT)
const CACHE_SPLAT_PROGRAM = cacheSplatProgramOf(WORD_LIGHT_FORMAT)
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

test('the word format writes the text the passes held before the setting existed (golden digests of the programs, layouts and sizes)', () => {
  const shape = { resolution: 16, mipmaps: 3, skyVisibility: true, light: WORD_LIGHT_FORMAT }
  const formats = [probeCacheFormats(WORD_LIGHT_FORMAT), probeCacheTempFormats(WORD_LIGHT_FORMAT)]
  const got = {
    fixup: digest(cacheFixupProgram(WORD_LIGHT_FORMAT)),
    filter: digest(cacheFilterProgram(WORD_LIGHT_FORMAT)),
    trace: digest(CACHE_TRACE_PROGRAM),
    splat: digest(CACHE_SPLAT_PROGRAM),
    traced: digest(CACHE_TRACED_PROGRAM),
    irradiance: digest(irradianceProgram(8)),
    occlusion: digest(occlusionProgram(8, undefined, false)),
    gather: digest(fieldGatherProgram()),
    rays: digest(raysShader(8, 8, [4, 4])),
    scene: digest(traceSceneShader(8, [4, 4], false, [], undefined, false)),
    sceneFog: digest(traceSceneShader(8, [4, 4], true, [], undefined, false)),
    mesh: digest(traceMeshShader(8, [4, 4], false, undefined)),
    stage: digest(
      screenStageShader(
        { side: 8, samples: [4, 4], light: WORD_LIGHT_FORMAT },
        wgslBlock('X', [], 'fn x(){}'),
      ),
    ),
    gi: digest(traceGiProgram('rgba16float', undefined, false)),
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
  // gather, rays, scene, sceneFog, mesh, stage and gi are re-pinned: they include shared libraries other agents changed since, none in the cache or the view probes' light format: the sky cube's face tables (`FACE_PERM`/`FACE_SIGN`, modules/sky/skyLight/cubeWgsl.ts), the depth pyramid's `hizFoldOf`/`hizCellFurthest` (visibility/hiz) and the view probe's tile word and moving flag (bounce/viewProbes, modules/bounce/diffuseGrid/pixelsTile.ts).
  // Re-pinned again, with trace and traced, after the cleanup of 28/10: the shared mesh field read the surface atlas's mesh sun pre-pass
  // moved into (`meshShadowWgsl.ts`, `directWgsl.ts`), c9's deduplication (`sinFromCosUnclamped`, `workgroupSumLoop`, `PROBE_PIXEL_BINDINGS`) and
  // the view probes' pieces moved to leaf modules (`stageShader.ts`, `traceFeatureWgsl.ts`): the word format's own reads are unchanged.
  // Re-pinned after c9's deduplication of 29/10: the mesh trace's segment-box span, depth and table reads come from their one owner
  // (`segmentBoxSpan`, `viewDepthCmOfDevice`, `SURFACE_TABLE_WORDS_WGSL`): the same operations, the text laid out in another order.
  // And after the fourth sweep: the screen edge's vignette, the held layers' read and the sky's irradiance guard from their one owner.
  // Re-pinned, with splat and traced, for the range test of the cache trace: a thread whose texel lies past the level's rays traces none and writes none.
  // Re-pinned after the morning's sweeps of 29/10, which changed these programs' shared text; and for the view probes' rays, whose noise is drawn at their probe's tile (`spRayNoiseTexel`) and whose hits tell motion by one test (`spHitMoving`).
  // Re-pinned for the eye's words the view probes' parameters hold and the two pose tables the scene stage binds: a hit of the field's march takes the speed of the placement that lit it (`spMarchMoving`).
  // Re-pinned 29/10 (diff of the generated programs against HEAD): `traced` changed for the scene trace's geometry buffer and its any-hit test (`rays/sceneTrace/sceneMaskWgsl.ts`); trace, scene, sceneFog, mesh and gi for the hit read's `hiRes` argument of `scEvaluate`; gather for `fieldSlotShift`.
  // Re-pinned 30/10: no commit since the last pin touches the surface atlas or `lightAtlasFormat.ts`; the programs moved with shared libraries (the distance field's control word `CONTROL.updated`, the reflections' census, the traced volumetric fog).
  // Re-pinned 05/11: `traced` changed for the scene trace's carded panes (`ST_MEET_CARDED`, `stLeavesOut`): a ray asked to meet them stops on a pane the imprints hold.
  // Re-pinned 10/11: trace, traced, rays, scene, sceneFog, mesh and gi light their hits by the scene's lights, whose rect now reads its barn doors (`rectBarnDoorsWgsl.ts`) and whose classic filter its sharpen (`pcfWgsl.ts`): not the word format.
  // Re-pinned 12/11, none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` and the cache trace's light codec unmoved since 10/11): ec34fe7008
  // turned the cache's dither on the noise's clock (`cacheDither` reads `bounce.frame.x` in `CACHE_WORDS_WGSL`), which every program here lists — the
  // cache's own (fixup, filter, whose map filter's noise turned too, trace, splat, traced, these two with the probes' ray `probeRayWgsl`), the field's
  // maps and gather (`mapsWgsl.ts`, `gatherWgsl.ts`), and the view probes' stages and the translucent bounce's trace through `spCacheRead` (rays, scene,
  // sceneFog, mesh — the scene stage's program with the meshes' blocks —, stage, gi); scene, sceneFog and mesh moved with a7a1029dca too (`spHitHistory`).
  // Re-pinned 14/11, none of it the word format (`lightAtlasFormat.ts`, `lightWords.ts` and the cache's layout unmoved since 12/11):
  // the view probes' rays read their probes' history at the pixel the point is seen at, the change of sub-pixel jitter taken out
  // (`STILL_PAST_WGSL`, `bounce/viewProbes/vectorsWgsl.ts`, 3950f3fd59): rays alone.
  // Re-pinned 14/11 at the head that merged develop (503f27ac39), none of it the word format (`lightAtlasFormat.ts`,
  // `lightWords.ts` and the cache's layout unmoved on either side, the layouts' and sizes' digests standing): the view
  // probes' lots of 13/11 and 14/11 (#1598) in the blocks gather, rays, scene, sceneFog, mesh, stage and gi list — the
  // young history's filter (e0f24dc5ac), the cache's level drawn by the probe's number (01d9e35bb6), the jitter given
  // way where the fast update cuts the history (4d04d24b2c), the occlusion's history read where its occluders cast it
  // (a54455223c) and the passes beside them in `lighting/bounce/viewProbes/`.
  // Retaken (#1527), none of it the word format, develop still pinning the earlier digests: every program here when the
  // engine came to speak its own names (e088fd8213), each text built before the rename and renamed by its map being the
  // text the tree builds now (c8361be5ac); then trace and traced when the cache trace programs lost the comment that
  // cited another engine's sources (c69063f1fc, 8e54fe1d4f).
  assert.deepEqual(got, {
    fixup: 'fdc294698cd09663',
    filter: '3e0ddfecea707690',
    trace: '774c8ae5f67b18bb',
    splat: 'f87b7a49d788caf0',
    traced: 'e5e2764fae1a1d2a',
    irradiance: 'a97b6c169839e632',
    occlusion: '117fe7dfc2daa410',
    gather: 'fe6e4602cc2b05c2',
    rays: '21507cab201f5bd5',
    scene: '3ac4e25ca11f882c',
    sceneFog: '85b52eb66c6f8ba5',
    mesh: '6907e284697cc8f9',
    stage: '0cdd384481b91e95',
    gi: '1a66892973c7d30c',
    entries: '3f5f33300a071b40',
    formats: '1f3697191cf3afc0',
  })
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
    assert.equal(probeCacheFormats(light).final, light)
    // The raw atlas holds the light's words and the distance word: two words where the light is one, four else.
    assert.equal(
      probeCacheFormats(light).raw,
      lightWordsOf(light) === 1 ? 'rg32uint' : 'rgba32uint',
    )
    assert.equal(probeCacheTempFormats(light).trace, probeCacheFormats(light).raw)
    assert.equal(probeCacheTempFormats(light).filtered, light)
  }
  assert.equal(withLightAtlasEntry([], 3, 'r32uint').length, 0)
})
