// Where a screen hit stood in the last image (`reflectionPast`) and whether that image showed it there (`reflectionPastAgrees`), run in
// JavaScript by `shaderRun`: a still surface where the last view-projection puts it, a surface that moves by itself where its vector says it
// stood and at the depth its depth step says, either read at the pixel it was found at whatever the jitter of either image; the depth the last
// image kept against the depth the hit is expected at, within a thickness dithered by the pixel's vote.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { VECTOR_CODEC_WGSL } from '../../post/taa/velocityWgsl.ts'
import { reflectionPastWgsl } from './past.ts'
import { HIZ_FRONT_LAYER } from '../../visibility/hiz/gpu/pyramidTexture.ts'

type Vec2 = [number, number]
type Past = { pixel: Vec2; z: number; valid: boolean }

const SIZE: Vec2 = [64, 32]
const codec = shaderRun<{
  encodeOwnVector: (v: Vec2, own: boolean) => number
  withDepthStep: (word: number, step: number) => number
}>(VECTOR_CODEC_WGSL, ['encodeOwnVector', 'withDepthStep'], {})

/** The textures the last image's depth and this image's level 0 are read from, as the shipped functions name them. */
const history = {},
  level0 = {}

/** A perspective looking down +z from the origin, shifted by the device offset `x, y`: a point's clip `w` is its depth. */
const viewProj = (x = 0, y = 0) => new Mat([1, 0, 0, 0, 0, 1, 0, 0, x, y, 1, 1, 0, 0, 0, 0])

/** The shipped functions over a vector texel `texel` of the pixel the hit lands on, the depth the last image kept `kept`, the jitters
 *  `jitter` (this image's, then the last's, which the last image's view-projection carries) and this image's level 0: its opaque depth
 *  `current` and, where `front` is above zero, the nearest transparent surface's depth folded over it (the front word up,
 *  `hizFoldTransparents`). */
function past(
  texel: number[],
  jitter = [0, 0, 0, 0],
  kept = 0.25,
  current = 0.75,
  tracedKept = 1,
  front = 0,
) {
  const run = shaderRun<{
    reflectionPast: (hit: number[], S: Vec2, z: number) => Past
    reflectionPastTexel: (past: Past) => Vec2
    reflectionPastAgrees: (past: Past, noise: number, thickness: number, slope: Vec2) => boolean
    reflectionKeptDepth: (p: Vec2) => number
  }>(
    wgslModule(reflectionPastWgsl(1)),
    ['reflectionPast', 'reflectionPastTexel', 'reflectionPastAgrees', 'reflectionKeptDepth'],
    {
      reflectionView: {
        radianceViewProj: viewProj(jitter[2], jitter[3]),
        radiance: [SIZE[0], SIZE[1], 0, 1],
        jitter,
        traced: [1, tracedKept, 0, 0],
        // A perspective whose linear depth is the inverse of the device depth.
        slab: [0, 0, 1, 1],
      },
      view: { viewport: [SIZE[0], SIZE[1], 0, 0] },
      temporalVectors: {},
      reflectionDepthHistory: history,
      hizDepth: level0,
      hizPyramid: {},
      hizLevels: { level: [[0, SIZE[0], SIZE[1], 0]], count: [1, front > 0 ? 1 : 0, 0, 0] },
      textureDimensions: () => SIZE,
      textureLoad: (t: object, _at: number[], layer: number) =>
        t === history
          ? [kept, 0, 0, 0]
          : t === level0
            ? [layer === HIZ_FRONT_LAYER ? front : current, 0, 0, 0]
            : texel,
    },
  )
  return {
    reflectionPast: run.reflectionPast,
    reflectionPastTexel: run.reflectionPastTexel,
    reflectionKeptDepth: run.reflectionKeptDepth,
    // The hit's surface level where no slope is said: its depth its own under every texel's centre.
    reflectionPastAgrees: (at: Past, noise: number, thickness: number, slope: Vec2 = [0, 0]) =>
      run.reflectionPastAgrees(at, noise, thickness, slope),
  }
}
const near = (a: readonly number[], b: readonly number[], what: string) =>
  a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 5e-3, `${what}: ${a} against ${b}`))

// A hit at (1, 0.5, 2): the last view-projection puts it at the device position (0.5, 0.25), depth 1.
const hit = [1, 0.5, 2]
const S: Vec2 = [48.2, 11.9]

test('a still surface stood where the last view-projection puts its point, at its clip depth', () => {
  const result = past([0, 0, 0, 0]).reflectionPast(hit, S, 0.4)
  near(result.pixel, [48, 12], 'the pixel of (0.5, 0.25) in 64 × 32')
  near([result.z], [1], 'clip depth')
  assert.equal(result.valid, true)
  // Behind the last camera, a still surface stood nowhere.
  assert.equal(past([0, 0, 0, 0]).reflectionPast([1, 0.5, -2], S, 0.4).valid, false)
})

test('a still hit is read at the pixel it was found at, whatever the jitter of either image', () => {
  // This image drew the hit's point, at (0.5, 0.25) unjittered, at (0.52, 0.24); the last, at (0.53, 0.29).
  const jitter = [0.02, -0.01, 0.03, 0.04]
  const found: Vec2 = [(0.52 * 0.5 + 0.5) * SIZE[0], (0.5 - 0.24 * 0.5) * SIZE[1]]
  const result = past([0, 0, 0, 0], jitter).reflectionPast(hit, found, 0.4)
  near(result.pixel, found, 'the pixel it was found at')
  near([result.z], [1], 'clip depth')
})

test('a surface that moves by itself stood where its vector says, at the depth its step says, whatever the jitter of either image', () => {
  const moving: Vec2 = [0.125, -0.0625]
  const word = codec.encodeOwnVector(moving, true)
  const flags = codec.withDepthStep(0, 0.125)
  const here: Vec2 = [(S[0] / SIZE[0]) * 2 - 1, 1 - (S[1] / SIZE[1]) * 2]
  const expectedPixel = (shift: Vec2): Vec2 => [
    ((here[0] - moving[0] + shift[0]) * 0.5 + 0.5) * SIZE[0],
    (0.5 - (here[1] - moving[1] + shift[1]) * 0.5) * SIZE[1],
  ]
  const result = past([word, flags, 0, 0]).reflectionPast(hit, S, 0.4)
  near(result.pixel, expectedPixel([0, 0]), 'stood')
  near([result.z], [0.4 - 0.125], 'the depth less its step')
  assert.equal(result.valid, true)
  // Neither image's jitter moves it: it is read where the pixel it was found at stood.
  const jittered = past([word, flags, 0, 0], [0.02, -0.01, 0.03, 0.04]).reflectionPast(hit, S, 0.4)
  near(jittered.pixel, expectedPixel([0, 0]), 'jittered')
  // Even behind the last camera, a surface that moves by itself stood where its vector says.
  assert.equal(past([word, flags, 0, 0]).reflectionPast([1, 0.5, -2], S, 0.4).valid, true)
})

test('the texel of the last image is held within it, half a texel from its edge', () => {
  const run = past([0, 0, 0, 0])
  const edge = (pixel: Vec2) =>
    run.reflectionPastTexel({ pixel, z: 0, valid: true }) as unknown as number[]
  assert.deepEqual(edge([-5, 100]), [0, 31])
  assert.deepEqual(edge([70, -2]), [63, 0])
  assert.deepEqual(edge([10.7, 3.2]), [10, 3])
})

test('a hit stands where the depth the last image kept lies from the expected depth by less than the thickness, a share of the depth, dithered from half to twice by the vote', () => {
  const place = (z: number): Past => ({ pixel: [10.5, 10.5], z, valid: true })
  // The last image kept 0.25 there, 4 m off; the thickness a hundredth of the depth.
  const agrees = (z: number, noise: number, tracedKept = 1, current = 0.75) =>
    past([0, 0, 0, 0], [0, 0, 0, 0], 0.25, current, tracedKept).reflectionPastAgrees(
      place(z),
      noise,
      0.01,
    )
  assert.equal(agrees(0.25, 0), true, 'the same depth')
  assert.equal(agrees(0.251, 0), true, 'within half the share (1/0.251 m from 4 m)')
  assert.equal(agrees(0.252, 0), false, 'past half of it at the least vote')
  assert.equal(agrees(0.252, 1), true, 'within twice it at the greatest')
  assert.equal(agrees(0.26, 1), false, 'past twice it')
  assert.equal(agrees(0.25, 0.5, 1, 0.9), true, 'the depth kept, not this image’s')
  // Where the depth held is not the last image’s, this image’s depth stands in for it (no transparent folded: its opaque one).
  assert.equal(agrees(0.9, 0.5, 0, 0.9), true, 'this image’s depth')
  assert.equal(agrees(0.25, 0.5, 0, 0.9), false)
  assert.equal(
    past([0, 0, 0, 0]).reflectionPastAgrees({ pixel: [10, 10], z: 0.25, valid: false }, 0.5, 0.01),
    false,
    'a place the last image did not hold',
  )
})

test('far off, a surface a third nearer than the hit is another, though their device depths lie a few thousandths apart (#1598)', () => {
  // The last image kept a block 100 m off where the hit, on the wall behind it, is expected 150 m off: device depths 0.01 and 0.0067.
  const block = past([0, 0, 0, 0], [0, 0, 0, 0], 1 / 100)
  const wall: Past = { pixel: [10.5, 10.5], z: 1 / 150, valid: true }
  assert.equal(block.reflectionPastAgrees(wall, 1, 0.01), false, 'the block is not the wall')
  const near: Past = { pixel: [10.5, 10.5], z: 1 / 100.4, valid: true }
  assert.equal(block.reflectionPastAgrees(near, 0, 0.01), true, 'four tenths of a percent')
})

test('a surface met at a grazing angle is its own under the texel’s centre, carried along its slope (#1598)', () => {
  // The place lies at the texel's corner; the surface's depth falls by 0.004 a pixel across: 0.252 under the centre, half a pixel on.
  const grazing = past([0, 0, 0, 0], [0, 0, 0, 0], 0.252)
  const corner: Past = { pixel: [10, 10.5], z: 0.25, valid: true }
  assert.equal(grazing.reflectionPastAgrees(corner, 0, 0.01, [0.004, 0]), true, 'along its slope')
  assert.equal(grazing.reflectionPastAgrees(corner, 0, 0.01), false, 'taken level, another')
})

test('a hit on a pane the march met lands on what the image showed: the depth kept is the one the march walks, the pane folded over the opaque depth', () => {
  // Level 0 holds the floor at 0.25 and, nearer (reverse-Z, the larger), a pane at 0.5; the thickness 0.01.
  const at: Vec2 = [10, 10]
  const place = (z: number): Past => ({ pixel: at, z, valid: true })
  const folded = (tracedKept: number) =>
    past([0, 0, 0, 0], [0, 0, 0, 0], 0.5, 0.25, tracedKept, 0.5)
  assert.equal(folded(0).reflectionKeptDepth(at), 0.5, 'the pane, kept for the next image')
  assert.equal(folded(0).reflectionPastAgrees(place(0.5), 0.5, 0.01), true, 'a hit on the pane')
  assert.equal(
    folded(0).reflectionPastAgrees(place(0.25), 0.5, 0.01),
    false,
    'the floor hidden by it',
  )
  // The last image kept the pane: `keepDepth` stores the same depth, and its hit on the pane stands.
  const text = wgslModule(reflectionPastWgsl(1))
  const keep = text.slice(text.indexOf('fn keepDepth(')).split(/\bfn /)[1]
  assert.match(keep, /reflectionKeptDepth\(/)
  assert.equal(folded(1).reflectionPastAgrees(place(0.5), 0.5, 0.01), true)
  // The fold off (the front word down), the opaque depth alone, as before any pane.
  const opaque = past([0, 0, 0, 0], [0, 0, 0, 0], 0.25, 0.25, 0, 0)
  assert.equal(opaque.reflectionKeptDepth(at), 0.25)
  assert.equal(opaque.reflectionPastAgrees(place(0.25), 0.5, 0.01), true)
})
