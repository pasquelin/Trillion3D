// A light's own filter of its classic shadow (`shadowVirtualEnable` off): its two bias factors and its sharpening packed in one word the
// shipped shader unpacks (`classicBiasWord`, `classicUserBias`), the sharpening (`classicSharpened`; its place in each kind's chain:
// `classicSharpen.test.ts`), and a sun's shadow fading out over the end of its reach (`shadowDistanceFadeoutFraction`,
// `shadowFadeoutOf`, `classicFadedOut`), its words in the view's block.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../pagedShadow/mapSettings.ts'
import { PAGED_SHADOW_UNIT_PER_CM } from '../pagedShadow/constants.ts'
import { pagedShadowLayout } from '../pagedShadow/layout.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../modules/shadows/kit.fixture.ts'
import {
  CLASSIC_VEC4S,
  classicBiasWord,
  writeClassicView,
  type ClassicSettings,
  type ClassicSun,
} from './classicView.ts'
import { PAGED_SHADOW_PROJECTION_LIGHT_STRUCT } from '../pagedShadow/projection/projectionView.ts'
import { CLASSIC_PCF_WGSL } from './pcfWgsl.ts'
import {
  DEFAULT_SUN_CASCADES,
  shadowFadeoutOf,
  type SunCascadeSettings,
  type ViewCascadeSettings,
} from './cascadeSplits.ts'

const program = pagedShadowSunsProjectionWgsl(
  pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35, classic: true }),
)
const pcf = shaderRun<{
  classicSharpened: (visibility: number, sharpen: number) => number
  classicFadedOut: (visibility: number, depth: number, fadeout: number[]) => number
}>(wgslModule(CLASSIC_PCF_WGSL), ['classicSharpened', 'classicFadedOut'], {})

/** Where `sun`'s shadow fades out in `view` past a distance-field cascade reaching `reach`: a new pair. */
const shadowFadeout = (sun: SunCascadeSettings, view: ViewCascadeSettings, reach: number) =>
  shadowFadeoutOf(sun, view, { reach }, [0, 0])

/** The view's block of `suns` under `settings`, its near plane at 10 cm, into `out`. */
const writeView = (out: Float32Array, suns: ClassicSun[], settings: ClassicSettings) =>
  writeClassicView(out, 0, {
    suns,
    settings,
    nearCentimetres: 10,
    cascadeResolution: settings.shadowCascadeMaxResolution,
  })

/** The shipped unpacking of a record holding `word`. */
const unpacked = (word: number) =>
  shaderRun<{ classicUserBias: (light: object) => number[] }>(
    program,
    ['classicUserBias'],
    {},
  ).classicUserBias({ sourceWord: word })

test('a light’s two bias factors and its sharpening pack in a word the shader unpacks', () => {
  const [bias, slope, sharpen] = unpacked(classicBiasWord(1, 2, 0.75))
  assert.ok(Math.abs(bias! - 1) < 1e-3 && Math.abs(slope! - 2) < 1e-3, `${bias} ${slope}`)
  assert.ok(Math.abs(sharpen! - 0.75) < 3e-3, `${sharpen}`)
  const [b, s, k] = unpacked(classicBiasWord())
  assert.ok(Math.abs(b! - 0.5) < 1e-3 && Math.abs(s! - 0.5) < 1e-3)
  assert.equal(k, 0)
  // Each is held to its range.
  assert.deepEqual(unpacked(classicBiasWord(9, -1, 3)), [4, 0, 1])
  assert.equal(classicBiasWord(), classicBiasWord(0.5, 0.5, 0))
})

test('the word rides in a word lane: a slope of 4 or 2, whose bits are a NaN’s or a subnormal’s, reaches the shader whole', () => {
  assert.ok(PAGED_SHADOW_PROJECTION_LIGHT_STRUCT.includes('sourceWord:u32,'), 'never a float lane')
  const nan = classicBiasWord(1, 4, 0.5)
  assert.ok(Number.isNaN(new Float32Array(new Uint32Array([nan]).buffer)[0]), 'a NaN’s bits')
  const [bias, slope, sharpen] = unpacked(nan)
  assert.ok(Math.abs(bias! - 1) < 1e-3 && slope === 4 && Math.abs(sharpen! - 0.5) < 3e-3)
  assert.ok(Math.abs(unpacked(classicBiasWord(1, 2, 0))[1]! - 2) < 1e-3, 'a subnormal’s')
})

test('a sharpening of 0 leaves the visibility as filtered, 1 narrows the penumbra eight times about its middle', () => {
  for (const v of [0, 0.1, 0.33, 0.5, 0.71, 1]) assert.equal(pcf.classicSharpened(v, 0), v)
  assert.ok(Math.abs(pcf.classicSharpened(0.55, 1) - 0.9) < 1e-6)
  assert.equal(pcf.classicSharpened(0.4, 1), 0)
  assert.equal(pcf.classicSharpened(0.7, 1), 1)
  assert.equal(pcf.classicSharpened(0.5, 0.5), 0.5)
  assert.ok(Math.abs(pcf.classicSharpened(0.6, 0.5) - 0.95) < 1e-6)
})

test('a sun’s shadow fades out over the last share of its reach: its cascades’, or its distance-field cascade’s past them', () => {
  const view = { distanceScale: 1, maxCascades: 4, transitionScale: 1, near: 10 }
  // 400 m of cascades, a tenth fading out.
  assert.deepEqual(shadowFadeout(DEFAULT_SUN_CASCADES, view, 0), [36000, 40000])
  assert.deepEqual(
    shadowFadeout({ ...DEFAULT_SUN_CASCADES, fadeoutFraction: 0.5 }, view, 0),
    [20000, 40000],
  )
  assert.deepEqual(
    shadowFadeout({ ...DEFAULT_SUN_CASCADES, fadeoutFraction: 0 }, view, 0),
    [40000, 40000],
  )
  // A distance-field cascade to 600 m reaches past them: the fade is its end's.
  assert.deepEqual(shadowFadeout(DEFAULT_SUN_CASCADES, view, 60000), [54000, 60000])
  // The shader's fade: whole before it, gone at its end.
  assert.equal(pcf.classicFadedOut(0.25, 10, [20, 0.1]), 0.25)
  assert.equal(pcf.classicFadedOut(0.25, 25, [20, 0.1]), 0.625)
  assert.equal(pcf.classicFadedOut(0.25, 40, [20, 0.1]), 1)
  assert.equal(pcf.classicFadedOut(0.25, 40, [20, 0]), 0.25)
})

test('the view’s block holds each sun’s fade-out, its start and inverse length in the shader’s units', () => {
  const out = new Float32Array(4 * CLASSIC_VEC4S)
  const noField = { ...PAGED_SHADOW_DEFAULT_SHADOWS, fieldShadowing: false }
  writeView(out, [{ mapId: 3 }], noField)
  assert.ok(Math.abs(out[6]! - 36000 * PAGED_SHADOW_UNIT_PER_CM) < 1e-3)
  assert.ok(Math.abs(out[7]! - 1 / (4000 * PAGED_SHADOW_UNIT_PER_CM)) < 1e-6)
  // A sun at its defaults has a distance-field cascade to 512 m where the view draws one: its end is the shadow's.
  writeView(out, [{ mapId: 3 }], PAGED_SHADOW_DEFAULT_SHADOWS)
  assert.ok(Math.abs(out[6]! - 46080 * PAGED_SHADOW_UNIT_PER_CM) < 1e-3)
  writeView(out, [{ mapId: 3, cascades: { ...DEFAULT_SUN_CASCADES, fieldDistance: 60000 } }], {
    ...PAGED_SHADOW_DEFAULT_SHADOWS,
    fieldShadowing: true,
    fieldShadowQuality: 1,
  })
  assert.ok(Math.abs(out[6]! - 54000 * PAGED_SHADOW_UNIT_PER_CM) < 1e-3)
  writeView(out, [{ mapId: 3, cascades: { ...DEFAULT_SUN_CASCADES, fadeoutFraction: 0 } }], noField)
  assert.equal(out[7], 0)
  // The sun's classic trace reads its fade-out from that slot.
  assert.ok(
    program.includes(
      'return classicFadedOut(visible,depth,pagedShadowView.classic[2u*slot+1u].zw);',
    ),
  )
})
