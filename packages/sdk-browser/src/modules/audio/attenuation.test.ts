// The attenuation (its shapes, its air, its focus, its reverb send and its Doppler node), in metres: each curve
// and shape at points whose level the formulas give by hand.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { airCutoff, dopplerPitch, focusFactor, reverbWet, shapeGain } from './attenuation.ts'
import type { SoundAttenuation } from '../../../../sdk-core/src/modules/audio/soundSettings.ts'
import { translation } from '../../../../math/src/matrix/matrix4.fixture.ts'

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

/** A node standing at `(x, y, z)`, unturned: its world matrix. */
/** A node at the origin turned a quarter about `+y`: its `x` is the world's `-z`. */
const quarter = [0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]

/** The level of a point sound (a sphere of no radius) along `settings`' curve, `distance` metres
 *  into a falloff of `falloff`, the distance scaled by `scale`. */
const curveGain = (settings: SoundAttenuation, distance: number, falloff: number, scale = 1) =>
  shapeGain(
    { ...settings, radius: 0, falloffDistance: falloff },
    translation(0, 0, 0),
    [distance, 0, 0],
    scale,
  )

test('each curve falls over the falloff', () => {
  const curve = (name: SoundAttenuation['curve'], extra: SoundAttenuation = {}) => ({
    curve: name,
    ...extra,
  })
  close(curveGain(curve('linear'), 9, 36), 0.75, 'linear')
  close(curveGain(curve('logarithmic'), 9, 36), 0.5 * Math.log(4), 'logarithmic')
  close(curveGain(curve('inverse'), 1.8, 36), 0.4, 'inverse')
  close(curveGain(curve('logReverse'), 18, 36), 1 + 0.5 * Math.log(0.5), 'log reverse')
  assert.equal(curveGain(curve('logReverse'), 40, 36), 0, 'log reverse past its end')
  close(curveGain(curve('naturalSound'), 18, 36), 10 ** (-30 / 20), 'natural at half')
  close(curveGain(curve('naturalSound', { falloffMode: 'hold' }), 72, 36), 10 ** (-60 / 20), 'held')
  assert.equal(curveGain(curve('naturalSound', { falloffMode: 'silent' }), 36, 36), 0, 'silent')
  close(curveGain(curve('naturalSound'), 72, 36), 10 ** (-120 / 20), 'continues')
  close(curveGain(curve('custom', { customCurve: [0, 1, 0.5, 0.2, 1, 0] }), 9, 36), 0.6, 'custom')
  close(curveGain(curve('linear'), 9, 36, 2), 0.5, 'a distance scaled by the focus')
})

test('a point source falls by the inverse distance law from its edge, silent at its falloff end', () => {
  const source = { radius: 2, falloffDistance: 238, curve: 'pointSource' as const }
  assert.equal(shapeGain(source, translation(0, 0, 0), [2, 0, 0]), 1, 'full at its edge')
  close(shapeGain(source, translation(0, 0, 0), [8, 0, 0]), 2 / 8, 'its radius over the distance')
  close(shapeGain(source, translation(0, 0, 0), [16, 0, 0]), 2 / 16, '6 dB lower each doubling')
  assert.equal(shapeGain(source, translation(0, 0, 0), [240, 0, 0]), 0, 'silent at its end')
  // Faded over the falloff's last tenth: half its law's level half way through that tenth.
  close(
    shapeGain(source, translation(0, 0, 0), [2 + 0.95 * 238, 0, 0]),
    (2 / (2 + 0.95 * 238)) * 0.5,
    'fading',
  )
})

test('a point source is full, never louder, with the listener inside a capsule', () => {
  const capsule = {
    shape: 'capsule' as const,
    radius: 1,
    halfHeight: 5,
    falloffDistance: 100,
    curve: 'pointSource' as const,
  }
  assert.equal(shapeGain(capsule, translation(0, 0, 0), [0, 0, 0]), 1, 'on its axis')
  assert.equal(
    shapeGain(capsule, translation(0, 0, 0), [0.5, 2, 0]),
    1,
    'between its axis and its skin',
  )
  close(shapeGain(capsule, translation(0, 0, 0), [3, 0, 0]), 1 / 3, 'past its skin, the law')
})

test("a point source cone is loudest inside its angle, its angle's falloff a straight line", () => {
  const cone = {
    shape: 'cone' as const,
    radius: 10,
    coneAngle: 30,
    coneFalloffAngle: 30,
    falloffDistance: 10,
    curve: 'pointSource' as const,
  }
  assert.equal(shapeGain(cone, translation(0, 0, 0), [0, 0, -5]), 1, 'ahead, inside its angle')
  const degrees = (45 * Math.PI) / 180
  const sideways = [Math.sin(degrees) * 5, 0, -Math.cos(degrees) * 5]
  close(shapeGain(cone, translation(0, 0, 0), sideways), 0.5, 'half way through its angle')
  assert.equal(shapeGain(cone, translation(0, 0, 0), [0, 0, 5]), 0, 'behind it')
})

test('a sphere is full inside its radius and silent past its falloff', () => {
  const sphere = { radius: 2, falloffDistance: 10 }
  assert.equal(shapeGain(sphere, translation(0, 0, 0), [1, 0, 0]), 1)
  close(shapeGain(sphere, translation(0, 0, 0), [0, 7, 0]), 0.5, 'half way through its falloff')
  assert.equal(shapeGain(sphere, translation(0, 0, 0), [0, 0, 12]), 0)
  assert.equal(shapeGain({ ...sphere, attenuate: false }, translation(0, 0, 0), [0, 0, 50]), 1)
})

test("a box is read along the node's own axes, and is silent past its falloff whatever the curve", () => {
  const box = { shape: 'box' as const, extent: [4, 1, 1] as const, falloffDistance: 10 }
  // Turned a quarter, the box's long side lies along the world's `z`.
  assert.equal(shapeGain(box, quarter, [0, 0, 3.5]), 1)
  close(shapeGain(box, quarter, [3.5, 0, 0]), 1 - 2.5 / 10, 'across its short side')
  assert.equal(shapeGain({ ...box, curve: 'inverse' }, translation(0, 0, 0), [16, 0, 0]), 0)
})

test("a capsule stands along the node's up, and is a sphere when no taller than its radius", () => {
  const capsule = { shape: 'capsule' as const, radius: 1, halfHeight: 5, falloffDistance: 10 }
  assert.equal(shapeGain(capsule, translation(0, 0, 0), [0, 4.5, 0]), 1)
  close(shapeGain(capsule, translation(0, 0, 0), [6, 3, 0]), 1 - 5 / 10, 'beside its segment')
  close(shapeGain({ ...capsule, halfHeight: 1 }, translation(0, 0, 0), [0, 6, 0]), 0.5, 'a sphere')
})

test('a cone hears ahead of the node (-z), fades past its angle, and keeps its own sphere', () => {
  const cone = {
    shape: 'cone' as const,
    radius: 10,
    coneAngle: 30,
    coneFalloffAngle: 30,
    falloffDistance: 10,
  }
  assert.equal(shapeGain(cone, translation(0, 0, 0), [0, 0, -5]), 1)
  const sideways = (degrees: number) => [
    Math.sin((degrees * Math.PI) / 180) * 5,
    0,
    -Math.cos((degrees * Math.PI) / 180) * 5,
  ]
  close(shapeGain(cone, translation(0, 0, 0), sideways(45)), 0.5, 'half way through its angle')
  assert.equal(shapeGain(cone, translation(0, 0, 0), [0, 0, 5]), 0, 'behind it')
  const sphere = { ...cone, coneSphereRadius: 6, coneSphereFalloff: 2 }
  assert.equal(
    shapeGain(sphere, translation(0, 0, 0), [0, 0, 5]),
    1,
    'behind it, inside its sphere',
  )
  const offset = { ...cone, coneOffset: 4, radius: 3 }
  assert.equal(shapeGain(offset, translation(0, 0, 0), [0, 0, 1.5]), 1, 'its apex behind the node')
})

test('the air closes a low-pass with the distance past the radius, in a line or on the log scale', () => {
  const air = {
    airAbsorption: true,
    radius: 4,
    lpfDistanceMin: 10,
    lpfDistanceMax: 30,
    lpfFrequencyAtMin: 20000,
    lpfFrequencyAtMax: 200,
  }
  assert.equal(airCutoff({ ...air, airAbsorption: false }, 100), 20000)
  assert.equal(airCutoff(air, 10), 20000)
  close(airCutoff(air, 24), 10100, 'half way')
  close(airCutoff({ ...air, logFrequencyScaling: true }, 24), 2000, 'half way on the log scale')
  assert.equal(airCutoff(air, 100), 200)
})

test('the focus is 0 within its azimuth, 1 past the other, a line between', () => {
  assert.equal(focusFactor({}, 10), 0)
  close(focusFactor({}, 45), 0.5, 'half way')
  assert.equal(focusFactor({}, 90), 1)
  assert.equal(focusFactor({ focusAzimuth: 40, nonFocusAzimuth: 40 }, 40), 1)
})

test('the reverb share grows with the distance from the radius to its end', () => {
  close(reverbWet({}, 4), 0.3, 'at the radius')
  close(reverbWet({}, 22), 0.625, 'half way')
  close(reverbWet({}, 80), 0.95, 'past the falloff')
  assert.equal(reverbWet({ reverbSend: false }, 22), 0)
})

test("the Doppler pitch rises toward the listener and falls away, by the air's speed", () => {
  close(dopplerPitch(33, 1), 1 / 0.9, 'toward at a tenth of the speed of sound')
  close(dopplerPitch(-33, 1), 1 / 1.1, 'away')
  close(dopplerPitch(33, 0.5), 1 + (1 / 0.9 - 1) / 2, 'half the intensity')
  assert.equal(dopplerPitch(33, 0), 1)
  assert.ok(Number.isFinite(dopplerPitch(330, 1)), 'at the speed of sound, bounded')
})
