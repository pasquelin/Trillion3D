// The family's reference draws the lobe the engine traces (`runtimeFamilyLobe.ts`): each of its directions is the one the shipped
// draw (`reflectionSampleDirection`, `sampleWgsl.ts`) makes of the same numbers over the floor, at the traced width (`lobeAlpha` of
// `reflectionSmoothed`), with the engine's default settings, which the family's worlds keep.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../packages/sdk-browser/src/materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../packages/math/src/wgsl/assemble.ts'
import { REFLECTION_SAMPLE_WGSL } from '../../../packages/sdk-browser/src/lighting/reflections/sampleWgsl.ts'
import { REFLECTION_SURFACES_WGSL } from '../../../packages/sdk-browser/src/lighting/reflections/surfacesWgsl.ts'
import { defaultReflections } from '../../../packages/sdk-core/src/contracts/reflectionResolve.ts'
import { halton } from '../../../packages/math/src/sequence/halton.ts'
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import type { Vec3 } from '../../../packages/math/src/vector/vectorTuple.ts'
import { lobeDirections, tracedAlpha } from './runtimeFamilyLobe.ts'

const d = defaultReflections()
const reflectionView = {
  lobe: [d.maxRoughness, d.roughnessFade, d.samplingBias, d.smoothBias],
  reach: [0, 0, d.maxRoughnessFoliage, 0],
}

test('the family draws the lobe the engine traces over a floor, ray for ray', () => {
  const { reflectionSampleDirection } = shaderRun<{
    reflectionSampleDirection: (N: Vec3, V: Vec3, axis: Vec3, widths: number[], u: number[]) => Vec3
  }>(wgslModule(REFLECTION_SAMPLE_WGSL), ['reflectionSampleDirection'], { reflectionView })
  const count = 16
  for (const rough of [0.02, 0.15, 0.27])
    for (const v of [
      [0, 1, 0],
      [0.6, 0.8, 0],
      [-0.5, 0.2, 0.6],
    ] as Vec3[]) {
      const n = length3(...v),
        unit: Vec3 = [v[0] / n, v[1] / n, v[2] / n]
      const alpha = tracedAlpha(rough)
      lobeDirections(rough, unit, count).forEach((ours, k) => {
        const shipped = reflectionSampleDirection(
          [0, 1, 0],
          unit,
          [0, 0, 0],
          [alpha, alpha],
          [halton(k, 2), (k + 0.5) / count],
        )
        for (let m = 0; m < 3; m++)
          assert.ok(
            Math.abs(ours[m] - shipped[m]) < 1e-5,
            `${rough} ${v} ${k}: ${ours} against ${shipped}`,
          )
      })
    }
})

test('the family traces a floor’s lobe at the roughness the smooth bias gives it, held to the smoothest lobe', () => {
  const { reflectionSmoothed } = shaderRun<{ reflectionSmoothed: (rough: number) => number }>(
    wgslModule(REFLECTION_SURFACES_WGSL),
    ['reflectionSmoothed'],
    { reflectionView },
  )
  for (const rough of [0, 0.02, 0.05, 0.1, 0.2, 0.3])
    assert.ok(
      Math.abs(tracedAlpha(rough) - Math.max(reflectionSmoothed(rough), 0.02) ** 2) < 1e-7,
      `${rough}`,
    )
})
