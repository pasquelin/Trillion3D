// The placement's way test walked only for a probe off the image's own plane (`probesWgsl.ts`, `spDepthNormal`, `spWayCanFailSeen`;
// #1598): the walk from a sample to a probe reads fifteen depths, and it ran for every probe off the sample's shading plane — on a
// surface with a relief map, on one seen at a slant, the probes of the very surface the sample stands on — and on a road seen far off a
// walk the shading normal's slant failed, its probes taken for ones behind a step, its samples given adaptive probes up to the atlas's
// room. A probe within a step's most of the plane the depth shows is on it: not walked, it covers. Where the shading normal is the
// image's, the answer is the walk's as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { adaptiveShader } from '../../modules/bounce/kit.fixture.ts'

const program = adaptiveShader([4, 2])

/** The point of the screen at pixel `at` and device depth `z` (the inverse of the depth): a pixel's footprint 5 cm at 10 m. */
const pointAt = (at: number[], z: number) => [(at[0]! * 0.005) / z, (at[1]! * 0.005) / z, -1 / z]
type Screen = (x: number) => number
const flat: Screen = () => 10
/** The face, the wheel 15 cm behind it from pixel 20 on. */
const step: Screen = (x) => (x < 20 ? 10 : 10.15)
/** A plane seen at a slant (its inverse depth falling along x): 15 cm deeper a pixel about the pixel, its normal turned toward +x. */
const slant: Screen = (x) => 1 / (0.1 - 0.0015 * (x - 10))

const unit = (v: number[]) => {
  const length = Math.hypot(...v)
  return v.map((c) => c / length)
}
const close = (a: number[], b: number[]) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-6)
const FACING = [0, 0, 1]
/** A relief map's normal: 25° off the face's. */
const RELIEF = unit([Math.sin(0.44), 0, Math.cos(0.44)])

/** The functions of the placement's program over the screen `screen`, the depths they read counted. */
function runOn(screen: Screen) {
  const z = (x: number) => (screen(x) > 0 ? 1 / screen(x) : 0)
  const point = (at: number[]) => pointAt([at[0]! + 0.5, at[1]! + 0.5], z(at[0]!))
  const reads = { count: 0 }
  const run = shaderRun<{
    spDepthNormal: (...args: unknown[]) => number[]
    spSampleSees: (...args: unknown[]) => boolean
    spWayTo: (...args: unknown[]) => { pixels: number; most: number }
    spWayCanFail: (...args: unknown[]) => boolean
    spOnSurfaceOnScreen: (...args: unknown[]) => boolean
  }>(program, ['spDepthNormal', 'spSampleSees', 'spWayTo', 'spWayCanFail', 'spOnSurfaceOnScreen'], {
    hizOpaqueDepth: (texel: number[]) => {
      reads.count++
      return z(texel[0]!)
    },
    worldAt: pointAt,
  })
  const surface = (x: number, N: number[]) => ({
    lit: true,
    P: point([x, 8]),
    N,
    z: z(x),
    hair: false,
    foliage: false,
    backface: false,
  })
  /** The image's own normal at the pixel `x` of row 8, its shading normal `N`. */
  const normal = (x: number, N: number[]) => run.spDepthNormal([x, 8], point([x, 8]), z(x), N)
  return { run, point, surface, normal, reads }
}

test('the image’s own normal: the depth’s tangents, each toward the neighbour on the pixel’s surface', () => {
  assert.ok(close(runOn(flat).normal(10, RELIEF), FACING), 'the face’s, whatever the relief')
  // Beside the step, on either side of it, the pixel's own side is taken: the face's, the wheel's, never the step's slope.
  assert.ok(close(runOn(step).normal(19, FACING), FACING), `${runOn(step).normal(19, FACING)}`)
  assert.ok(close(runOn(step).normal(20, FACING), FACING), `${runOn(step).normal(20, FACING)}`)
  const tilted = runOn(slant).normal(10, FACING)
  assert.ok(tilted[0]! > 0.9 && tilted[2]! > 0, `${tilted}`)
  // Turned to the shading normal's side.
  assert.ok(close(runOn(flat).normal(10, [0, 0, -1]), [0, 0, -1]))
  // A pixel with the sky on every side gives no plane: the shading normal stands for it.
  assert.deepEqual(runOn((x) => (x === 10 ? 10 : 0)).normal(10, RELIEF), RELIEF)
})

test('the placement: a sample on a plane seen at a slant is covered by the probe of that plane, which the walk along the facing normal refused', () => {
  const { run, point, surface } = runOn(slant)
  assert.equal(
    run.spSampleSees([10, 8], surface(10, FACING), [25, 8], point([25, 8])),
    true,
    'on the plane: it covers the sample',
  )
  // The walk along the facing normal alone, as it was: walked, failed — each step of the plane moves past the most it allows.
  const P = point([10, 8])
  const Q = point([25, 8])
  const way = run.spWayTo([10, 8], P, surface(10, FACING).z, [25, 8])
  assert.equal(run.spWayCanFail(way, P, FACING, Q), true)
  assert.equal(
    run.spOnSurfaceOnScreen([10, 8], P, FACING, surface(10, FACING).z, [25, 8], Q),
    false,
  )
})

test('the placement: a probe behind a step is refused, as before, under a relief map’s normal too', () => {
  const { run, point, surface } = runOn(step)
  for (const N of [FACING, RELIEF])
    assert.equal(run.spSampleSees([10, 8], surface(10, N), [25, 8], point([25, 8])), false, `${N}`)
})

test('the placement: a probe on the shading plane is not walked, the first test alone answering — no depth read for the image’s normal', () => {
  const { run, point, surface, reads } = runOn(flat)
  assert.equal(run.spSampleSees([10, 8], surface(10, FACING), [25, 8], point([25, 8])), true)
  assert.equal(reads.count, 0)
  // Under a relief map's normal the probe of the flat face lies off the shading plane: the image's normal is read, and the probe covers.
  assert.equal(run.spSampleSees([10, 8], surface(10, RELIEF), [25, 8], point([25, 8])), true)
  assert.equal(reads.count, 4, 'the four depths of the image’s normal, no walk')
})
