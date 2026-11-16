// The classic shadows' block of a frame's view (`writeClassicView`), written at each frame while the
// shadows are classic, allocates nothing: handed the frame's record whole, no near plane, its view's
// cascade settings, a sun's reach and fade-out written into held records, the cascades' distance and
// the transition's clamp worked in place — where each frame made the view's settings, and each sun
// a reach handed back, a fade-out pair and the iterator its two depths were read apart by. Measured
// as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made a frame weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../pagedShadow/mapSettings.ts'
import { DEFAULT_SUN_CASCADES, shadowFadeoutOf } from './cascadeSplits.ts'
import { CLASSIC_VEC4S, writeClassicView, writeFieldReach } from './classicView.ts'

test('a classic view’s block is written at each frame with nothing allocated, its words as before', () => {
  const settings = {
    ...PAGED_SHADOW_DEFAULT_SHADOWS,
    distanceFieldShadowing: true,
    fieldShadowQuality: 1,
  }
  // A sun whose distance-field cascade reaches past its cascades, and one at its defaults.
  const classic = {
    suns: [
      {
        mapId: 3,
        cascades: { ...DEFAULT_SUN_CASCADES, fieldDistance: 60000, fadeoutFraction: 0.25 },
      },
      { mapId: 9 },
    ],
    settings,
    nearCentimetres: 12.5,
    cascadeResolution: 2048,
  }
  const out = new Float32Array(4 * CLASSIC_VEC4S)
  writeClassicView(out, 0, classic)
  const words = out.slice()
  assert.ok(words[0]! > 0 && words[8]! > 0, 'each sun’s cascades')
  assert.ok(words[6]! > 0 && words[7]! > 0 && words[14]! > 0 && words[15]! > 0, 'each sun’s fade')
  assert.equal(words[4 * 16 + 3], 2048, 'the resolution')
  let other = 0
  const bytes = grown(() => {
    writeClassicView(out, 0, classic)
    if (out[0] !== words[0] || out[6] !== words[6] || out[15] !== words[15]) other++
  }, [writeClassicView, shadowFadeoutOf, writeFieldReach])
  assert.equal(other, 0, 'the same words at every frame')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
})
