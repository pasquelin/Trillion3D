// Probes behind a step of a pixel's surface beside others, and in the placement (`spWay` in `probesWgsl.ts`; `spBehindCorners` and
// `spLeaveBehind` in `integrateWgsl.ts`, the integration's gates and the walk's pass, `integratedImage`; `spCoversSample`, `spCovered` in
// `placeWgsl.ts`; #1598): a van's rear face read the probe of its wheel, 47 cm
// behind it under the bumper, which the plane test weighs half. Beside a probe of the face it darkened the face by its share and
// speckled it where one probe is drawn; alone, it covered the face's samples, which took no adaptive probe of their own. A probe the way
// to which on screen steps off the pixel's surface is left out of what disagreeing probes give a pixel, and covers no sample; every
// other pixel and sample reads as before, bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from './screen/integratePassWgsl.ts'
import { INTEGRATE_TILE_MODE } from './screen/screenProbeLayout.ts'
import { placeShader } from './screen/placeWgsl.ts'
import { integratedImage, WALK_FUNCTIONS, type WalkRun } from './screenProbeWalk.fixture.ts'

/** The point of the screen at pixel `at` and device depth `z` (the inverse of the depth, metres): its pixel times a 200th of the
 *  depth, at minus the depth — a pixel's footprint 5 cm at 10 m. */
const PIXEL = 0.005
const pointAt = (at: number[], z: number) => [at[0]! * PIXEL / z, at[1]! * PIXEL / z, -1 / z]

type Screen = (x: number) => number
/** The face at 10 m to pixel 19, the wheel 0.5 m behind it from pixel 20 on: a step. */
const step: Screen = (x) => (x < 20 ? 10 : 10.5)
/** The face alone. */
const flat: Screen = () => 10
/** A face that turns away to the same 0.5 m behind at pixel 25: 3.3 cm a pixel from pixel 10 on. */
const ramp: Screen = (x) => 10 + Math.max(0, Math.min(x, 25) - 10) / 30
/** The sky at pixels 15 and 16 of a screen. */
const holed = (screen: Screen): Screen => (x) => (x >= 15 && x < 17 ? 0 : screen(x))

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
  return { point, surface, scope: { hizOpaqueDepth: (texel: number[]) => z(texel[0]!), worldAt: pointAt } }
}

const SP = { size: [64, 64, 16, 0], grid: [4, 4, 4, 0], mode: [0, 0, 0, 0], motion: [0.005, 10, 0.9, 0], frames: [0, 0, 0, 0] }

// ---- The placement ----

const place = placeShader([4, 2])

/** The pixels of the uniform probes of tiles (0, 0), (1, 0), (0, 1), (1, 1): the wheel's at corner 1, the face's elsewhere. */
const UNIFORM = [FACE, WHEEL, [4, 2], [6, 2]]

/** Whether the uniform probes round the face's sample (10, 8) on the screen `screen`, weighing `w`, cover it (`spCoversSample`). */
function covers(screen: Screen, w: number[], foliage = false) {
  const { point, surface, scope } = shown(screen)
  const run = shaderRun<{ spCoversSample: (pix: number[], s: object, covered: object) => boolean }>(place, ['spCoversSample'], {
    sp: SP,
    spUniformPixel: (tile: number[]) => UNIFORM[tile[0]! + 2 * tile[1]!],
    spCornerProbe: (tile: number[]) => ({ P: point(UNIFORM[tile[0]! + 2 * tile[1]!]!) }),
    ...scope,
  })
  return run.spCoversSample(PIXEL_AT, surface(PIXEL_AT, foliage), { w, fallback: w, near: w, tile: [0, 0] })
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
  const run = shaderRun<{ spCovered: (pix: number[], rank: number, s: object, depth: number) => boolean }>(place, ['spCovered'], {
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

// ---- The integration ----

const integrate = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

type Picked = { atlas: number[][]; weights: number[]; valid: boolean; estimated: boolean }

/** The probes at the atlas places of the four corners (tiles (0, 0) … (1, 1)): their pixels, and their luminance along the normal. */
type Corner = { at: number[]; y: number }

/** What the integration and the walk's pass give the face pixel on the screen `screen` whose pick holds the corners `corners` weighing
 *  `weights` (`estimated`: an estimate; `foliage`: a sheet's pixel; `integratedImage`): the probes it reads, its noise, and whether the
 *  integration listed it for the walk's pass. */
function read(screen: Screen, corners: Corner[], weights: number[], { estimated = false, foliage = false } = {}) {
  const { point, surface, scope } = shown(screen)
  const atlas = [[0, 0], [1, 0], [0, 1], [1, 1]]
  const probe = (place: number[]) => corners[place[0]! + 2 * place[1]!]!
  const pixels = new Array(16).fill(0)
  for (const place of atlas) pixels[place[0]! + 4 * place[1]!] = probe(place).at[0]! | (probe(place).at[1]! << 16)
  let seen: Picked | undefined
  const run = shaderRun<WalkRun>(integrate, [...WALK_FUNCTIONS], {
    sp: SP,
    spPickProbes: (): Picked => ({ atlas, weights: [...weights], valid: true, estimated }),
    spJitterOffset: () => [0, 0],
    spDepthOf: () => 10,
    spProbeLuminance: (place: number[]) => probe(place).y,
    spReadProbe: (place: number[]) => ({ P: point(probe(place).at) }),
    probePixels: pixels,
    probeMoving: new Array(16).fill(0.01),
    spDiffuse: (picked: Picked) => {
      seen = picked
      return [0.4, 0.4, 0.4]
    },
    spRoughSpecular: () => [0, 0, 0],
    spPickedIrradiance: () => [0, 0, 0],
    blueNoiseScalar: () => 0.5,
    ...scope,
  })
  const s = surface(PIXEL_AT, foliage)
  const out = integratedImage(run, PIXEL_AT, PIXEL_AT, s, INTEGRATE_TILE_MODE.simple, false, [0, 0, 1, 1])
  return { weights: seen!.weights, noise: out.integrated.noise, listed: out.listed }
}

const close = (a: readonly number[], b: readonly number[]) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-9)

/** The face's probe grey, the wheel's dark nook, a second face probe, the face's again at the last corner. */
const face = (y = 0.2): Corner => ({ at: FACE, y })
const wheel = (y = 0.01): Corner => ({ at: WHEEL, y })
const FOUR = [face(), wheel(), { at: [4, 2], y: 0.2 }, face()]

test('the probe behind a step among probes that disagree is left out: the face reads its own', () => {
  const left = read(step, FOUR, [0.6, 0.4, 0, 0])
  assert.ok(close(left.weights, [1, 0, 0, 0]), `${left.weights}`)
  assert.equal(left.noise, 0, 'their spread measured again: the face alone')
  // The wheel holding the most: left out all the same.
  assert.ok(close(read(step, FOUR, [0.3, 0.7, 0, 0]).weights, [1, 0, 0, 0]))
  // Two behind it: both left out.
  const two = read(step, [face(), wheel(), face(), wheel()], [0.4, 0.3, 0, 0.3])
  assert.ok(close(two.weights, [1, 0, 0, 0]), `${two.weights}`)
  // A probe holding a 200th of the weights beside the wheel: the face reads it alone.
  const trace = read(step, [face(1), wheel(0), face(), face()], [0.005, 0.995, 0, 0])
  assert.ok(close(trace.weights, [1, 0, 0, 0]), `${trace.weights}`)
})

test('any other pixel reads its probes as before, bit for bit', () => {
  const weights = [0.7, 0.2, 0.1, 0]
  for (const [name, screen, corners] of [
    ['flat', flat, FOUR],
    ['turning', ramp, FOUR],
    ['agreeing', step, [face(), wheel(0.19), face(), face()]],
  ] as const) {
    assert.deepEqual(read(screen, [...corners], weights).weights, weights, name)
  }
  // The integration lists for the walk's pass only a pixel a probe of which may lie behind a step: none on the flat face, nor where they agree.
  assert.equal(read(flat, FOUR, weights).listed, false)
  assert.equal(read(step, [face(), wheel(0.19), face(), face()], weights).listed, false)
  assert.equal(read(ramp, FOUR, weights).listed, true, 'the face turning: walked, kept')
  assert.deepEqual(read(step, FOUR, weights, { foliage: true }).weights, weights, 'a sheet lit from its back')
  assert.deepEqual(read(step, FOUR, weights, { estimated: true }).weights, weights, 'an estimate')
  // The wheel's share under a 256th makes no light: not tested.
  const bright = [face(), wheel(100), face(), face()]
  assert.deepEqual(read(step, bright, [0.997, 0.003, 0, 0]).weights, [0.997, 0.003, 0, 0], 'a trace of the wheel')
  // The others under a 256th of the weights: the pixel rests on the wheel, the lone one's case (`spPickProbes`).
  const rest = [face(1), wheel(0), face(), face()]
  assert.deepEqual(read(step, rest, [0.002, 0.998, 0, 0]).weights, [0.002, 0.998, 0, 0], 'the pixel resting on it')
})
