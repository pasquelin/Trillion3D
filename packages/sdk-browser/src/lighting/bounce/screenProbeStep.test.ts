// Probes behind a step of a pixel's surface in the placement (`spWay` in `probesWgsl.ts`; `spCoversSample`, `spCovered` in
// `placeWgsl.ts`; #1598): a van's rear face read the probe of its wheel, 47 cm behind it under the bumper, which the plane test weighs
// half. Alone, it covered the face's samples, which took no adaptive probe of their own. A probe the way to which on screen steps off
// the sample's surface covers no sample; every other sample is covered as before, bit for bit. In the integration the probe behind the
// pixel's surface weighs less by its plane weight (`screenProbeBehind.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { placeShader } from '../../modules/bounce/screen/placeWgsl.ts'

/** The point of the screen at pixel `at` and device depth `z` (the inverse of the depth, metres): its pixel times a 200th of the
 *  depth, at minus the depth — a pixel's footprint 5 cm at 10 m. */
const PIXEL = 0.005
const pointAt = (at: number[], z: number) => [(at[0]! * PIXEL) / z, (at[1]! * PIXEL) / z, -1 / z]

type Screen = (x: number) => number
/** The face at 10 m to pixel 19, the wheel 0.5 m behind it from pixel 20 on: a step. */
const step: Screen = (x) => (x < 20 ? 10 : 10.5)
/** The face alone. */
const flat: Screen = () => 10
/** A face that turns away to the same 0.5 m behind at pixel 25: 3.3 cm a pixel from pixel 10 on. */
const ramp: Screen = (x) => 10 + Math.max(0, Math.min(x, 25) - 10) / 30
/** The sky at pixels 15 and 16 of a screen. */
const holed =
  (screen: Screen): Screen =>
  (x) =>
    x >= 15 && x < 17 ? 0 : screen(x)

/** The face pixel (10, 8), at 10 m facing the eye along +z; the face's probe at pixel (4, 8), the wheel's at (25, 8). */
const PIXEL_AT = [10, 8]
const FACE = [4, 8]
const WHEEL = [25, 8]

/** The scope that shows the screen `screen`: its depth, its points, and the surface of the pixel at `at` on it. */
function shown(screen: Screen) {
  const z = (x: number) => (screen(x) > 0 ? 1 / screen(x) : 0)
  const point = (at: number[]) => pointAt([at[0]! + 0.5, at[1]! + 0.5], z(at[0]!))
  const surface = (at: number[], foliage = false) => ({
    lit: true,
    P: point(at),
    N: [0, 0, 1],
    z: z(at[0]!),
    hair: false,
    foliage,
    backface: false,
  })
  return {
    point,
    surface,
    scope: { hizOpaqueDepth: (texel: number[]) => z(texel[0]!), worldAt: pointAt },
  }
}

const SP = {
  size: [64, 64, 16, 0],
  grid: [4, 4, 4, 0],
  mode: [0, 0, 0, 0],
  motion: [0.005, 10, 0.9, 0],
  frames: [0, 0, 0, 0],
}

// ---- The placement ----

const place = placeShader([4, 2])

/** The pixels of the uniform probes of tiles (0, 0), (1, 0), (0, 1), (1, 1): the wheel's at corner 1, the face's elsewhere. */
const UNIFORM = [FACE, WHEEL, [4, 2], [6, 2]]

/** Whether the uniform probes round the face's sample (10, 8) on the screen `screen`, weighing `w`, cover it (`spCoversSample`). */
function covers(screen: Screen, w: number[], foliage = false) {
  const { point, surface, scope } = shown(screen)
  const run = shaderRun<{ spCoversSample: (pix: number[], s: object, covered: object) => boolean }>(
    place,
    ['spCoversSample'],
    {
      sp: SP,
      spUniformPixel: (tile: number[]) => UNIFORM[tile[0]! + 2 * tile[1]!],
      spCornerProbe: (tile: number[]) => ({ P: point(UNIFORM[tile[0]! + 2 * tile[1]!]!) }),
      ...scope,
    },
  )
  return run.spCoversSample(PIXEL_AT, surface(PIXEL_AT, foliage), {
    w,
    fallback: w,
    near: w,
    tile: [0, 0],
  })
}

/** The wheel's probe alone weighs, half by its plane: 0.18 of the bilinear's. */
const ALONE = [0, 0.18, 0, 0]

test('a sample its one probe behind a step covered is uncovered: the face takes an adaptive probe of its own', () => {
  assert.equal(covers(step, ALONE), false, 'the wheel covers none of the face')
  assert.equal(covers(holed(ramp), ALONE), false, 'nor a probe off the plane across the sky')
  // A probe of the face beside it holds the minimum: covered, as before.
  assert.equal(covers(step, [0.05, 0.18, 0, 0]), true)
  // Under the minimum once the wheel is left out: uncovered.
  assert.equal(covers(step, [0.005, 0.18, 0, 0]), false)
})

test('a sample its probes stand for is covered as before: flat, turning, on its plane across the sky, a sheet', () => {
  assert.equal(covers(flat, ALONE), true, 'flat')
  assert.equal(covers(ramp, ALONE), true, 'turning')
  // A probe on the plane cannot lie behind a step: its way is not read, the sky between them or not.
  assert.equal(covers(holed(flat), ALONE), true, 'on its plane')
  assert.equal(covers(step, ALONE, true), true, 'a sheet lit from its back')
  assert.equal(covers(flat, [0, 0.005, 0, 0]), false, 'under the minimum, as before')
})

/** Whether a marked sample of rank 0 of tile (0, 0) at pixel `other`, weighing a half, covers the face's sample of rank 1
 *  (`spCovered`). */
function coveredBy(screen: Screen, other: number[]) {
  const { surface, scope } = shown(screen)
  const mask = new Array(16).fill(0)
  mask[0] = 0b1
  const run = shaderRun<{
    spCovered: (pix: number[], rank: number, s: object, depth: number) => boolean
  }>(place, ['spCovered'], {
    sp: SP,
    mask,
    spTileJitter: () => [0, 0],
    spAdaptivePixel: () => other,
    spSurfaceAt: (at: number[]) => surface(at),
    spAdaptiveWeight: () => [0.5, 0.5],
    ...scope,
  })
  return run.spCovered(PIXEL_AT, 1, surface(PIXEL_AT), 10)
}

test('a marked sample behind a step covers no other: the face keeps its own probe', () => {
  assert.equal(coveredBy(step, WHEEL), false, 'the wheel')
  assert.equal(coveredBy(step, [14, 8]), true, 'a sample of the face')
  assert.equal(coveredBy(ramp, WHEEL), true, 'the face turning: as before')
})
