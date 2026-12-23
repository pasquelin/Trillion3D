// What the fine ripples' programs compute (`ripplesWgsl.ts`), the shipped text run in JavaScript: images that tile, steep as said,
// and one slope at a point for the water's surface and for the caustics under it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { causticDrawShader } from '../caustics/causticsWgsl.ts'
import { RIPPLE_SIDE } from './layout.ts'
import { writeRippleSlide } from './ripplePlan.ts'
import { RIPPLE_SURFACE_WGSL, rippleImageShader } from './ripplesWgsl.ts'

type V2 = [number, number]
type V3 = [number, number, number]
type V4 = [number, number, number, number]

const { rippleTexel, rippleNoise } = shaderRun<{
  rippleTexel(t: V2, layer: number): V3
  rippleNoise(t: V2, cells: number, layer: number): number
}>(rippleImageShader(), ['rippleTexel', 'rippleNoise'], {})

test('an image tiles: past its last texel comes its first', () => {
  for (const [x, y] of [
    [0, 17],
    [200, 0],
  ] as V2[])
    assert.equal(rippleNoise([x + RIPPLE_SIDE, y - RIPPLE_SIDE], 12, 1), rippleNoise([x, y], 12, 1))
})

test('the slope of the images is 1, root mean square, about a mean of none', () => {
  let square = 0,
    count = 0
  const mean = [0, 0]
  for (const layer of [0, 1])
    for (let y = 3; y < RIPPLE_SIDE; y += 13)
      for (let x = 5; x < RIPPLE_SIDE; x += 13) {
        const [a, b, squared] = rippleTexel([x, y], layer)
        assert.ok(Math.abs(a * a + b * b - squared) < 1e-6)
        square += squared
        mean[0]! += a
        mean[1]! += b
        count++
      }
  const rms = Math.sqrt(square / count)
  assert.ok(rms > 0.85 && rms < 1.15, `${rms}`)
  assert.ok(Math.hypot(mean[0]!, mean[1]!) / count < 0.15, `${mean} of ${count}`)
})

/** Images whose slope is a function of the place alone, each layer's own. */
const slopeAt = ([u, v]: V2, layer: number): V4 => {
  const a = Math.sin(6.283185 * (u + 2 * v) + layer),
    b = Math.cos(6.283185 * (2 * u - v))
  return [a, b, a * a + b * b, 0]
}
const TILE = 5
const NONE = -1

/** The surface's read at the time `time`, over water at rest at the height 0. */
function surfaceAt(time: number, strength = 0.1, image = slopeAt) {
  const slide = new Float32Array(4)
  writeRippleSlide(slide, 0, { tile: TILE, strength, speed: 0.25, time })
  const { rippledSurface } = shaderRun<{
    rippledSurface(ripples: object, n: V3, rough: number, at: V3, dx: V3, dy: V3): V4
  }>(wgslModule(RIPPLE_SURFACE_WGSL), ['rippledSurface'], {
    rippleImages: null,
    rippleSampler: null,
    textureSampleGrad: (_t: unknown, _s: unknown, uv: V2, layer: number) => image(uv, layer),
  })
  const ripples = {
    rippleSlide: [...slide],
    ripplePerMetre: 1 / TILE,
    rippleStrength: strength,
    rippleLevels: [0, 0, 0, 0],
    rippleReaches: [0.1, NONE, NONE, NONE],
  }
  return (n: V3, rough: number, at: V3, dx: V3, dy: V3) =>
    rippledSurface(ripples, n, rough, at, dx, dy)
}
const UP: V3 = [0, 1, 0]
const PIXEL: V3 = [0.01, 0, 0]

test('the caustics bend the light by the very slope the surface shows, at the same place and time', () => {
  const time = 12.5,
    origin: V2 = [140.25, -60.5],
    slide = new Float32Array(4)
  writeRippleSlide(slide, 0, { tile: TILE, strength: 0.1, speed: 0.25, time }, ...origin)
  const { causticRipple } = shaderRun<{ causticRipple(layer: number, at: V2): V2 }>(
    causticDrawShader(true),
    ['causticRipple'],
    {
      causticMap: {
        slide: [...slide],
        perMetre: 1 / TILE,
        strength: 0.1,
        windows: [[0, 0, 12, 13.8]],
      },
      rippleImages: null,
      rippleSampler: null,
      textureSampleLevel: (_t: unknown, _s: unknown, uv: V2, layer: number) => slopeAt(uv, layer),
    },
  )
  const surface = surfaceAt(time)
  for (const at of [
    [0, 0],
    [1.75, -2.5],
    [-3.1, 0.4],
  ] as V2[]) {
    const [x, y, z] = surface(UP, 0, [at[0] + origin[0], 0, at[1] + origin[1]], PIXEL, PIXEL)
    const slope = causticRipple(0, at)
    assert.ok(Math.hypot(slope[0] + x / y, slope[1] + z / y) < 1e-4, `at ${at.join()}`)
    assert.ok(Math.hypot(...slope) > 1e-3)
  }
})

test('seen from under it, the surface is the same one', () => {
  const surface = surfaceAt(3)
  const above = surface(UP, 0, [1, 0, 2], PIXEL, PIXEL),
    under = surface([-0, -1, -0], 0, [1, 0, 2], PIXEL, PIXEL)
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(above[k]! + under[k]!) < 1e-6)
})

test('water away from the levels the waves carry, and a wall of it, lie still', () => {
  const surface = surfaceAt(3)
  assert.deepEqual([...surface(UP, 0.2, [1, 0.5, 2], PIXEL, PIXEL)], [0, 1, 0, 0.2])
  const [x, y, z] = surface([1, 0, 0], 0, [1, 0, 2], PIXEL, PIXEL)
  assert.deepEqual([x, y, z], [1, 0, 0])
})

test('far off, the slopes a pixel averages away become roughness', () => {
  // The last level: no slope left, all of its square.
  const far = surfaceAt(3, 0.1, () => [0, 0, 1, 0])(UP, 0, [1, 0, 2], PIXEL, PIXEL)
  assert.deepEqual([...far.slice(0, 3)], [0, 1, 0])
  assert.ok(
    Math.abs(far[3] ** 4 - 0.01) < 1e-6,
    'the square of the roughness’ slope is the ripples’',
  )
  const near = surfaceAt(3)(UP, 0.3, [1, 0, 2], PIXEL, PIXEL)
  assert.ok(Math.abs(near[3] - 0.3) < 1e-6, 'none lost up close')
})
