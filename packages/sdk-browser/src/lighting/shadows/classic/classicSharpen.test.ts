// A light's sharpening of its classic shadow (`SceneLight.shadowSharpen`) in the reference's order: the filtered visibility sharpened,
// then squared by the over-blur correction (: the sharpen, then `ApplyPCFOverBlurCorrection`), then
// a sun's cascades blended and faded — the shipped chain of every kind run in JavaScript (`shaderRun`), its map reads stubbed to a
// filter that lets 0.6 of the light through.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { pagedShadowLayout } from '../pagedShadow/layout.ts'
import { pagedShadowSunsProjectionWgsl } from '../../../modules/shadows/kit.fixture.ts'
import { classicBiasWord } from './classicView.ts'

const program = pagedShadowSunsProjectionWgsl(
  pagedShadowLayout({ coverMode: 'suns', fullMapCapacity: 127, sunMapCapacity: 35, classic: true }),
)

/** A light record of the `kind` (0 point, 1 spot) with the sharpening `sharpen`. */
const light = (kind: number, sharpen: number) => ({
  kind,
  mapId: 0,
  radius: 10,
  shiftedPosition: [0, 0, 0],
  direction: [0, 0, 1],
  sourceWord: classicBiasWord(0.5, 0.5, sharpen),
})

/** The view's words: a sun's one cascade to 100 units in slot 0, its map 0, no fade-out; the biases. */
const classic = Array.from({ length: 20 }, () => [0, 0, 0, 0])
classic[0] = [100, 1, 0, 1]
classic[1] = [0, 0, 1e9, 0]
classic[16] = [1, 0, 0, 1]
classic[19] = [1, 0, 0, 0]

/** Every kind's shadow, the map reads stubbed: each texel a filter reads lets `lit` of the light through, whatever the depths. */
const kinds = (lit: number) =>
  shaderRun<{
    classicPoint: (...args: unknown[]) => number
    classicSpot: (...args: unknown[]) => number
    classicSun: (...args: unknown[]) => number
    pagedShadowClassicShadow: (...args: unknown[]) => number
  }>(program, ['classicPoint', 'classicSpot', 'classicSun', 'pagedShadowClassicShadow'], {
    pagedShadowView: {
      isOrtho: 0,
      classic,
      viewForward: [0, 0, 1],
      shiftedEye: [0, 0, 0],
      viewToClip: [
        [1, 0, 0, 0],
        [0, 1, 0, 0],
        [0, 0, 1, 0],
        [0, 0, 0, 1],
      ],
    },
    classicDepthAt: () => [1, 0.5],
    classicTransitionVisibility: () => lit,
    classicTap: () => lit,
    classicResidentMip: () => 0,
    pagedShadowTexelsAtLevel: () => 64,
    pagedShadowLightMapOn: () => {},
    perspectiveDivide: () => [0.5, 0.5, 0.5],
    pagedShadowMapDepthScale: () => 1,
    pagedShadowProjectionOf: () => ({ levelsLeft: 0, finestMip: 0 }),
    pagedShadowDepthPerDistance: () => 1,
    pagedShadowHandleFromId: () => 0,
    pagedShadowHandleOffset: () => 0,
    pagedShadowCubeFace: () => 0,
  })

const P = [0, 0, 50],
  n = [0, 0, -1]

test('a filter that lets 0.6 through, sharpened at 1, is whole: sharpened first, then squared', () => {
  const run = kinds(0.6)
  for (const [name, shadow] of [
    ['point', (s: number) => run.classicPoint(light(0, s), P, n, n, 50)],
    ['spot', (s: number) => run.classicSpot(light(1, s), P, n, n, 50)],
    ['sun', (s: number) => run.classicSun(light(2, s), P, n, n)],
  ] as const) {
    assert.ok(Math.abs(shadow(1) - 1) < 1e-6, `${name}: ${shadow(1)}`)
    assert.ok(Math.abs(shadow(0) - 0.36) < 1e-6, `${name} unsharpened: squared alone, ${shadow(0)}`)
    // Half the sharpening, as the word holds it: (0.6 − 0.5) · (1 + 7 · 128/255) + 0.5, then squared.
    const half = 0.1 * (1 + (7 * 128) / 255) + 0.5
    assert.ok(Math.abs(shadow(0.5) - half * half) < 1e-6, `${name}: ${shadow(0.5)}`)
  }
})

test('the shadow of a light is sharpened once: the kind’s answer is the light’s whole', () => {
  const run = shaderRun<{ pagedShadowClassicShadow: (...args: unknown[]) => number }>(
    program,
    ['pagedShadowClassicShadow'],
    { classicSun: () => 0.55, classicSpot: () => 0.55, classicPoint: () => 0.55 },
  )
  for (const [kind, directional] of [
    [2, true],
    [1, false],
    [0, false],
  ] as const)
    assert.equal(run.pagedShadowClassicShadow(light(kind, 1), P, n, n, 1, directional), 0.55)
})
