// A pixel no probe stands for (`integrateWgsl.ts`, `spPickProbes`; `temporalWgsl.ts`, `estimated`): a small surface the tile's probes
// and its adaptive samples all missed reads the probes nearest its plane — the gentler plane's weights however little they weigh, else
// the probes on a lit surface by their place —, an estimate (its noise -1) the temporal pass takes whole where the pixel holds no history
// and leans on as on no reading where it holds one. It read nothing, and where it was new on screen held nothing: black at every image
// it was missed, a car's rear face black and speckled some images, grey others.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from '../../modules/bounce/screen/integratePassWgsl.ts'
import { INTEGRATE_TILE_MODE } from './screen/screenProbeLayout.ts'
import { temporalShader } from '../../modules/bounce/screen/temporalWgsl.ts'
import { LONGEST, temporalPixel } from './temporalPixel.fixture.ts'

const code = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

/** The weights of the four uniform probes round a pixel (`spInterpolation`): by its plane, by the gentler plane, by its place alone. */
type Weights = { w: number[]; fallback: number[]; near: number[] }
type Picked = { atlas: number[][]; weights: number[]; valid: boolean; estimated: boolean }

const zero = [0, 0, 0, 0]

/** The integration of the pixel (3, 3) of a 64 × 64 image of tiles of 16 on a plane facing up at a depth of 10, whose four uniform
 *  probes weigh `weights` and no adaptive one better, the diffuse light of what it reads 0.4 and a share `moving` of each probe's rays
 *  moving: the probes it picks and what it writes. */
const integrate = (weights: Weights, moving = 0.01) => {
  const run = shaderRun<{
    spPickProbes: (pixel: number[], offset: number[], s: object, depth: number) => Picked
    spIntegrate: (
      pixel: number[],
      cell: number[],
      s: object,
      mode: number,
      withBack: boolean,
      sky: number[],
    ) => { light: number[]; noise: number }
  }>(code, ['spPickProbes', 'spIntegrate'], {
    sp: {
      size: [64, 64, 16, 0],
      grid: [4, 4, 4, 0],
      mode: [0, 0, 0, 0],
      motion: [0.005, 10, 0.9, 0],
      frames: [0, 0, 0, 0],
    },
    spInterpolation: () => ({ ...weights, tile: [0, 0] }),
    spAdaptiveCorner: (tile: number[]) => ({ place: tile, weight: [0, 0], found: false }),
    // The weights are given: the image's normal they read their probes behind the surface by is the plane's (`screenProbeBehind.test.ts`).
    spEyeNormal: () => [0, 1, 0],
    spJitterOffset: () => [0, 0],
    spDepthOf: () => 10,
    spProbesSpread: () => [0.4, 0],
    probeMoving: new Array(16).fill(moving),
    spDiffuse: () => [0.4, 0.4, 0.4],
    spRoughSpecular: () => [0, 0, 0],
    spPickedIrradiance: () => [0, 0, 0],
    blueNoiseScalar: () => 0.5,
  })
  const s = {
    lit: true,
    P: [3, 0, 3],
    N: [0, 1, 0],
    z: 0.5,
    foliage: false,
    hair: false,
    backface: false,
  }
  return {
    picked: run.spPickProbes([3, 3], [0, 0], s, 10),
    read: run.spIntegrate([3, 3], [3, 3], s, INTEGRATE_TILE_MODE.simple, false, [0, 1, 0, 1]),
  }
}

const close = (a: number[], b: number[]) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-9)

test('a pixel its probes stand for reads them as before: by its plane, else by the gentler plane, measured', () => {
  const plane = integrate({
    w: [0.3, 0.1, 0, 0],
    fallback: [0.9, 0.9, 0, 0],
    near: [0.25, 0.25, 0.25, 0.25],
  }).picked
  assert.ok(
    close(plane.weights, [0.75, 0.25, 0, 0]) && plane.valid && !plane.estimated,
    `${plane.weights}`,
  )
  const gentler = integrate({
    w: [0.004, 0.004, 0, 0],
    fallback: [0.2, 0.2, 0, 0],
    near: [0.25, 0.25, 0.25, 0.25],
  }).picked
  assert.ok(
    close(gentler.weights, [0.5, 0.5, 0, 0]) && gentler.valid && !gentler.estimated,
    `${gentler.weights}`,
  )
})

test('a pixel no probe stands for has its light estimated from the probes nearest its plane, else from those on a lit surface round it', () => {
  // The gentler plane's weights under the minimum, however little: the nearest plane by far.
  const nearest = integrate({
    w: zero,
    fallback: [1e-6, 3e-6, 0, 0],
    near: [0.25, 0.25, 0.25, 0.25],
  }).picked
  assert.ok(close(nearest.weights, [0.25, 0.75, 0, 0]), `${nearest.weights}`)
  assert.deepEqual([nearest.valid, nearest.estimated], [true, true], 'read, as an estimate')
  // Every probe too far off its plane for them (under the denormals): those on a lit surface by their place in the tile.
  const placed = integrate({ w: zero, fallback: [1e-35, 0, 0, 0], near: [0.1, 0.3, 0, 0] }).picked
  assert.ok(close(placed.weights, [0.25, 0.75, 0, 0]) && placed.estimated, `${placed.weights}`)
  // No probe round it on a lit surface: it reads none.
  const none = integrate({ w: zero, fallback: zero, near: zero }).picked
  assert.deepEqual([none.weights, none.valid, none.estimated], [zero, false, false])
})

test('the estimate is written as the probes’ light, never zero, its noise -1: none measured', () => {
  const { read } = integrate({ w: zero, fallback: zero, near: [0.25, 0.25, 0.25, 0.25] })
  assert.ok(Math.abs(read.light[0]! - 0.4) < 0.01, `the probes' light: ${read.light}`)
  assert.ok(
    read.light[3]! > 0,
    'a reading: the share of its light that moves, a four-thousandth at least',
  )
  assert.equal(read.noise, -1)
  const measured = integrate({ w: [0.3, 0.1, 0, 0], fallback: zero, near: zero }).read
  assert.equal(
    measured.noise,
    0,
    'a reading the probes stand for keeps its spread: none of one probe',
  )
})

/** A road pixel of settled occlusion whose fresh light `fresh` the probes only estimated (`noise` -1, a share `moving` of it moving),
 *  its history `kept` (its light over `counts`, its short memory) or none. */
const estimate = (
  fresh: number,
  moving: number,
  kept?: { light: number; counts: number[]; short?: number[] },
  pre?: number,
) =>
  temporalPixel({
    fresh: [fresh, fresh, fresh, moving],
    noise: -1,
    occlusion: [0, 1, 0, 0.6],
    hood: [
      [0, 1, 0, 0.6],
      [0.05, 0.05, 0.05, 0.05],
    ],
    ...(kept && {
      kept: {
        light: [kept.light, kept.light, kept.light],
        occlusion: [0, 1, 0, 0.6],
        counts: kept.counts,
        short: kept.short,
      },
    }),
    ...(pre !== undefined && {
      pre: { light: [pre, pre, pre], deviation: [0.02, 0.02, 0.02], support: 6 },
    }),
  })

test('a pixel that holds no history takes the estimate whole, and leaves no noise measured for its short memory', () => {
  const pixel = estimate(0.5, 0.004)
  assert.ok(Math.abs(pixel.light[0]! - 0.5) < 0.01, `the estimate: ${pixel.light}`)
  assert.ok(Math.abs(pixel.memory[0]! - 0.5) < 1e-3, `${pixel.memory}`)
  assert.equal(pixel.memory[1], 0, 'none measured: the next image weighs no change against it')
})

test('a history leans on an estimate as on no reading: no change past its noise cuts it, no box near a mover holds it', () => {
  // The road's light 0.8 over ten images, its short memory 0.8 with an eighth of noise; the estimate 0.1. Measured, it lay past six
  // noises: the history taken half way to it and cut to five images.
  const pixel = estimate(0.1, 0.004, {
    light: 0.8,
    counts: [LONGEST, 0, LONGEST],
    short: [0.8, 0.125],
  })
  assert.equal(pixel.frames, LONGEST, 'its ten images')
  assert.ok(
    Math.abs(pixel.light[0]! - (0.8 - 0.7 / 41)) < 0.01,
    `a forty-first of the estimate: ${pixel.light}`,
  )
  assert.ok(
    Math.abs(pixel.memory[0]! - 0.8) < 1e-3 && pixel.memory[1] === 0.125,
    `the memory it held: ${pixel.memory}`,
  )
  // Near a mover (the fast update at a half: five images) the estimate is not pre-blurred, and leans on its five images.
  const near = estimate(0.3, 0.06, { light: 0.8, counts: [LONGEST, 0, LONGEST] }, 0.3)
  assert.equal(near.preBlurred, false, 'an estimate is no measure the box could hold a history to')
  assert.ok(
    Math.abs(near.light[0]! - (0.8 - 0.5 / 21)) < 0.01,
    `a twenty-first of the estimate: ${near.light}`,
  )
})

test('an estimate is no measure a neighbour’s range or box is made of: the texel is passed, as one that read nothing', () => {
  // Every texel round the pixel (32, 32) of a 64 × 64 image of tiles of 16 estimated at 0.1, on the pixel's plane.
  const { spLightRange, spPreBlur } = shaderRun<{
    spLightRange: (at: number[], light: number[], rough: number[]) => number[][]
    spPreBlur: (...args: unknown[]) => { support: number }
  }>(temporalShader(1, [4, 2], true, 1), ['spLightRange', 'spPreBlur'], {
    sp: { size: [64, 64, 16, 0] },
    spFreshOf: () => ({
      light: [0.1, 0.1, 0.1, 0.5],
      rough: [0, 0, 0],
      back: [0, 0, 0],
      noise: -1,
    }),
    spDepthOf: () => 10,
    spSurfaceAt: () => ({ lit: true, P: [0, 0, 0], N: [0, 1, 0], z: 0.5, foliage: false }),
    spOcclusionTexel: () => [0, 1, 0, 0.8],
  })
  const range = spLightRange([32, 32], [0.8, 0.8, 0.8], [0.2, 0.2, 0.2])
  assert.deepEqual(
    range,
    [
      [0.8, 0.8, 0.8],
      [0.8, 0.8, 0.8],
      [0.2, 0.2, 0.2],
      [0.2, 0.2, 0.2],
    ],
    'the pixel’s own light alone',
  )
  const own = { light: [0.8, 0.8, 0.8, 1], rough: [0, 0, 0], back: [0, 0, 0], noise: 0 }
  const s = { lit: true, P: [0, 0, 0], N: [0, 1, 0], z: 0.5, foliage: false }
  assert.equal(
    spPreBlur([32, 32], s, own, [0, 1, 0, 0.5], true, [0, 0], 4, 8, 0.25, false).support,
    1,
    'the pixel alone',
  )
})

test('a small moving surface no probe stands for, over two images: the probes’ light at each, never black', () => {
  // Every probe round it too far off its plane; their rays half moving. It read nothing and held nothing: black at both.
  const { read } = integrate({ w: zero, fallback: zero, near: [0.25, 0.25, 0.25, 0.25] }, 0.5)
  const surface = (kept?: { light: number; counts: number[]; short?: number[] }) =>
    estimate(read.light[0]!, read.light[3]!, kept)
  const first = surface()
  assert.ok(Math.abs(first.light[0]! - 0.4) < 0.015, `the first image: ${first.light}`)
  const second = surface({
    light: first.light[0]!,
    counts: [first.frames, first.fastHeld, first.occlusionFrames],
    short: first.memory,
  })
  assert.ok(Math.abs(second.light[0]! - 0.4) < 0.015, `the second image: ${second.light}`)
})
