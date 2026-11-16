// How the reflections' accumulation reads a history in the last image (`temporalHistory`, run in JavaScript by `shaderRun`): the
// texels it loads and what it makes of them — a still view's point, on a texel's centre, takes that texel alone, or, where that texel
// holds another surface, the four round where the last image drew the point; any other its four bilinearly —, each kept where it holds
// the surface the read expects: a surface's depth, or, for a hit's history, the depth at which the last eye saw the mirror's plane at
// that texel (`temporalPlaneOf`, `temporalPlaneDepth`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { REFLECTION_TEMPORAL_WGSL } from './temporalWgsl.ts'
import { SLOPE, lastViewAt as lastWords } from '../../lighting/reflections/lastView.fixture.ts'

type Vec2 = [number, number]
type Read = { radiance: number[]; moment: number; count: number; valid: boolean; still: boolean }
type Plane = { across: number[]; eye: number }

const SIZE: Vec2 = [64, 32]
/** The depth of the points the tests read, in metres from the eye. */
const DEPTH = 10
/** A history texel as the stand-ins below tell it: its grey radiance, whether it holds, its moment, its count, its depth. */
type Texel = [number, number, number, number, number]
/** The history the tests write: texel (x, y) of radiance 1 + x + y / 100, moment 0.5, seven images, at the depth `DEPTH`. */
const field = ([x, y]: number[]): Texel => [1 + x + y / 100, 1, 0.5, 7, DEPTH]
/** No plane: what a surface's read expects. */
const NO_PLANE: Plane = { across: [0, 0, 0], eye: 0 }

/** The view the reads run under (`viewWrite.ts`): the last image's drawn size, no jitter, the setting's twelve images, its clamp, its
 *  history threshold of 3 % and its range, and a perspective's slab. */
const VIEW = {
  radiance: [...SIZE, 0, 0],
  jitter: [0, 0, 0, 0],
  denoise: [12, 1, 0.03, 10],
  slab: [0.01, 0, 1, 1],
}

/** The shipped reads under the view `view`, over the texels `texel` gives; the texels loaded in `loads`. */
function shipped(texel: (at: number[]) => Texel = field, view: object = VIEW) {
  const loads: number[][] = []
  const run = shaderRun<{
    temporalHistory: (screen: number[], seen: number[], expect: object) => Read
    temporalPlaneOf: (P: number[], N: number[]) => Plane
    temporalPlaneDepth: (plane: Plane, at: number[]) => number
  }>(
    wgslModule(REFLECTION_TEMPORAL_WGSL),
    ['temporalHistory', 'temporalPlaneOf', 'temporalPlaneDepth'],
    {
      reflectionView: view,
      historyIn: {},
      textureLoad: (_: object, at: number[]) => (loads.push([at[0]!, at[1]!]), texel(at)),
      historyValid: (t: Texel) => t[1] > 0,
      texelRadiance: (t: Texel) => [t[0], t[0], t[0]],
      historyMoment: (t: Texel) => t[2],
      historyCount: (t: Texel) => t[3],
      historyDepth: (t: Texel) => t[4],
      reflectionDenoised: (c: number[]) => c,
    },
  )
  return { ...run, loads }
}

/** A surface's history read at `S` (pixels of the last image), the last image having drawn its point at `seen` (`S` unless named), its
 *  texels expected at `depth`, within 3 %. */
function readAt(S: Vec2, depth = DEPTH, texel: (at: number[]) => Texel = field, seen: Vec2 = S) {
  const run = shipped(texel)
  const expect = { depth, plane: NO_PLANE, mirror: false, threshold: 0.03 }
  return { read: run.temporalHistory(S, seen, expect), loads: run.loads }
}

test('a still view’s point, within 1/256 of a pixel of a texel’s centre, reads that texel alone, bit for bit: one load, not four', () => {
  const { read, loads } = readAt([20.5 + 1e-4, 10.5 - 1e-4])
  assert.deepEqual(loads, [[20, 10]], 'one texel')
  const one = { radiance: [21.1, 21.1, 21.1], moment: 0.5, count: 7, valid: true, still: true }
  assert.deepEqual(read, { ...one, mover: false, settled: 0 })
  // A texel whose depth is not the one expected is refused, alone as among four.
  const far = readAt([20.5, 10.5], DEPTH, (at) => [...field(at).slice(0, 4), 2 * DEPTH] as Texel)
  assert.equal(far.read.valid, false)
  // A hundredth of a pixel off is no still view's point: its four texels.
  assert.equal(readAt([20.51, 10.5]).loads.length, 4)
})

test('a still view’s point whose texel holds another surface — an edge the change of jitter moved it across — reads the four round where the last image drew it, bilinearly, those of its own surface kept', () => {
  // The last image drew the point on the corner of texels (19, 9) to (20, 10), half a texel up and left of the texel it is read at;
  // (20, 10) held the facade behind it under the last image's jitter.
  const behind = (at: number[]): Texel =>
    at[0] === 20 && at[1] === 10 ? ([...field(at).slice(0, 4), 2 * DEPTH] as Texel) : field(at)
  const { read, loads } = readAt([20.5, 10.5], DEPTH, behind, [20, 10])
  assert.equal(loads.join(' '), '20,10 19,9 20,9 19,10 20,10', 'its own texel, then the four')
  // The three that hold its surface, a quarter each: (19, 9), (20, 9) and (19, 10), seven images each.
  const kept = (20.09 + 21.09 + 20.1) / 3
  assert.ok(Math.abs(read.radiance[0]! - kept) < 1e-9, `${read.radiance}`)
  assert.deepEqual([read.valid, read.count, read.still], [true, 7, false], 'a history, bilinear')
  // Its own texel of its surface: that texel alone, as ever, wherever the last image drew it.
  assert.deepEqual(readAt([20.5, 10.5], DEPTH, field, [20, 10]).loads, [[20, 10]])
  // None of the four of its surface either: none.
  const facade = (at: number[]) => [...field(at).slice(0, 4), 2 * DEPTH] as Texel
  assert.equal(readAt([20.5, 10.5], DEPTH, facade, [20, 10]).read.valid, false)
})

test('a point a third of a pixel off a texel’s centre reads its four texels, weighed as they lie', () => {
  const { read, loads } = readAt([20.5 + 1 / 3, 10.5])
  assert.equal(loads.length, 4)
  // Along x a third of the way from texel 20 to 21: 21.1 + 1/3.
  assert.ok(Math.abs(read.radiance[0]! - (21.1 + 1 / 3)) < 1e-9, `${read.radiance}`)
  assert.equal(read.still, false, 'a bilinear read softens')
  // Past the last image's edge: none, nothing loaded.
  const outside = readAt([-0.5, 10.5])
  assert.deepEqual([outside.read.valid, outside.loads.length], [false, 0])
})

test('a texel is kept where it holds the surface the read expects: none of an occluder’s, the others weighed as they lie, renormalised', () => {
  const occluder =
    (occluded: (at: number[]) => boolean) =>
    (at: number[]): Texel =>
      occluded(at) ? ([...field(at).slice(0, 4), DEPTH / 2] as Texel) : field(at)
  for (const S of [
    [20.5, 10.5],
    [33, 10.5],
    [33.3, 10.8],
  ] as Vec2[])
    assert.equal(
      readAt(
        S,
        DEPTH,
        occluder(() => true),
      ).read.valid,
      false,
      `${S}`,
    )
  // Within the threshold, 3 %: kept.
  assert.equal(readAt([33, 10.5], DEPTH * 1.02).read.valid, true)
  // Read at (32.8, 10.3) of the texels' grid, (33, 10) an occluder's, the heaviest (0.8 · 0.7): the three others kept — (32, 10)
  // 0.2 · 0.7, (32, 11) 0.2 · 0.3, (33, 11) 0.8 · 0.3, of radiance 33.1, 33.11 and 34.11.
  const edge = readAt(
    [33.3, 10.8],
    DEPTH,
    occluder((at) => at[0] === 33 && at[1] === 10),
  )
  const kept = (0.14 * 33.1 + 0.06 * 33.11 + 0.24 * 34.11) / 0.44
  assert.ok(Math.abs(edge.read.radiance[0]! - kept) < 1e-9, `${edge.read.radiance}`)
  // None expected (a depth of zero): nothing kept.
  assert.equal(readAt([20.5, 10.5], 0).read.valid, false)
})

const lastViewAt = (eye: number[]) => ({ ...VIEW, ...lastWords(eye) })
const dot = (a: number[], b: number[]) => a.reduce((sum, v, k) => sum + v * b[k]!, 0)
/** The depth, down −z from `eye`, at which its line of sight through the device position `at` crosses the plane through `P` of normal
 *  `N`: built from the projection's slopes, apart from the shipped algebra. */
function crossingDepth(eye: number[], at: number[], P: number[], N: number[]) {
  const direction = [at[0]! * SLOPE * 2, at[1]! * SLOPE, -1]
  const t =
    dot(
      N,
      P.map((p, k) => p - eye[k]!),
    ) / dot(N, direction)
  return t > 0 ? t : 0
}

test('the depth the last eye saw a mirror’s plane at, at any texel of its raster: the crossing of its line of sight there, under a perspective', () => {
  const N = [0, 0.6, 0.8]
  const P = [0.5, 0.2, -0.15]
  for (const eye of [
    [0, 3, 10],
    [1.5, 3.5, 10],
  ]) {
    const run = shipped(field, lastViewAt(eye))
    const plane = run.temporalPlaneOf(P, N)
    for (const at of [
      [0, 0],
      [0.31, -0.12],
      [-0.6, 0.45],
    ]) {
      const depth = run.temporalPlaneDepth(plane, at)
      assert.ok(Math.abs(depth - crossingDepth(eye, at, P, N)) < 1e-6, `${eye} ${at}: ${depth}`)
    }
  }
  // A line of sight along the plane, and a plane the line meets behind the eye: none.
  const run = shipped(field, lastViewAt([0, 0, 10]))
  assert.equal(
    run.temporalPlaneDepth(run.temporalPlaneOf([0, 0, 0], [0, 1, 0]), [0, 0]),
    0,
    'along the plane',
  )
  assert.equal(
    run.temporalPlaneDepth(run.temporalPlaneOf([0, 0, 20], [0, 0, 1]), [0, 0]),
    0,
    'behind the eye',
  )
})

test('a hit’s history keeps a texel where its depth is the mirror’s plane’s at that texel: an occluder standing on the plane is refused at a grazing view, the mirror kept', () => {
  // An eye 1.7 m over the floor y = 0, level: the texels round (32.2, 18.8) see the floor 13 to 19 m on, their lines of sight 0.09 to
  // 0.13 off it. A car's sill a fifth of the eye's height up on such a line stands 20 % nearer than the floor behind it — kept by the
  // surface's threshold, widened to 3 % / 0.1 there.
  const eye = [0, 1.7, 17]
  const view = lastViewAt(eye)
  // Where the history is read and the last image drew the point: one place, between texels.
  const AT: Vec2 = [32.2, 18.8]
  const floor = (at: number[]) => {
    const device = [((at[0]! + 0.5) / SIZE[0]) * 2 - 1, 1 - ((at[1]! + 0.5) / SIZE[1]) * 2]
    return crossingDepth(eye, device, [0, 0, 0], [0, 1, 0])
  }
  const texel =
    (sill: (at: number[]) => boolean) =>
    (at: number[]): Texel => [1, 1, 0, 7, floor(at) * (sill(at) ? 0.8 : 1)]
  const read = (sill: (at: number[]) => boolean) => {
    const run = shipped(texel(sill), view)
    const plane = run.temporalPlaneOf([0, 0, 0], [0, 1, 0])
    return run.temporalHistory(AT, AT, { depth: 0, plane, mirror: true, threshold: 0.03 })
  }
  // The floor's four texels kept, though its depth changes by a third from one row to the next.
  assert.deepEqual(
    [read(() => false).valid, read(() => false).count],
    [true, 7],
    'the floor at a grazing view',
  )
  assert.equal(read(() => true).valid, false, 'the sill refused')
  // One texel of the four the sill's, the heaviest: the floor's three kept.
  assert.equal(read((at) => at[0] === 32 && at[1] === 18).valid, true)
  // The mirror's own step moves what is expected: the floor a metre deeper than the plane where its step says a metre — kept; none
  // said, refused (a metre is past 3 % of 19 m).
  const deeper = (at: number[]): Texel => [1, 1, 0, 7, floor(at) + 1]
  const run = shipped(deeper, view)
  const plane = run.temporalPlaneOf([0, 0, 0], [0, 1, 0])
  const step = (depth: number) =>
    run.temporalHistory(AT, AT, { depth, plane, mirror: true, threshold: 0.03 }).valid
  assert.deepEqual([step(1), step(0)], [true, false])
})
