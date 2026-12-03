// The young history's law of the reflections' last filter (`bilateralTop`, `reflectionYoungShare`), run in JavaScript by `shaderRun`:
// young against the images the accumulation lets its history hold — the law of the roughness its lobe is traced with, the setting's for a
// block of pixels a ray, at least the disocclusion frames —, and, quiet, only while its neighbours can move it past its own mean's noise.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { filtered, history } from './bilateralTop.fixture.ts'

/** A pixel whose history holds `count` images, its spread `spread` (none: quiet), its neighbours twice as bright: what it reflects
 *  and how many neighbours it read. */
function reflected(rough: number, count: number, spread = 0, more: object = {}) {
  const read: number[][] = []
  const value = filtered({
    own: history(0.5, spread, count),
    other: history(2, 0, 12),
    rough,
    read,
    ...more,
  })
  return { value, reads: read.length }
}
const OWN = { value: 0.5, reads: 0 }

/** The material's 0.02 as the rays trace it under a bias of 0.1 (`reflectionSmoothed`, the shipped text). */
const traced = shaderRun<{ reflectionSmoothed: (r: number) => number }>(
  wgslModule(REFLECTION_SURFACES_WGSL),
  ['reflectionSmoothed'],
  { reflectionView: { lobe: [0, 0, 0, 0.1] } },
).reflectionSmoothed(0.02)

test('the filter’s law is the accumulation’s, of the roughness the lobe is traced with: the material’s 0.02 traced as 0.00208, young up to 2.416 images — the count its history holds in motion (temporalImages.test.ts) —, not six', () => {
  assert.ok(Math.abs(traced - 0.00208) < 1e-9, `${traced}`)
  // One image: young, filtered.
  assert.ok(reflected(traced, 1).value > 0.5)
  // Its law's 2.416 images, and six: its own, bit for bit, no neighbour read.
  assert.deepEqual(reflected(traced, 2 + (10 * traced) / 0.05), OWN)
  assert.deepEqual(reflected(traced, 6), OWN)
})

test('a quiet history is filtered while its neighbours outweigh the noise its mean still carries — taps · share² · √(images + 1) ≥ 1 —; a noisy one while young', () => {
  // A rough lobe, twelve images its law. Three images: 4 · 0.75² · 2 = 4.5, filtered.
  assert.ok(reflected(0.5, 3).value > 0.5)
  // A settled history the clamp shortened to 10.6: 4 · 0.117² · 3.4 = 0.19 — its own, no tap read.
  assert.deepEqual(reflected(0.5, 10.6), OWN)
  // The same history noisy (a spread past half its light): filtered, its share young kept.
  const noisy = reflected(0.5, 10.6, 0.9)
  assert.ok(noisy.reads > 0 && noisy.value > 0.5, `${noisy.value}`)
  // Its law's 2.416 images: two of them quiet, 4 · 0.172² · 1.73 = 0.2 — its own.
  assert.deepEqual(reflected(traced, 2), OWN)
})

test('a history is young until it holds the setting’s disocclusion frames where they pass its law’s images', () => {
  // A lobe of 0.0001 holds 2.02 images; four disocclusion frames: a noisy history of three images is young, filtered over 8 / 2.
  const young = reflected(0.0001, 3, 0.9, { disocclusion: 4 })
  assert.ok(young.reads > 0 && young.value > 0.5, `${young.value}`)
  // Two disocclusion frames: settled, its lobe under a pixel — its own.
  assert.deepEqual(reflected(0.0001, 3, 0.9, { disocclusion: 2 }), OWN)
})

test('a block of pixels a ray holds the setting’s images, and its filter’s law is the setting’s: young at three images where a full-resolution near mirror is settled', () => {
  assert.ok(reflected(traced, 3, 0, { block: [2, 2] }).value > 0.5)
  assert.deepEqual(reflected(traced, 3), OWN)
})
