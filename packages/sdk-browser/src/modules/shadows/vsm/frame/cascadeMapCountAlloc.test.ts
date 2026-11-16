// A classic sun's cascade maps, counted for each sun at each frame as its clipmap is set up
// (`cascadeMapCount`), are counted into held records with nothing allocated, the count handed back
// as a 32-bit integer (`cascadeCount`) — where each count made the sun's cascade settings and the
// view's. Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { SHADOW_RULES } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import type { SceneLight } from '../../../../../../sdk-core/src/scene/light/contracts.ts'
import { cascadeCount } from '../../../../lighting/shadows/classic/cascadeSplits.ts'
import { cascadeMapCount } from './classicSunCascades.ts'

test('a classic sun’s cascade maps are counted at each frame with nothing allocated', () => {
  const sun = {
    id: 'sun',
    kind: 'directional',
    direction: [0, -1, 0],
    color: [1, 1, 1],
    intensity: 1,
    castsShadow: true,
    shadowCascades: 3,
  } as SceneLight
  const classic = resolveSettings(SHADOW_RULES, { shadowVirtualEnable: false })
  assert.equal(cascadeMapCount(sun, classic, true), 3)
  assert.equal(cascadeMapCount(sun, classic, false), 0, 'an orthographic view draws none')
  let other = 0
  const bytes = grown(() => {
    if (cascadeMapCount(sun, classic, true) !== 3) other++
  }, [cascadeMapCount, cascadeCount])
  assert.equal(other, 0, 'three at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
