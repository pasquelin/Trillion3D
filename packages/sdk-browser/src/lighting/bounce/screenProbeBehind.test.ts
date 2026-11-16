// The probe behind the pixel's surface weighs less (`probesWgsl.ts`, `spBehind`, `spEyeNormal`; `integrateWgsl.ts`, `spPickProbes`; #1598):
// a van's rear face at 47 m read the probe of its wheel, 47 cm behind it under the bumper, at half the weight of its own — a hundredth of
// the depth off its plane —, and the face went dark by its share. Its plane weight now takes a term more for a probe on the far side of the
// image's own plane by more than half a hundredth of the depth: the wheel's falls to 2^-9. In front of the plane (a wall over the floor,
// the face's probe for a pixel of the wheel), on it (a relief-mapped face's own probes: the image's plane, not the shading normal's), or
// behind it within the tolerance (a gently rounded body), a probe weighs as before, bit for bit; behind a convex edge, past it, as the
// wheel's. Without the image's normal (the placement, a sheet's pixel) every weight is the old one, bit for bit. No way is walked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from '../../modules/bounce/screen/integratePassWgsl.ts'

/** The weights before the term, as they were written (`spInterpolation`, `spAdaptiveWeight`). */
const OLD = `fn spInterpolationOld(pixel:vec2u,noise:vec2f,P:vec3f,N:vec3f,depth:f32,foliage:bool)->SpWeights{
 let size=vec2f(sp.size.xy);
 let full=floor(clamp(vec2f(pixel)-vec2f(spTileJitter(sp.mode.x))+noise,vec2f(0.0),size-vec2f(1.0)));
 let last=max(sp.grid.xy,vec2u(2u))-vec2u(2u);
 let tile=min(vec2u(full/f32(sp.size.z)),last);
 let bilinear=(full-vec2f(tile*sp.size.z)+vec2f(1.0))/f32(sp.size.z+2u);
 let edge=sp.grid.xy-vec2u(1u);
 let a=spCornerProbe(tile);
 let b=spCornerProbe(min(tile+vec2u(1u,0u),edge));
 let c=spCornerProbe(min(tile+vec2u(0u,1u),edge));
 let e=spCornerProbe(min(tile+vec2u(1u,1u),edge));
 let plane=dot(P,N);
 let away=vec4f(abs(dot(a.P,N)-plane),abs(dot(b.P,N)-plane),abs(dot(c.P,N)-plane),abs(dot(e.P,N)-plane))/depth;
 let relative=away*away;
 let valid=vec4<bool>(a.depth>0.0,b.depth>0.0,c.depth>0.0,e.depth>0.0);
 let blend=vec4f(
  (1.0-bilinear.y)*(1.0-bilinear.x),(1.0-bilinear.y)*bilinear.x,
  bilinear.y*(1.0-bilinear.x),bilinear.y*bilinear.x);
 let depthWeights=select(vec4f(0.0),exp2(spDepthWeight(foliage)*relative),valid);
 let fallbackWeights=select(vec4f(0.0),exp2(sp.weights.y*relative),valid);
 return SpWeights(blend*depthWeights,blend*fallbackWeights,select(vec4f(0.0),blend,valid),tile);
}
fn spAdaptiveWeightOld(pixel:vec2u,P:vec3f,N:vec3f,depth:f32,foliage:bool,probePixel:vec2u,probe:vec3f)->vec2f{
 let away=abs(dot(probe,N)-dot(P,N))/depth;
 let relative=away*away;
 let across=abs(vec2f(probePixel)-vec2f(pixel));
 let corner=1.0-saturate(min(across.x,across.y)/f32(sp.size.z));
 return vec2f(exp2(spDepthWeight(foliage)*relative),exp2(sp.weights.y*relative))*corner;
}`

type Weights = { w: number[]; fallback: number[]; near: number[]; tile: number[] }
type Weigh = (...args: unknown[]) => Weights
type WeighOne = (...args: unknown[]) => number[]

const SP = {
  size: [64, 64, 16, 0],
  grid: [4, 4, 4, 0],
  mode: [0, 0, 0, 0],
  weights: [-10000, -1000, 0, 0],
  foliage: [0, 0, -2500, 0],
}

/** The weight functions over the four probes `probes` of the tile (0, 0)'s corners, the old ones beside them. */
function weighing(probes: number[][]) {
  const corner = (tile: number[]) => ({
    P: probes[(tile[0]! + 2 * tile[1]!) % 4],
    depth: 10,
    N: [0, 0, 1],
    speed: 0,
  })
  return shaderRun<{
    spInterpolation: Weigh
    spInterpolationOld: Weigh
    spAdaptiveWeight: WeighOne
    spAdaptiveWeightOld: WeighOne
  }>(
    `${integrateShader(1, 1, 0, [4, 2], false, false, 1, true)}\n${OLD}`,
    ['spInterpolation', 'spInterpolationOld', 'spAdaptiveWeight', 'spAdaptiveWeightOld'],
    { sp: SP, spTileJitter: () => [0, 0], spCornerProbe: corner },
  )
}

/** The weights of the pixel at `P` (shading normal `N`, view depth `depth`) for the probes `probes`, with the image's normal `seen` and without. */
function weightsOf(P: number[], N: number[], depth: number, seen: number[], probes: number[][]) {
  const run = weighing(probes)
  return {
    seen: run.spInterpolation([10, 8], [0, 0], P, N, depth, false, seen),
    none: run.spInterpolation([10, 8], [0, 0], P, N, depth, false, [0, 0, 0]),
  }
}

const FACING = [0, 0, 1]
const UP = [0, 1, 0]
const unit = (v: number[]) => v.map((c) => c / Math.hypot(...v))
/** A relief map's normal: 25° off the face's. */
const RELIEF = unit([Math.sin(0.44), 0, Math.cos(0.44)])
/** The term's own factor for a probe a hundredth of the depth behind: 2^-(10000 × 32 × (0.01 - 0.005)²). */
const PAST_A_HUNDREDTH = 2 ** -8
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(Math.abs(a), Math.abs(b))

/** The van's rear face at 47 m facing the eye; three probes on it, the wheel's 47 cm behind it at corner 1. */
const FACE = [0.5, 0.4, -47]
const WHEEL = [1.2, 0.4, -47.47]
const ON_FACE = [[0, 0.4, -47], WHEEL, [0.5, 0, -47], [1.2, 0, -47]]

test('the wheel’s probe behind the face weighs 2^-9 where it weighed half: the face reads its own', () => {
  const { seen, none } = weightsOf(FACE, FACING, 47, FACING, ON_FACE)
  assert.ok(near(seen.w[1]! / none.w[1]!, PAST_A_HUNDREDTH), `${seen.w[1]! / none.w[1]!}`)
  for (const k of [0, 2, 3]) assert.equal(seen.w[k], none.w[k], 'the face’s own: as before')
  const share = seen.w[1]! / seen.w.reduce((a, b) => a + b, 0)
  assert.ok(
    share < 1 / 256,
    `the wheel's share ${share}: no light of it, nor a test of the lone probe`,
  )
  // The gentler plane's weights, which a pixel falls back to where the first leave none, and the place's: as before.
  assert.deepEqual(seen.fallback, none.fallback)
  assert.deepEqual(seen.near, none.near)
  // Under a relief map's normal the term is the same: it reads the image's plane.
  const relief = weightsOf(FACE, RELIEF, 47, FACING, ON_FACE)
  assert.ok(near(relief.seen.w[1]! / relief.none.w[1]!, PAST_A_HUNDREDTH))
})

test('a probe in front of the pixel’s surface, on it or behind it within the tolerance weighs as before, bit for bit', () => {
  // A pixel of the wheel reads the face's probe in front of it: as before.
  const wheel = weightsOf(WHEEL, FACING, 47.47, FACING, [
    [0.9, 0.4, -47.47],
    FACE,
    [0.5, 0, -47.47],
    [1.2, 0, -47.47],
  ])
  assert.deepEqual(wheel.seen, wheel.none, 'the face’s probe for a pixel of the wheel')
  // A floor's pixel, the eye above it, and a wall standing on the floor 40 cm over it: a concave edge.
  const floor = [0, -5, -47]
  const wall = weightsOf(floor, UP, 47, UP, [
    [0.3, -5, -47.5],
    [0.2, -4.6, -47.6],
    [0.5, -5, -47.3],
    [0.8, -5, -46.8],
  ])
  assert.deepEqual(wall.seen, wall.none, 'the wall over the floor')
  // A body rounded away 19 cm at 47 m, four tenths of a hundredth of the depth: within the tolerance.
  const rounded = weightsOf(floor, UP, 47, UP, [
    [0.3, -5, -47.5],
    [0.5, -5.19, -47.2],
    [0.5, -5, -47.3],
    [0.8, -5, -46.8],
  ])
  assert.deepEqual(rounded.seen, rounded.none, 'gently rounded')
  // A relief-mapped face: its own probes off the shading plane, on the image's — the first 2 m aside, 1.8 hundredths of the depth behind the
  // shading plane, the second 2 m the other way, in front of it.
  const relief = weightsOf(FACE, RELIEF, 47, FACING, [
    [-1.5, 0.4, -47],
    [2.5, 0.4, -47],
    [0.5, 0, -47],
    [2.5, 0, -47],
  ])
  assert.deepEqual(relief.seen, relief.none, 'the relief map’s own probes')
  assert.ok(relief.none.w[0]! < relief.none.w[2]!, 'which the shading plane weighs less, as before')
})

test('a probe behind a convex edge, past the tolerance, weighs less as the wheel’s: the top of a box, its front face 47 cm down', () => {
  const top = [0, -5, -47]
  const { seen, none } = weightsOf(top, UP, 47, UP, [
    [0.3, -5, -47.5],
    [0, -5.47, -46.9],
    [0.5, -5, -47.3],
    [0.8, -5, -46.8],
  ])
  assert.ok(near(seen.w[1]! / none.w[1]!, PAST_A_HUNDREDTH))
})

test('without the image’s normal every weight is the old one, bit for bit: the placement’s samples, a sheet’s pixels', () => {
  let seed = 3
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const point = () => [random() * 4 - 2, random() * 4 - 2, -5 - random() * 90]
  for (let k = 0; k < 200; k++) {
    const probes = [point(), point(), point(), point()]
    const run = weighing(probes)
    const P = point()
    const N = unit([random() - 0.5, random() - 0.5, random()])
    const depth = -P[2]!
    const foliage = random() < 0.3
    const pixel = [Math.floor(random() * 60), Math.floor(random() * 60)]
    assert.deepEqual(
      run.spInterpolation(pixel, [0, 0], P, N, depth, foliage, [0, 0, 0]),
      run.spInterpolationOld(pixel, [0, 0], P, N, depth, foliage),
      `case ${k}`,
    )
    const at = [Math.floor(random() * 60), Math.floor(random() * 60)]
    assert.deepEqual(
      run.spAdaptiveWeight(pixel, P, N, depth, foliage, at, probes[0], [0, 0, 0]),
      run.spAdaptiveWeightOld(pixel, P, N, depth, foliage, at, probes[0]),
      `case ${k}`,
    )
  }
})

test('an adaptive probe behind the face weighs less as a uniform one, its fallback as before', () => {
  const run = weighing(ON_FACE)
  const seen = run.spAdaptiveWeight([10, 8], FACE, FACING, 47, false, [14, 8], WHEEL, FACING)
  const none = run.spAdaptiveWeight([10, 8], FACE, FACING, 47, false, [14, 8], WHEEL, [0, 0, 0])
  assert.ok(near(seen[0]! / none[0]!, PAST_A_HUNDREDTH))
  assert.equal(seen[1], none[1])
})

test('the pick reads the image’s normal turned to the eye for every probe it weighs, none for a sheet’s pixel', () => {
  const asked: unknown[] = []
  const looked = { count: 0 }
  const run = shaderRun<{ spPickProbes: (...args: unknown[]) => { weights: number[] } }>(
    integrateShader(1, 1, 0, [4, 2], false, false, 1, true),
    ['spPickProbes'],
    {
      sp: SP,
      spInterpolation: (...args: unknown[]) => {
        asked.push(args[6])
        return {
          w: [0.004, 0.5, 0.5, 0.5],
          fallback: [1, 1, 1, 1],
          near: [1, 1, 1, 1],
          tile: [0, 0],
        }
      },
      spAdaptiveCorner: (...args: unknown[]) => {
        asked.push(args[5])
        return { place: args[0], weight: [0, 0], found: false }
      },
      spEyeNormal: () => {
        looked.count++
        return [0, 0, 1]
      },
    },
  )
  const s = {
    lit: true,
    P: FACE,
    N: RELIEF,
    z: 1 / 47,
    hair: false,
    foliage: false,
    backface: false,
  }
  run.spPickProbes([10, 8], [0, 0], s, 47)
  // The uniform corners' weights and the corner under the minimum's adaptive search, both by the image's normal.
  assert.deepEqual(asked, [
    [0, 0, 1],
    [0, 0, 1],
  ])
  assert.equal(looked.count, 1, 'made once for the pixel')
  asked.length = 0
  run.spPickProbes([10, 8], [0, 0], { ...s, foliage: true }, 47)
  assert.deepEqual(
    asked,
    [
      [0, 0, 0],
      [0, 0, 0],
    ],
    'a sheet’s: none',
  )
  assert.equal(looked.count, 1, 'not looked for')
})

test('the image’s normal is turned to the eye: a shading normal facing away gives the side the image shows', () => {
  const pointAt = (at: number[], z: number) => [(at[0]! * 0.005) / z, (at[1]! * 0.005) / z, -1 / z]
  const { spEyeNormal } = shaderRun<{ spEyeNormal: (...args: unknown[]) => number[] }>(
    integrateShader(1, 1, 0, [4, 2], false, false, 1, true),
    ['spEyeNormal'],
    {
      hizOpaqueDepth: () => 0.1,
      worldAt: pointAt,
      viewToEye: (P: number[]) => unit(P.map((c) => -c)),
    },
  )
  const P = pointAt([10.5, 8.5], 0.1)
  for (const N of [FACING, [0, 0, -1]]) {
    const n = spEyeNormal([10, 8], P, 0.1, N)
    assert.ok(Math.abs(n[2]! - 1) < 1e-9 && Math.abs(n[0]!) < 1e-9, `${N}: ${n}`)
  }
})
