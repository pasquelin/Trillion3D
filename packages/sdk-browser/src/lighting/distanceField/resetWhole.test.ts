// A frame that begins the page tables and the free list again composites every clipmap of every
// cache whole: a clipmap it left out would read none of its pages — its rays the coarse mip alone —
// until it is next composited whole. Red at the base: with partial updates off, each turn began the
// tables again under the clipmaps whose turn it was not (the whole image's light changed, the road
// bluer, the far clipmaps empty); and a new exponent, which leaves the fourth clipmap's extent as it
// was, began them again without composing that one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  WORLD_FIELD_RULES,
  type WorldFieldSettings,
} from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { clipmapExtent, numClipmaps } from '../../../../sdk-core/src/lighting/worldField.ts'
import { CACHE_FULL } from './objectTracker.ts'
import type { Vec3 } from './regionBounds.ts'
import { createRegionState, endFrame, planRegions } from './updateRegions.ts'

const EYE: Vec3 = [0, 170, 0]

/** The plans of `frames` frames of a still camera, the settings of frame `f` `settingsAt(f)`. */
function planned(frames: number, settingsAt: (f: number) => WorldFieldSettings) {
  const state = createRegionState()
  return Array.from({ length: frames }, (_, f) => {
    const settings = settingsAt(f)
    const plan = planRegions(state, {
      settings,
      clipmaps: numClipmaps(settings),
      origin: EYE,
      view: IDENTITY_MATRIX4,
      frame: f,
      delta: 1 / 30,
      modified: [[], []],
      token: 0,
      reallocated: false,
    })
    endFrame(state, f, true)
    return plan
  })
}

/** Every frame of `plans` that begins the tables again composites every clipmap of every cache whole. */
function resetsWhole(plans: ReturnType<typeof planned>) {
  const resets: number[] = []
  plans.forEach(({ reset, caches }, f) => {
    if (!reset) return
    resets.push(f)
    for (const cache of caches)
      for (const plan of cache)
        assert.notEqual(plan.reason, '', `frame ${f}, clipmap ${plan.index}`)
  })
  return resets
}

test('with partial updates off, a clipmap composited whole at its turn leaves the others their pages', () => {
  const settings = resolveSettings(WORLD_FIELD_RULES, {
    worldFieldPartialUpdates: false,
  })
  const plans = planned(40, () => settings)
  assert.deepEqual(resetsWhole(plans), [0], 'the first frame alone begins the tables again')
  // Each later frame composites the clipmaps of its turn whole, the others not at all.
  for (let f = 1; f < plans.length; f++) {
    const whole = plans[f].caches[CACHE_FULL].filter(({ reason }) => reason)
    assert.ok(whole.length > 0 && whole.length < numClipmaps(settings), `frame ${f}`)
  }
})

test('settings that change one clipmap and keep another composite them all whole as they begin the tables again', () => {
  const before = resolveSettings(WORLD_FIELD_RULES, {})
  const after = resolveSettings(WORLD_FIELD_RULES, {
    worldFieldClipmapExponent: 4,
  })
  const kept = numClipmaps(before) - 1
  assert.equal(clipmapExtent(after, kept), clipmapExtent(before, kept), 'the last clipmap kept')
  assert.notEqual(clipmapExtent(after, 0), clipmapExtent(before, 0), 'the first one changed')
  const plans = planned(12, (f) => (f < 5 ? before : after))
  assert.deepEqual(resetsWhole(plans), [0, 5])
})
