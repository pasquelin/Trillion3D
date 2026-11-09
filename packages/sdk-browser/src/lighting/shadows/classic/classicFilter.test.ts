// A light's own filter of its classic shadow (`shadowVirtualEnable` off): its two bias factors and its sharpening packed in one word the
// shipped shader unpacks (`classicBiasWord`, `classicUserBias`), the sharpening applied to every kind's filtered visibility
// (`classicSharpened`, `vsmClassicShadow`), and a sun's shadow fading out over the end of its reach (`shadowDistanceFadeoutFraction`,
// `shadowFadeout`, `classicFadedOut`), its words in the view's block.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { VSM_DEFAULT_SHADOWS } from '../vsm/mapSettings.ts'
import { VSM_UNIT_PER_CM } from '../vsm/constants.ts'
import { vsmLayout } from '../vsm/layout.ts'
import { vsmSunsProjectionWgsl } from '../vsm/projection/projectionWgsl.ts'
import { CLASSIC_VEC4S, classicBiasWord, writeClassicView } from './classicView.ts'
import { CLASSIC_PCF_WGSL } from './pcfWgsl.ts'
import { DEFAULT_SUN_CASCADES, shadowFadeout } from './cascadeSplits.ts'

const program = vsmSunsProjectionWgsl(
  vsmLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35, classic: true }),
)
const pcf = shaderRun<{
  classicSharpened: (visibility: number, sharpen: number) => number
  classicFadedOut: (visibility: number, depth: number, fadeout: number[]) => number
}>(wgslModule(CLASSIC_PCF_WGSL), ['classicSharpened', 'classicFadedOut'], {})

/** The float whose bits are `word`, as the record's slot holds it. */
const asFloat = (word: number) => new Float32Array(new Uint32Array([word]).buffer)[0]!

/** The shipped unpacking of a record holding `word`. */
const unpacked = (word: number) =>
  shaderRun<{ classicUserBias: (light: object) => number[] }>(
    program,
    ['classicUserBias'],
    {},
  ).classicUserBias({ sourceRadius: asFloat(word) })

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

test('a sharpening of 0 leaves the visibility as filtered, 1 narrows the penumbra eight times about its middle', () => {
  for (const v of [0, 0.1, 0.33, 0.5, 0.71, 1]) assert.equal(pcf.classicSharpened(v, 0), v)
  assert.ok(Math.abs(pcf.classicSharpened(0.55, 1) - 0.9) < 1e-6)
  assert.equal(pcf.classicSharpened(0.4, 1), 0)
  assert.equal(pcf.classicSharpened(0.7, 1), 1)
  assert.equal(pcf.classicSharpened(0.5, 0.5), 0.5)
  assert.ok(Math.abs(pcf.classicSharpened(0.6, 0.5) - 0.95) < 1e-6)
})

test('every kind’s classic shadow is sharpened by its light’s own factor', () => {
  const run = (kind: number, directional: boolean, sharpen: number) =>
    shaderRun<{ vsmClassicShadow: (...args: unknown[]) => number }>(program, ['vsmClassicShadow'], {
      classicSun: () => 0.55,
      classicSpot: () => 0.55,
      classicPoint: () => 0.55,
    }).vsmClassicShadow(
      { kind, sourceRadius: asFloat(classicBiasWord(0.5, 0.5, sharpen)) },
      [0, 0, 0],
      [0, 1, 0],
      [0, 1, 0],
      1,
      directional,
    )
  for (const [kind, directional] of [
    [2, true],
    [1, false],
    [0, false],
  ] as const) {
    assert.equal(run(kind, directional, 0), 0.55)
    assert.ok(Math.abs(run(kind, directional, 1) - 0.9) < 1e-2)
  }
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
  const noField = { ...VSM_DEFAULT_SHADOWS, distanceFieldShadowing: false }
  writeClassicView(out, 0, [{ mapId: 3 }], noField, 10)
  assert.ok(Math.abs(out[6]! - 36000 * VSM_UNIT_PER_CM) < 1e-3)
  assert.ok(Math.abs(out[7]! - 1 / (4000 * VSM_UNIT_PER_CM)) < 1e-6)
  // A sun at its defaults has a distance-field cascade to 512 m where the view draws one: its end is the shadow's.
  writeClassicView(out, 0, [{ mapId: 3 }], VSM_DEFAULT_SHADOWS, 10)
  assert.ok(Math.abs(out[6]! - 46080 * VSM_UNIT_PER_CM) < 1e-3)
  writeClassicView(
    out,
    0,
    [{ mapId: 3, cascades: { ...DEFAULT_SUN_CASCADES, fieldDistance: 60000 } }],
    { ...VSM_DEFAULT_SHADOWS, distanceFieldShadowing: true, distanceFieldShadowQuality: 1 },
    10,
  )
  assert.ok(Math.abs(out[6]! - 54000 * VSM_UNIT_PER_CM) < 1e-3)
  writeClassicView(
    out,
    0,
    [{ mapId: 3, cascades: { ...DEFAULT_SUN_CASCADES, fadeoutFraction: 0 } }],
    noField,
    10,
  )
  assert.equal(out[7], 0)
  // The sun's classic trace reads its fade-out from that slot.
  assert.ok(
    program.includes('return classicFadedOut(visible,depth,vsmView.classic[2u*slot+1u].zw);'),
  )
})
