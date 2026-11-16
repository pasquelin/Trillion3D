// The spatial filter of a probe that moves, on its own surface as the image shows it (`spatialWgsl.ts`, `spSeenOnSurface`; #1598): the
// plane test of its neighbours (`spSameSurface`) weighs a distance over the depth, and the uniform probe on a van's wheel, 47 cm behind
// its rear face at 47 m under the bumper, weighed a fifth of the face's own probes' light at each of the three passes — their light was
// the wheel's nook's by 0.82 a pass, 0.55 after three: the face dark slate where the truth is grey. A neighbour the way to which on the
// screen steps off the probe's surface, or crosses the sky, gives none; every other neighbour weighs as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { spatialFilterShader } from '../../modules/bounce/screen/spatialWgsl.ts'

const program = spatialFilterShader(4, [4, 2])

/** The point of the screen at pixel `at` and device depth `z` (the inverse of the depth, metres): its pixel times a 200th of the
 *  depth, at minus the depth — a pixel's footprint 5 cm at 10 m. */
const PIXEL = 0.005
const pointAt = (at: number[], z: number) => [(at[0]! * PIXEL) / z, (at[1]! * PIXEL) / z, -1 / z]

type Screen = (x: number) => number
/** The face at 10 m to pixel 19, a surface 15 cm behind it from pixel 20 on: a step of 1.5 % of the depth. */
const step: Screen = (x) => (x < 20 ? 10 : 10.15)
const flat: Screen = () => 10
/** The face turning away to the same 15 cm behind at the neighbour: a centimetre a pixel from pixel 10 on. */
const ramp: Screen = (x) => 10 + Math.max(0, Math.min(x, 25) - 10) / 100
/** The sky at pixels 15 and 16. */
const holed =
  (screen: Screen): Screen =>
  (x) =>
    x >= 15 && x < 17 ? 0 : screen(x)

/** The probe at pixel (10, 8) on the face, and its neighbour, the uniform probe of tile (1, 0) at pixel (25, 8), `depth` metres away;
 *  both facing the eye along +z. */
const OWN_AT = [10, 8]
const NEIGHBOUR_AT = [25, 8]
const probeAt = (at: number[], depth: number) => ({
  P: pointAt([at[0]! + 0.5, at[1]! + 0.5], 1 / depth),
  depth,
  N: [0, 0, 1],
  speed: 0.5,
  foliage: false,
  hair: false,
})

/** The weight the neighbour `depth` metres away gives a texel of the probe on the screen `screen`, its hit 100 m away along +z: the
 *  relaxed path of a probe that moves (`surface`), or the angle's (neither relaxed nor on the surface). */
function weight(screen: Screen, depth: number, path: 'surface' | 'angle' = 'surface') {
  const z = (x: number) => (screen(x) > 0 ? 1 / screen(x) : 0)
  const pixels = new Array(16).fill(0)
  pixels[1] = NEIGHBOUR_AT[0]! | (NEIGHBOUR_AT[1]! << 16)
  const run = shaderRun<{
    spPairWeight: (...args: unknown[]) => number
    spGatherNeighbour: (...args: unknown[]) => { light: number[]; ao: number }
  }>(program, ['spPairWeight', 'spGatherNeighbour'], {
    sp: { grid: [4, 4, 4, 0], spatial: [1000, (10 * Math.PI) / 180, 0, 0], size: [64, 64, 16, 0] },
    spReadProbe: () => probeAt(NEIGHBOUR_AT, depth),
    gatherIn: {},
    textureLoad: () => [0.1, 0.1, 0.1, 200],
    spHitFromCode: (code: number) => (code > 0 ? 100 : -1),
    probePixels: pixels,
    hizOpaqueDepth: (texel: number[]) => z(texel[0]!),
    worldAt: pointAt,
  })
  const own = probeAt(OWN_AT, 10)
  const neighbour = probeAt(NEIGHBOUR_AT, depth)
  const surface = path === 'surface'
  // The pair's weight, made once for the two probes (`spPairOf`), then the texel's.
  const pair = [
    ...neighbour.P,
    run.spPairWeight(own, OWN_AT, neighbour, NEIGHBOUR_AT, surface, surface),
  ]
  return run.spGatherNeighbour([1, 0], [0, 0], own, [0, 0, 1], 100, surface, pair).light[3]!
}

/** The weight by the neighbour's depth and its plane (`spFilterPosition`, `spSameSurface`): 15 cm off at 10 m. */
const BY_PLANE = 2 ** (-1000 * 0.015 ** 2) * 2 ** (-5000 * 0.015 ** 2)
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6

test('a neighbour behind a step of a moving probe’s surface, or across the sky, gives none', () => {
  assert.ok(BY_PLANE > 0.39, 'the plane test alone weighs it')
  assert.equal(weight(step, 10.15), 0, 'behind a step')
  assert.equal(weight(holed(ramp), 10.15), 0, 'off the plane across the sky')
})

test('a neighbour on the moving probe’s surface weighs as before: flat, turning, on its plane across the sky', () => {
  assert.ok(near(weight(flat, 10), 1), 'on the face')
  assert.ok(near(weight(ramp, 10.15), BY_PLANE), 'the face turning to it')
  // On the probe's plane it cannot lie behind a step: the way is not read, the sky between them or not.
  assert.ok(near(weight(holed(flat), 10), 1), 'on its plane')
})

test('a probe that does not move weighs its neighbours by the angle to their hits, as before, a step between them or not', () => {
  const stepped = weight(step, 10.15, 'angle')
  assert.ok(stepped > 0.8, `${stepped}`)
  assert.equal(stepped, weight(flat, 10.15, 'angle'))
})

test('the pair of two probes is weighed from their own pixels, and each texel reads its pair', () => {
  assert.match(
    program,
    /spPairWeight\(own,spPixelOf\(atlas\),probe,spPixelOf\(neighbour\),relax,moving&&!own\.foliage\)/,
  )
  assert.match(
    program,
    /spGatherNeighbour\(vec2i\(tile\)\+SP_NEIGHBOUR_OFFSETS\[k\],t,probe,direction,ownHit,relax,spPairs\[row\+k\]\)/,
  )
})
