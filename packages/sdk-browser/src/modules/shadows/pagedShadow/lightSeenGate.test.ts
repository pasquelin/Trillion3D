// The gates a local light's shadow passes (`pagedShadowLocalShadowGate`): the fade, the resolution on
// the screen, the point-light switches, a light's own scale and the cap under a spot's border.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SceneLight } from '../../../../../sdk-core/src/scene/light/contracts.ts'
import {
  pagedShadowLocalShadowGate,
  type PagedShadowGateView,
} from '../../../lighting/shadows/pagedShadow/localGate.ts'
import { PAGED_SHADOW_DEFAULT_SHADOWS } from '../../../lighting/shadows/pagedShadow/mapSettings.ts'
import { lamp, lampAt, projection } from './lightSeen.fixture.ts'

// The gates a local light's shadow passes (`pagedShadowLocalShadowGate`): a 1000-pixel square view whose
// projection scales are 1, so a light's radius spans 500 pixels at a distance of its own length.
const GATE_VIEW: PagedShadowGateView = {
  projection: projection,
  eye: [0, 0, 0],
  width: 1000,
  height: 1000,
}
const gate = (light: SceneLight, changes: Partial<typeof PAGED_SHADOW_DEFAULT_SHADOWS> = {}) =>
  pagedShadowLocalShadowGate(light, GATE_VIEW, { ...PAGED_SHADOW_DEFAULT_SHADOWS, ...changes })

test('the shadow fade: none at the least resolution, rising to the whole one by the exponent, read by the gate', () => {
  // A point light of range `range` at 10 m, a view whose radius spans 50 texels per metre of range
  // (texels per pixel 1): its resolution is 50 × range. The gate takes the shadow where the fade
  // passes 1/256: the share of the range, its first step taken off, to the exponent, which gives
  // the resolution it flips at.
  const taken = (resolution: number, changes: Partial<typeof PAGED_SHADOW_DEFAULT_SHADOWS>) =>
    gate(lampAt('point', 10, resolution / 50), { shadowTexelsPerPixelPoint: 1, ...changes })
  for (const exponent of [0.25, 0.5, 1]) {
    const range = {
      shadowMinResolution: 32,
      shadowFadeStartSize: 64,
      shadowFadeCurve: exponent,
    }
    const first = (1 / 32) ** exponent
    // fade(r) = 1/256  <=>  ((r - 32) / 32) ^ exponent = first + (1 - first) / 256.
    const flips = 32 + 32 * (first + (1 - first) / 256) ** (1 / exponent)
    assert.equal(taken(flips + 0.01, range), true, `${exponent}: just past`)
    assert.equal(taken(flips - 0.01, range), false, `${exponent}: just short`)
    assert.equal(taken(32, range), false, 'at the least resolution: none')
    assert.equal(taken(64.5, range), true, 'past the whole one: whole')
  }
  // A least resolution at or past the whole one leaves no range between: 0 or 1.
  const none = { shadowMinResolution: 35, shadowFadeStartSize: 30 }
  assert.deepEqual([taken(40, none), taken(20, none)], [true, false])
})

test('a local light takes a shadow while its resolution on the screen is past the fade', () => {
  for (const kind of ['point', 'rect', 'spot'] as const) {
    assert.equal(gate(lampAt(kind, 5)), true, `${kind} near`)
    assert.equal(gate(lampAt(kind, 500)), false, `${kind} far`)
  }
  // A point light of range 1 at 20 m is 31.8 texels, a rectangle's as many; the spot's texels are
  // twice as many per pixel, though its bounds are the cone's end.
  assert.equal(gate(lampAt('point', 20)), false)
  assert.equal(gate(lampAt('point', 15)), true, '42.4 texels')
  assert.equal(gate(lampAt('point', 20), { shadowTexelsPerPixelPoint: 3 }), true, 'its own texels')
  assert.equal(gate(lampAt('rect', 20), { shadowTexelsPerPixelPoint: 3 }), false)
  assert.equal(gate(lampAt('rect', 20), { shadowTexelsPerPixelRect: 3 }), true)
  assert.equal(gate(lampAt('spot', 20), { shadowTexelsPerPixelSpot: 40 }), true)
  assert.equal(gate(lampAt('point', 15), { shadowMinResolution: 50 }), false)
  assert.equal(gate(lampAt('point', 20), { shadowMinResolution: 0, shadowFadeStartSize: 0 }), true)
  const sun: SceneLight = { ...lamp([0, 0, 0], 1), kind: 'directional', direction: [0, -1, 0] }
  assert.equal(gate(sun, { shadowMinResolution: 1e6 }), true, 'a sun has none')
})

test('the point-light switches gate a point and a rectangle, never a spot', () => {
  for (const off of ['shadowPointLightShadows', 'shadowPointLightCubemaps'] as const) {
    assert.equal(gate(lampAt('point', 5), { [off]: false }), false, `${off} point`)
    assert.equal(gate(lampAt('rect', 5), { [off]: false }), false, `${off} rect`)
    assert.equal(gate(lampAt('spot', 5), { [off]: false }), true, `${off} spot`)
  }
})

test('a light’s own resolution scale: 0 takes the shadow away, a larger one keeps a far light', () => {
  const far = lampAt('point', 20)
  assert.equal(gate({ ...far, shadowResolutionScale: 2 }), true, '63.6 texels')
  assert.equal(gate({ ...lampAt('point', 5), shadowResolutionScale: 0 }), false)
  const near = { ...lampAt('point', 5), shadowResolutionScale: 0 }
  // Off, the zero scale only brings the resolution to 0, which the fade reads — unless it reads
  // the resolution before the scale.
  assert.equal(gate(near, { shadowResolutionScaleZeroDisables: false }), false)
  assert.equal(
    gate(near, { shadowResolutionScaleZeroDisables: false, shadowFadeUsesResolutionScale: false }),
    true,
  )
  // The most texels holds a raised resolution; a spot's map takes its border off it.
  assert.equal(
    gate({ ...lampAt('point', 5), shadowResolutionScale: 100 }, { shadowMaxResolution: 30 }),
    false,
  )
  assert.equal(
    gate({ ...lampAt('spot', 5), shadowResolutionScale: 100 }, { shadowMaxResolution: 39 }),
    false,
  )
  assert.equal(
    gate({ ...lampAt('spot', 5), shadowResolutionScale: 100 }, { shadowMaxResolution: 50 }),
    true,
  )
})

test('a cap under the border of a spot’s map holds its shadow to nothing, it does not lift the cap', () => {
  // A resolution cap of 4 texels leaves a spot's map (a 4-texel border each side) none, a point
  // light's cube 4: neither shadow is whole enough to be taken.
  for (const kind of ['spot', 'point'] as const)
    assert.equal(gate(lampAt(kind, 5), { shadowMaxResolution: 4 }), false, kind)
  assert.equal(gate(lampAt('spot', 5), { shadowMaxResolution: 2048 }), true, 'the default cap')
})
