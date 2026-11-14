// The way test walked only for a probe off the image's own plane (`probesWgsl.ts`, `spDepthNormal`, `spWayCanFailSeen`; the integration's
// gates `spBehindCorners`, the walk's pass's `spLeaveBehind`; #1598): the
// walk from a pixel to a probe reads fifteen depths, and it ran for every probe off the pixel's shading plane — at every disagreeing
// pixel of a surface with a relief map, of one seen at a slant, the probes of the very surface the pixel stands on: near all the
// integration's cost of the test, and on a road seen far off a walk the shading normal's slant failed, its probes taken for ones behind a
// step. A probe within a step's most of the plane the depth shows is on it: not walked, kept. Where the shading normal is the image's,
// the answer is the walk's as before; it differs only where the walk along a slanted shading normal failed on that very plane.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from './screen/integratePassWgsl.ts'
import { placeShader } from './screen/placeWgsl.ts'

const program = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)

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

/** The spread of probes that disagree (`spDisagree`): the gates are read. */
const DISAGREE = [0.2, 0.01]

/** The pixel (10, 8) on the screen `screen`, its shading normal `N`, reading the probe of its own surface at pixel (12, 8) at 0.6 and the
 *  probe at pixel (25, 8) at 0.4, which disagree: what the integration's gates (`spBehindCorners`) and the walk's pass (`spLeaveBehind`) keep
 *  of them, the depths both read, and the image's own normal at the pixel `x` of row 8 (`spDepthNormal`, its reads not counted). */
function leave(screen: Screen, N: number[], x = 10) {
  const reads: number[][] = []
  const z = (x: number) => (screen(x) > 0 ? 1 / screen(x) : 0)
  const at = [[12, 8], [25, 8]]
  const point = (pixel: number[]) => pointAt([pixel[0]! + 0.5, pixel[1]! + 0.5], z(pixel[0]!))
  const pixels = new Array(16).fill(0)
  pixels[0] = at[0]![0]! | (at[0]![1]! << 16)
  pixels[1] = at[1]![0]! | (at[1]![1]! << 16)
  const run = shaderRun<{
    spBehindCorners: (...args: unknown[]) => number
    spLeaveBehind: (...args: unknown[]) => { weights: number[] }
    spDepthNormal: (...args: unknown[]) => number[]
  }>(program, ['spBehindCorners', 'spLeaveBehind', 'spDepthNormal'], {
    sp: { grid: [4, 4, 4, 0] },
    probePixels: pixels,
    spReadProbe: (place: number[]) => ({ P: point(at[place[0]!]!), depth: 10, N, speed: 0, foliage: false, hair: false }),
    hizOpaqueDepth: (texel: number[]) => {
      reads.push([...texel])
      return z(texel[0]!)
    },
    worldAt: pointAt,
  })
  const s = { lit: true, P: point([10, 8]), N, z: z(10), hair: false, foliage: false, backface: false }
  const picked = { atlas: [[0, 0], [1, 0], [0, 1], [1, 1]], weights: [0.6, 0.4, 0, 0], valid: true, estimated: false }
  const corners = run.spBehindCorners({ picked, spread: DISAGREE }, [10, 8], s)
  const kept = corners ? run.spLeaveBehind(picked, [10, 8], s, corners).weights : picked.weights
  const walked = reads.length
  return { kept, reads: reads.slice(0, walked), normal: run.spDepthNormal([x, 8], point([x, 8]), z(x), N) }
}

const close = (a: number[], b: number[]) => a.every((x, i) => Math.abs(x - b[i]!) < 1e-6)
const FACING = [0, 0, 1]
/** A relief map's normal: 25° off the face's. */
const RELIEF = unit([Math.sin(0.44), 0, Math.cos(0.44)])

test('the image’s own normal: the depth’s tangents, each toward the neighbour on the pixel’s surface', () => {
  assert.ok(close(leave(flat, RELIEF).normal, FACING), 'the face’s, whatever the relief')
  // Beside the step, on either side of it, the pixel's own side is taken: the face's, the wheel's, never the step's slope.
  assert.ok(close(leave(step, FACING, 19).normal, FACING), `${leave(step, FACING, 19).normal}`)
  assert.ok(close(leave(step, FACING, 20).normal, FACING), `${leave(step, FACING, 20).normal}`)
  const tilted = leave(slant, FACING).normal
  assert.ok(tilted[0]! > 0.9 && tilted[2]! > 0, `${tilted}`)
  // Turned to the shading normal's side.
  assert.ok(close(leave(flat, [0, 0, -1]).normal, [0, 0, -1]))
  // A pixel with the sky on every side gives no plane: the shading normal stands for it.
  const alone: Screen = (x) => (x === 10 ? 10 : 0)
  assert.deepEqual(leave(alone, RELIEF).normal, RELIEF)
})

test('a probe on the surface the depth shows is not walked, whatever the shading normal: the same probes kept', () => {
  const { kept, reads } = leave(flat, RELIEF)
  assert.deepEqual(kept, [0.6, 0.4, 0, 0])
  // The four depths of the image's normal, and no walk.
  assert.equal(reads.length, 4)
})

test('a probe behind a step is walked and left out, as before, under a relief map’s normal too', () => {
  for (const N of [FACING, RELIEF]) {
    const { kept, reads } = leave(step, N)
    assert.deepEqual(kept, [1, 0, 0, 0], `${N}`)
    assert.ok(reads.length > 4, 'walked')
  }
})

test('a surface seen at a slant keeps its own probe, which a walk along the facing normal failed', () => {
  // The shading normal facing the eye on a plane 15 cm deeper a pixel: each step of the walk along it moves past the most it allows.
  const { kept } = leave(slant, FACING)
  assert.deepEqual(kept, [0.6, 0.4, 0, 0], 'on the slant: kept')
  const { spWayTo, spWayCanFail, spOnSurfaceOnScreen } = shaderRun<{
    spWayTo: (...args: unknown[]) => { pixels: number; most: number }
    spWayCanFail: (...args: unknown[]) => boolean
    spOnSurfaceOnScreen: (...args: unknown[]) => boolean
  }>(program, ['spWayTo', 'spWayCanFail', 'spOnSurfaceOnScreen'], {
    hizOpaqueDepth: (texel: number[]) => 1 / slant(texel[0]!),
    worldAt: pointAt,
  })
  const P = pointAt([10.5, 8.5], 1 / slant(10))
  const Q = pointAt([25.5, 8.5], 1 / slant(25))
  const way = spWayTo([10, 8], P, 1 / slant(10), [25, 8])
  // The walk along the facing normal alone, as it was: walked, failed.
  assert.equal(spWayCanFail(way, P, FACING, Q), true)
  assert.equal(spOnSurfaceOnScreen([10, 8], P, FACING, 1 / slant(10), [25, 8], Q), false)
})

test('where the shading normal is the image’s own, the first test alone answers, as before: no depth read for its normal', () => {
  const own = leave(slant, FACING).normal
  const { kept, reads } = leave(slant, own)
  assert.deepEqual(kept, [0.6, 0.4, 0, 0])
  assert.equal(reads.length, 0)
})

test('the placement: a sample on a plane seen at a slant is covered by the probe of that plane, which the walk along the facing normal refused', () => {
  const z = (x: number) => 1 / slant(x)
  const point = (at: number[]) => pointAt([at[0]! + 0.5, at[1]! + 0.5], z(at[0]!))
  const { spSampleSees } = shaderRun<{ spSampleSees: (...args: unknown[]) => boolean }>(
    placeShader([4, 2]),
    ['spSampleSees'],
    { hizOpaqueDepth: (texel: number[]) => z(texel[0]!), worldAt: pointAt },
  )
  const sample = { lit: true, P: point([10, 8]), N: FACING, z: z(10), hair: false, foliage: false, backface: false }
  assert.equal(spSampleSees([10, 8], sample, [25, 8], point([25, 8])), true, 'on the plane: it covers the sample')
  // Behind a step, as before: refused.
  const stepped = (x: number) => 1 / step(x)
  const { spSampleSees: onStep } = shaderRun<{ spSampleSees: (...args: unknown[]) => boolean }>(
    placeShader([4, 2]),
    ['spSampleSees'],
    { hizOpaqueDepth: (texel: number[]) => stepped(texel[0]!), worldAt: pointAt },
  )
  const face = { ...sample, P: pointAt([10.5, 8.5], stepped(10)), z: stepped(10) }
  assert.equal(onStep([10, 8], face, [25, 8], pointAt([25.5, 8.5], stepped(25))), false)
  // A probe on the shading plane: the first test alone answers, no depth read for the image's normal.
  let reads = 0
  const { spSampleSees: onFlat } = shaderRun<{ spSampleSees: (...args: unknown[]) => boolean }>(
    placeShader([4, 2]),
    ['spSampleSees'],
    {
      hizOpaqueDepth: () => {
        reads++
        return 0.1
      },
      worldAt: pointAt,
    },
  )
  const level = { ...sample, P: pointAt([10.5, 8.5], 0.1), z: 0.1 }
  assert.equal(onFlat([10, 8], level, [25, 8], pointAt([25.5, 8.5], 0.1)), true)
  assert.equal(reads, 0)
})
