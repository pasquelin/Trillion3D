// A pixel no probe stands for (`integrateWgsl.ts`, `spPickProbes`; `temporalWgsl.ts`, `estimated`): a small surface the tile's probes
// and its adaptive samples all missed reads the probes nearest its plane — the gentler plane's weights however little they weigh, else
// the probes on a lit surface by their place —, an estimate (its noise -1) the temporal pass takes as any read of the probes, blended
// with the pixel's history. It read nothing, and where it was new on screen held nothing: black at every image it was missed, a car's rear face black and
// speckled some images, grey others.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader, temporalShader } from '../../modules/bounce/kit.fixture.ts'
import { INTEGRATE_TILE_MODE } from './screen/screenProbeLayout.ts'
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
    spPickProbes: (pixel: number[], s: object, depth: number) => Picked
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
    spInterpolation: () => ({ ...weights, blend: [0.25, 0.25, 0.25, 0.25], tile: [0, 0] }),
    spAdaptiveCorner: (tile: number[]) => ({ place: tile, weight: [0, 0], found: false }),
    // The weights are given: the image's normal they read their probes behind the surface by is the plane's (`screenProbeBehind.test.ts`).
    spEyeNormal: () => [0, 1, 0],
    spDepthOf: () => 10,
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
    picked: run.spPickProbes([3, 3], s, 10),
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
  // Every probe too far off its plane for them (their sum under twice the least an estimate leans on): those on a lit surface by
  // their place in the tile, the gentler plane's sliver handing over to them.
  const placed = integrate({ w: zero, fallback: [1e-35, 0, 0, 0], near: [0.1, 0.3, 0, 0] }).picked
  const byPlace = [0.25, 0.75, 0, 0]
  const handed = placed.weights.every((x, i) => Math.abs(x - byPlace[i]!) < 1e-4)
  assert.ok(handed && placed.estimated, `${placed.weights}`)
  // No probe round it on a lit surface: it reads none.
  const none = integrate({ w: zero, fallback: zero, near: zero }).picked
  assert.deepEqual([none.weights, none.valid, none.estimated], [zero, false, false])
})

test('the estimate is written as the probes’ light, never zero, its noise -1; a reading the probes stand for, 0', () => {
  const { read } = integrate({ w: zero, fallback: zero, near: [0.25, 0.25, 0.25, 0.25] })
  assert.ok(Math.abs(read.light[0]! - 0.4) < 0.01, `the probes' light: ${read.light}`)
  assert.ok(
    read.light[3]! > 0,
    'a reading: the share of its light that moves, a four-thousandth at least',
  )
  assert.equal(read.noise, -1)
  const measured = integrate({ w: [0.3, 0.1, 0, 0], fallback: zero, near: zero }).read
  assert.equal(measured.noise, 0)
})

/** A road pixel of settled occlusion whose fresh light `fresh` the probes only estimated (`noise` -1, a share `moving` of it moving),
 *  its history `kept` (its light over `counts`) or none. */
const estimate = (fresh: number, moving: number, kept?: { light: number; counts: number[] }) =>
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
      },
    }),
  })

test('an estimate is a read of the probes: whole with no history, blended with the history as any read', () => {
  const alone = estimate(0.5, 0.004)
  assert.ok(Math.abs(alone.light[0]! - 0.5) < 0.01, `the estimate: ${alone.light}`)
  // The road's light 0.8 over ten images; the estimate 0.1 enters at one over eleven.
  const held = estimate(0.1, 0.004, { light: 0.8, counts: [LONGEST, 0, LONGEST] })
  assert.equal(held.frames, LONGEST, 'its ten images kept')
  assert.ok(Math.abs(held.light[0]! - (0.8 - 0.7 / 11)) < 0.01, `blended: ${held.light}`)
})

test('a small moving surface no probe stands for, over two images: the probes’ light at each, never black', () => {
  // Every probe round it too far off its plane; their rays half moving. It read nothing and held nothing: black at both.
  const { read } = integrate({ w: zero, fallback: zero, near: [0.25, 0.25, 0.25, 0.25] }, 0.5)
  const surface = (kept?: { light: number; counts: number[] }) =>
    estimate(read.light[0]!, read.light[3]!, kept)
  const first = surface()
  assert.ok(Math.abs(first.light[0]! - 0.4) < 0.015, `the first image: ${first.light}`)
  const second = surface({
    light: first.light[0]!,
    counts: [first.frames, first.fastHeld, first.occlusionFrames],
  })
  assert.ok(Math.abs(second.light[0]! - 0.4) < 0.015, `the second image: ${second.light}`)
})
