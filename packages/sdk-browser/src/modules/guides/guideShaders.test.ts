// The guide program: the depth rule of the pass (its TypeScript twin, and the shader that copies
// it), and the corners it places with the engine's line corner.
import test from 'node:test'
import assert from 'node:assert/strict'
import { GUIDE_WGSL } from './guideShaders.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { LINE_CLIP_WGSL } from '../../visibility/shader/lineWgsl.ts'
import { runShaderText } from '../../visibility/shader/shaderText.fixture.ts'
import {
  lineProjection,
  LINE_VIEWPORT,
  toPixels,
} from '../../visibility/shader/lineProjection.fixture.ts'
import { GUIDE_CORNER_WGSL } from './guideCorner.ts'
import { sceneDepthLimit, surfaceSlopeOf } from '../../../../math/src/wgsl/sampling.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { nearly } from '../../../../math/src/float/near.fixture.ts'
import { taaJitter, upscalePhases } from '../../post/taa/jitter.ts'

/** The side of the scene depth, in texels. */
const SIDE = 64

/** Reversed depth of a tilted plane at the point `(x, y)` of the picture, unjittered, and its step across a texel. */
const plane = (x: number, y: number) => 0.5 + 0.01 * x - 0.03 * y
const STEP = 0.01 + 0.03
/** What the scene holds at each texel of that plane, the image jittered by `(jx, jy)`: the jitter moves the picture by `jx` across
 *  and `jy` up (`jitterViewProjection`), so the texel's centre shows the point `jx` left of it and `jy` below. */
const drawnPlane = (jx: number, jy: number) => (x: number, y: number) =>
  plane(x + 0.5 - jx, y + 0.5 + jy)

/** What `GUIDE_WGSL` answers a guide at the point `at` of the picture, unjittered, at `depth` — behind every texel unless given —, the
 *  image jittered by `jitter` pixels over the scene depth `depthAt` of each texel: its own `guideDepthLimit`, run as shipped on a
 *  texture of `SIDE` texels a side, and the loads it made. */
function guideLimit(
  at: number[],
  jitter: ArrayLike<number>,
  depthAt = drawnPlane(jitter[0]!, jitter[1]!),
  depth = -1,
) {
  let loads = 0
  const sceneDepth = {
    load: ([x, y]: number[]) => {
      assert.ok(x! >= 0 && x! < SIDE && y! >= 0 && y! < SIDE, `a texel of the texture: ${x}, ${y}`)
      loads++
      return depthAt(x!, y!)
    },
  }
  const { guideDepthLimit } = shaderRun<{
    guideDepthLimit: (at: number[], depth: number) => number
  }>(GUIDE_WGSL, ['guideDepthLimit'], {
    view: { viewport: [0, 0, jitter[0], jitter[1]], scene: [SIDE, SIDE] },
    sceneDepth,
  })
  return { limit: guideDepthLimit(at, depth), loads }
}

/** The jitters of a cycle of the temporal anti-aliasing a scene drawn at half the display's size takes (`upscalePhases`), and the
 *  points of a texel the display draws its pixels at. */
const PHASES = upscalePhases(SIDE, 2 * SIDE)
const JITTERS = Array.from({ length: PHASES }, (_, k) => taaJitter(k, new Float64Array(2), PHASES))
const POINTS = [
  [4.25, 4.25],
  [4.75, 4.25],
  [4.25, 4.75],
  [4.75, 4.75],
]

test('a guide on a surface is asked the same depth in every image, whatever the jitter or its pixel within the texel: half a step under its own, so one on it shows and one a step behind hides', () => {
  for (const jitter of JITTERS)
    for (const at of POINTS) {
      const { limit } = guideLimit(at, jitter)
      const own = plane(at[0]!, at[1]!)
      assert.ok(nearly(own - limit, STEP / 2 + 1e-6 * own, 1e-9), `${jitter} ${at}: ${own - limit}`)
    }
})

test('past the picture’s edge the edge texel stands for what lies beyond, carried half a texel at most', () => {
  // The last column, the jitter moving the point past it: the edge texel's depth, carried to its own edge.
  const { limit } = guideLimit([SIDE - 0.1, 4.5], [0.5, 0])
  const edge = plane(SIDE - 0.5, 4.5)
  assert.ok(nearly(edge - limit, STEP / 2 + 1e-6 * edge, 1e-9), `${edge - limit}`)
})

test('a silhouette beside the pixel opens no hole: the gentler side gives the slope', () => {
  const edge = (x: number, y: number) => (x > 4 ? 0.1 : drawnPlane(0, 0)(x, y))
  const { limit } = guideLimit([4.75, 4.5], [0, 0], edge)
  assert.ok(
    plane(4.75, 4.5) >= limit && plane(4.75, 4.5) - STEP < limit,
    'the far background right of the texel is not a slope',
  )
})

test('the limit never passes the depth of the texel the point lies in, so a guide in front of it shows on that one load', () => {
  // Surfaces of every tilt, a silhouette on each side, the picture's edges, every jitter: the texel's own depth bounds the limit.
  // A depth is held to its range: the sky at 0, the near plane at 1.
  const depthRange = (depth: number) => Math.min(Math.max(depth, 0), 1)
  const tilts = [-0.2, -0.03, 0, 0.004, 0.05, 0.3]
  const surfaces = tilts.flatMap((a) =>
    tilts.map((b) => (x: number, y: number) => depthRange(0.6 + a * (x - 4) + b * (y - 4))),
  )
  surfaces.push(
    (x) => (x > 4 ? 0.02 : 0.9),
    (x, y) => (y < 4 ? 0.95 : 0.01 + 0.002 * x),
  )
  const points = [...POINTS, [4, 4], [4.999, 4.999], [0.01, 2.5], [SIDE - 0.01, SIDE - 0.01]]
  let cases = 0
  for (const depthAt of surfaces)
    for (const jitter of JITTERS)
      for (const at of points) {
        // The texel the point lies in, the jitter `jx` across and `jy` up, held to the picture.
        const [x, y] = [at[0]! + jitter[0]!, at[1]! - jitter[1]!].map((v) =>
          Math.min(Math.max(Math.floor(v), 0), SIDE - 1),
        )
        const texel = depthAt(x!, y!)
        const front = guideLimit(at, jitter, depthAt, 1)
        assert.equal(front.loads, 1, 'in front of the texel: its depth alone is read')
        assert.equal(front.limit, texel, 'and answered: shown')
        const { limit } = guideLimit(at, jitter, depthAt)
        assert.ok(limit <= texel, `${jitter} ${at}: ${limit} over the texel's ${texel}`)
        // Asked at its own depth, a guide between the limit and the texel's depth shows, one under the limit hides.
        const between = (limit + texel) / 2,
          under = limit - 1e-4
        assert.ok(guideLimit(at, jitter, depthAt, between).limit <= between, 'between: shown')
        assert.ok(guideLimit(at, jitter, depthAt, under).limit > under, 'under the limit: hidden')
        cases++
      }
  assert.equal(cases, surfaces.length * JITTERS.length * points.length)
})

test("the guide program tests the guide against the shared depth rule and places its corners with the line corner's text", () => {
  // the shader tests the guide against the scene depth carried to its point, from the one depth step
  {
    assert.match(
      GUIDE_WGSL,
      /if \(in\.position\.z < guideDepthLimit\(in\.position\.xy \* \(view\.scene \/ view\.viewport\.xy\), in\.position\.z\)\) \{ discard; \}/,
    )
    assert.ok(GUIDE_WGSL.includes(sceneDepthLimit.text), 'the shared depth rule, not a copy')
    assert.ok(GUIDE_WGSL.includes(surfaceSlopeOf.text), 'and the shared slope rule')
  }
  // the guide program places its corners with that text
  {
    assert.ok(
      GUIDE_WGSL.includes(LINE_CLIP_WGSL.text) && GUIDE_WGSL.includes(GUIDE_CORNER_WGSL.text),
    )
  }
})

// The guides draw with the engine's line corner (`lineClip`), not a second program,
// and count their width as every line does — CSS pixels times the host's pixel ratio.
const run = runShaderText(GUIDE_CORNER_WGSL.text, {
  lineClip: runShaderText(wgslSource(LINE_CLIP_WGSL)),
})
const QUAD = [
  [0, -1],
  [1, -1],
  [1, 1],
  [0, 1],
]
const project = ([x, y, z]: number[]) => lineProjection(x, y, z, 1)
/** One corner of the guide `a → b` as the real shader text places it, in clip space. */
const corner = (a: number[], b: number[], at: number[], width: number, ratio = 1) =>
  run(project(a), project(b), at, width, LINE_VIEWPORT, ratio)
/** The guide's four corners, in image pixels. */
const quad = (a: number[], b: number[], width: number, ratio = 1) =>
  QUAD.map((at) => toPixels(corner(a, b, at, width, ratio)))

test('a guide segment is its CSS width times the pixel ratio, capped half a width', () => {
  const a = [-1, 0.2, -6],
    b = [1.5, 0.2, -6]
  const [ea, eb] = [a, b].map((p) => toPixels(project(p)))
  for (const ratio of [1, 2]) {
    const [p0, p1, p2, p3] = quad(a, b, 3, ratio),
      drawn = 3 * ratio
    assert.ok(
      nearly(p3[1] - p0[1], drawn, 1e-6) && nearly(p2[1] - p1[1], drawn, 1e-6),
      `ratio ${ratio}: width`,
    )
    assert.ok(
      nearly(ea[0] - p0[0], drawn / 2, 1e-6) && nearly(p1[0] - eb[0], drawn / 2, 1e-6),
      'the caps',
    )
    assert.ok(nearly(p0[1] + drawn / 2, ea[1], 1e-6), 'centred on the segment')
  }
})

test('a dot is a square of its size times the pixel ratio', () => {
  const at = [0.4, -0.3, -4],
    centre = toPixels(project(at))
  const [p0, , p2] = quad(at, at, 7, 2)
  for (const i of [0, 1])
    assert.ok(nearly(p2[i] - p0[i], 14, 1e-6) && nearly(p0[i] + 7, centre[i], 1e-6))
})

test('a guide behind the eye draws nothing, one crossing it starts on the near plane', () => {
  const behind = quad([-1, 0, 2], [1, 0, 3], 4)
  const area = behind.reduce((sum, p, i) => {
    const q = behind[(i + 1) % 4]
    return sum + p[0] * q[1] - q[0] * p[1]
  }, 0)
  assert.ok(Math.abs(area) < 1e-6, `no area: ${area}`)
  const c = corner([0.5, 0, 1], [0.5, 0, -10], [0, 1], 2)
  assert.ok(Math.abs(c[3] - c[2]) < 1e-9 && c[3] > 0, 'on the near plane, in front of the eye')
})
