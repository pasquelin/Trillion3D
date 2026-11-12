// The run-time proxy's family weighs a floor's lobe by the share of it the engine's rays answer (`tracedShare`,
// `runtimeFamilyExpect.ts`): the shipped rule (`reflectionTraceShare` of the roughness `reflectionSmoothed` biases), at
// the engine's default settings, which the family's worlds keep. The rest of a lobe is the screen probes' rough light,
// which the reflection target the proof reads never holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../packages/sdk-browser/src/materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../packages/math/src/wgsl/assemble.ts'
import { REFLECTION_REACH_WGSL } from '../../../packages/sdk-browser/src/lighting/reflections/reach.ts'
import { REFLECTION_SURFACES_WGSL } from '../../../packages/sdk-browser/src/lighting/reflections/surfacesWgsl.ts'
import { defaultReflections } from '../../../packages/sdk-core/src/contracts/reflectionOptions.ts'
import { tracedShare } from './runtimeFamilyExpect.ts'

test('the family weighs a floor’s lobe by the share the engine’s rays answer, by the shipped rule at the default settings', () => {
  const d = defaultReflections()
  const reflectionView = {
    lobe: [d.maxRoughness, d.roughnessFade, d.samplingBias, d.smoothBias],
    reach: [0, 0, d.maxRoughnessFoliage, 0],
  }
  const { reflectionTraceShare } = shaderRun<{
    reflectionTraceShare: (alpha: number, flags: number) => number
  }>(wgslModule(REFLECTION_REACH_WGSL), ['reflectionTraceShare'], { reflectionView })
  const { reflectionSmoothed } = shaderRun<{ reflectionSmoothed: (rough: number) => number }>(
    wgslModule(REFLECTION_SURFACES_WGSL),
    ['reflectionSmoothed'],
    { reflectionView },
  )
  for (const rough of [0, 0.02, 0.05, 0.1, 0.2, 0.3, 0.33, 0.37, 0.4, 0.47, 0.52, 0.6]) {
    const shipped = reflectionTraceShare(reflectionSmoothed(rough) ** 2, 0)
    const share = tracedShare(rough)
    assert.ok(Math.abs(share - shipped) < 1e-6, `${rough}: ${share} against ${shipped}`)
  }
  // The family's floors of roughness 0.47 to 0.6 cast no ray: the target holds none of their lobe; a mirror's, all of it.
  assert.equal(tracedShare(0.473), 0)
  assert.equal(tracedShare(0.02), 1)
})
