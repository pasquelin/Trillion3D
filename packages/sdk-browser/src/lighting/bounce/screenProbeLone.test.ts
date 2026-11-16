// The one probe a pixel's weights rest on, behind a step of its surface (`integrateWgsl.ts`, `spPickProbes`, `spOnSurfaceOnScreen`;
// #1598): a van's rear face at 47 m whose four corners held the road's probes and one on its wheel, 47 cm behind the face under the
// bumper — the plane test weighs it half, the road's nothing —, read that wheel's dark nook whole once normalised: black at the
// images the tiles' jitter put a probe there. The way from the pixel to the probe tells the step from a surface that turns: such a
// pixel is estimated from the probes round it, that one left out; every other pixel reads its probes as before, bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from '../../modules/bounce/screen/integratePassWgsl.ts'

const code = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

type Picked = { atlas: number[][]; weights: number[]; valid: boolean; estimated: boolean }
type Weights = { w: number[]; fallback: number[]; near: number[] }

/** The point of the screen at pixel `at` and device depth `z` (the inverse of the depth, metres): its pixel times a 200th of the
 *  depth, at minus the depth — a pixel's footprint 5 cm at 10 m. */
const PIXEL = 0.005
const pointAt = (at: number[], z: number) => [(at[0]! * PIXEL) / z, (at[1]! * PIXEL) / z, -1 / z]

/** The face pixel (10, 8), at 10 m facing the eye along +z, and its one probe at pixel (25, 8) of corner 1 (tile (1, 0)). */
const PIXEL_AT = [10, 8]
const PROBE_AT = [25, 8]

/** What `spPickProbes` picks for the face pixel on the screen `depthAt`, its corners weighing `weights`; `foliage` a sheet's pixel. */
function pick(depthAt: (x: number) => number, weights: Weights, foliage = false): Picked {
  const z = (x: number) => (depthAt(x) > 0 ? 1 / depthAt(x) : 0)
  const pixels = new Array(16).fill(0)
  pixels[1] = PROBE_AT[0]! | (PROBE_AT[1]! << 16)
  const probe = pointAt([PROBE_AT[0]! + 0.5, PROBE_AT[1]! + 0.5], z(PROBE_AT[0]!))
  const run = shaderRun<{
    spPickProbes: (pixel: number[], offset: number[], s: object, depth: number) => Picked
  }>(code, ['spPickProbes'], {
    sp: { size: [64, 64, 16, 0], grid: [4, 4, 4, 0], mode: [0, 0, 0, 0], frames: [0, 0, 0, 0] },
    spInterpolation: () => ({
      w: [...weights.w],
      fallback: [...weights.fallback],
      near: [...weights.near],
      tile: [0, 0],
    }),
    spAdaptiveCorner: (tile: number[]) => ({ place: tile, weight: [0, 0], found: false }),
    // The weights are given: the image's normal they read their probes behind the surface by is the face's (`screenProbeBehind.test.ts`).
    spEyeNormal: () => [0, 0, 1],
    spReadProbe: () => ({ P: probe, depth: 10, N: [0, 0, 1], speed: 0, foliage: false }),
    probePixels: pixels,
    hizOpaqueDepth: (texel: number[]) => z(texel[0]!),
    worldAt: pointAt,
  })
  const s = {
    lit: true,
    P: pointAt([PIXEL_AT[0]! + 0.5, PIXEL_AT[1]! + 0.5], z(PIXEL_AT[0]!)),
    N: [0, 0, 1],
    z: z(PIXEL_AT[0]!),
    hair: false,
    foliage,
    backface: false,
  }
  return run.spPickProbes(PIXEL_AT, [0, 0], s, depthAt(PIXEL_AT[0]!))
}

const close = (a: readonly number[], b: readonly number[]) =>
  a.every((x, i) => Math.abs(x - b[i]!) < 1e-9)

/** The face at 10 m to pixel 19, the wheel 0.5 m behind it from pixel 20 on: a step. */
const step = (x: number) => (x < 20 ? 10 : 10.5)
/** The face alone: the probe on it. */
const flat = () => 10
/** A face that turns away to the same 0.5 m behind at the probe: 3.3 cm a pixel from pixel 10 to it. */
const ramp = (x: number) => 10 + Math.max(0, Math.min(x, 25) - 10) / 30
/** The road's probes at the three other corners weigh nothing by the plane, the wheel's half; by the gentler plane the far road's
 *  next to nothing, the wheel's most; by their place, each on a lit surface. */
const WHEEL: Weights = {
  w: [0, 0.18, 0, 0],
  fallback: [1e-8, 0.33, 0, 0],
  near: [0.25, 0.36, 0.2, 0.19],
}

test('the one probe a face pixel rests on, behind a step, is no reading of it: an estimate', () => {
  const picked = pick(step, WHEEL)
  assert.deepEqual([picked.valid, picked.estimated], [true, true], 'an estimate')
  // The road's nearest plane by the gentler test, the wheel left out.
  assert.ok(close(picked.weights, [1, 0, 0, 0]), `${picked.weights}`)
  // The gentler plane holding the wheel alone: the others by their place, the wheel left out.
  const placed = pick(step, { ...WHEEL, fallback: [0, 0.33, 0, 0] })
  const byPlace = [0.25 / 0.64, 0, 0.2 / 0.64, 0.19 / 0.64]
  assert.ok(close(placed.weights, byPlace) && placed.estimated, `${placed.weights}`)
  // A way across the sky: no surface of the pixel's.
  const hole = pick((x) => (x >= 15 && x < 17 ? 0 : 10), WHEEL)
  assert.ok(hole.estimated, 'the sky between them')
})

test('a probe on the pixel’s surface, flat or turning, stays its whole light, as before', () => {
  for (const [name, screen] of [
    ['flat', flat],
    ['turning', ramp],
  ] as const) {
    const picked = pick(screen, WHEEL)
    assert.deepEqual([picked.valid, picked.estimated], [true, false], name)
    assert.ok(close(picked.weights, [0, 1, 0, 0]), `${name}: ${picked.weights}`)
  }
})

test('any other pixel reads its probes as before: several weigh, a sheet, no other lit', () => {
  // Two corners hold the weights: normalised as before, the step aside.
  const two = pick(step, { ...WHEEL, w: [0.1, 0.18, 0, 0] })
  assert.ok(close(two.weights, [0.1 / 0.28, 0.18 / 0.28, 0, 0]) && !two.estimated, `${two.weights}`)
  // The pixel of a sheet lit from its back weighs its probes by its own scale: untouched.
  const sheet = pick(step, WHEEL, true)
  assert.ok(close(sheet.weights, [0, 1, 0, 0]) && !sheet.estimated, `${sheet.weights}`)
  // No other probe round it on a lit surface: the one it rests on, as before.
  const alone = pick(step, { ...WHEEL, near: [0, 0.36, 0, 0] })
  assert.ok(close(alone.weights, [0, 1, 0, 0]) && !alone.estimated, `${alone.weights}`)
  // A corner under a 256th of the sum beside it: still one probe the weights rest on.
  const trace = pick(step, { ...WHEEL, w: [0.0006, 0.18, 0, 0] })
  assert.ok(trace.estimated, `${trace.weights}`)
  const share = pick(step, { ...WHEEL, w: [0.0008, 0.18, 0, 0] })
  assert.ok(!share.estimated, `over a 256th: ${share.weights}`)
})
