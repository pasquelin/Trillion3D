// A rectangle light's barn doors (`SceneLight.barnDoorAngle`, `barnDoorLength`): the part of the face a point sees between them, from the
// shipped `rectView` and `rectBarnDoors`, against a brute force that walks the face's points and drops each whose segment to the point
// crosses a door; the picture's share follows the face's; a face the doors hide whole gives no light; the doors folded flat leave the face
// as it was, bit for bit. The sampled rays (`lightSampleTrace`) aim at the shown part alone, and the media — the fog's cells, the
// translucent light volume's — take the light of the shown part (`volumeLamp`).
import { testLight } from './testLight.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { RECT_SURFACE_LIGHT_WGSL } from './rectLightWgsl.ts'
import { RECT_BARN_DOORS_WGSL } from './rectBarnDoorsWgsl.ts'
import { LIGHT_TRACE_WGSL } from '../lightSampling/lightTraceWgsl.ts'
import { RAY_WGSL } from '../rays/lightRayWgsl.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { LIGHT_KIND, LIGHT_KIND_MARKER } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { FOG_PROGRAMS } from '../../modules/fog/kit.fixture.ts'
import { INJECT_PROGRAM } from '../../modules/translucentLightVolume/kit.fixture.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'

type V = number[]
type View = { a: V; b: V; c: V; d: V; window: number; slot: V }
const shader = shaderRun<{
  rectView: (light: object, P: V) => View
  rectFormOf: (view: View) => number
}>(wgslModule(RECT_SURFACE_LIGHT_WGSL), ['rectView', 'rectFormOf', 'rectEdge'], {
  rangeWindow: () => 1,
})
const doors = shaderRun<{
  rectShownSpan: (o: V, n: V, U: V, W: V, doors: V) => V
}>(wgslModule(RECT_BARN_DOORS_WGSL), ['rectShownSpan'], {})

/** The kind word of a rect, as the store writes it: its rank under the marker, read as a float. */
const RECT_WORD = new Float32Array(
  new Uint32Array([LIGHT_KIND.rect + LIGHT_KIND_MARKER]).buffer,
)[0]!

/** A rect at the origin facing +y, its width along x (half `a`), its height along z (half `b`), doors of `angle` degrees and `length`
 *  metres (flat from 88°), its picture's atlas `slot`. */
const rect = (a: number, b: number, angle: number, length: number, slot = [0, 0, 0, 0]) =>
  testLight({
    positionRange: [0, 0, 0, 1e30],
    directionCone: [0, 1, 0, -2],
    shape: [a, 0, 0, b],
    capsule: [slot[0]!, slot[1]!, 0, 0],
    params: [RECT_WORD, 0, 0, slot[2]!],
    traits: [0, angle < 88 ? Math.cos(angle * DEG2RAD) : 0, angle < 88 ? length : 0, slot[3]!],
  })

/** Whether the segments p q and r s cross, in the plane. */
function crosses(p: V, q: V, r: V, s: V) {
  const side = (a: V, b: V, c: V) =>
    (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!)
  return side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0
}

/** The span of x the doors of half side `e` leave the point (`sx`, `sz`), by walking the face: a face point is seen when its segment to
 *  the point crosses neither door. */
function bruteSpan(e: number, sx: number, sz: number, angle: number, length: number) {
  const d = length * Math.sin(angle * DEG2RAD),
    h = length * Math.cos(angle * DEG2RAD)
  const seen: number[] = []
  // The face's points between its edges: an edge itself touches its door's hinge.
  for (let i = 0; i < 4000; i++) {
    const r = -e + (2 * e * (i + 0.5)) / 4000
    const blocked = [1, -1].some((side) =>
      crosses([r, 0], [sx, sz], [side * e, 0], [side * (e + d), h]),
    )
    if (!blocked) seen.push(r)
  }
  return seen.length ? [seen[0]!, seen.at(-1)!] : [e, e]
}

test('the doors leave a point the part of the face no door stands between it and', () => {
  const a = 0.5,
    b = 0.3
  for (const [angle, length] of [
    [0, 0.4],
    [30, 0.3],
    [60, 0.6],
  ])
    for (const [sx, sz] of [
      [0, 2],
      [1.2, 0.8],
      [-2, 1],
      [0.4, 0.2],
      [3, 0.5],
      [0.7, 3],
    ]) {
      // A point on the plane z = 0 through the face's centre line: the doors along z leave the whole height.
      const view = shader.rectView(rect(a, b, angle, length), [sx, sz, 0])
      const [x0, x1] = bruteSpan(a, sx, sz, angle, length)
      // Corners relative to the point, back in the face's frame.
      const xs = [view.a[0]! + sx, view.b[0]! + sx]
      // A face hidden whole is one of no width, wherever it lies.
      const hidden = x0 === x1
      assert.ok(
        hidden ? xs[0] === xs[1] : Math.abs(xs[0]! - x0!) < 2e-3 && Math.abs(xs[1]! - x1!) < 2e-3,
        `${angle}° ${length} m at (${sx}, ${sz}): ${xs} against ${x0}, ${x1}`,
      )
      assert.ok(Math.abs(view.d[2]! - view.a[2]! - 2 * b) < 1e-9, 'the height is whole')
    }
})

test('the picture’s share follows the face’s, and a face the doors hide whole gives no light', () => {
  const light = rect(0.5, 0.3, 0, 0.4, [16, 32, 64, 128])
  const view = shader.rectView(light, [0.9, 1, 0])
  const span = bruteSpan(0.5, 0.9, 1, 0, 0.4)
  const share = (span[1]! - span[0]!) / 1
  assert.ok(Math.abs(view.slot[0]! - (16 + ((span[0]! + 0.5) / 1) * 64)) < 0.2, `${view.slot}`)
  assert.ok(Math.abs(view.slot[2]! - share * 64) < 0.2)
  assert.equal(view.slot[1], 32)
  assert.equal(view.slot[3], 128)
  // Below the doors' tips and outside them: no light.
  const hidden = shader.rectView(light, [2, 0.1, 0])
  assert.equal(shader.rectFormOf(hidden), 0)
})

test('doors folded flat leave the face as it was, the branch a rect without doors takes', () => {
  for (const P of [
    [0.3, 1, 0.2],
    [4, 0.2, -1],
  ]) {
    const plain = shader.rectView(rect(0.5, 0.3, 88, 0.4), P)
    assert.deepEqual(plain.a, [-0.5 - P[0]!, -P[1]!, -0.3 - P[2]!])
    assert.deepEqual(
      doors.rectShownSpan([1, 1, 1], [0, 1, 0], [0.5, 0, 0], [0, 0, 0.3], [0, 0]),
      [0, 0, 0.5, 0.3],
    )
  }
})

test('a sampled ray aims at the part of the face the doors leave the point, and at its centre where they hide it all', () => {
  const trace = shaderRun<{ lightSampleTrace: (rank: number, P: V, uv: V) => V }>(
    wgslModule(LIGHT_TRACE_WGSL),
    ['lightSampleTrace'],
    // The rect's kind test is its host program's (`RECT_LIGHT_WGSL`).
    { directLights: { items: [rect(0.5, 0.3, 0, 0.4)] }, isRect: () => true },
  )
  const P = [0.9, 1, 0]
  const [x0, x1] = bruteSpan(0.5, 0.9, 1, 0, 0.4)
  const hits: number[] = []
  for (const uv of [
    [0.05, 0.05],
    [0.95, 0.95],
    [0.05, 0.95],
    [0.95, 0.05],
    [0.5, 0.5],
  ]) {
    const [dx, dy, dz, t] = trace.lightSampleTrace(0, P, uv)
    const hit = [P[0]! + dx! * t!, P[1]! + dy! * t!, P[2]! + dz! * t!]
    assert.ok(Math.abs(hit[1]!) < 1e-6 && hit[0]! >= x0! - 1e-6 && hit[0]! <= x1! + 1e-6, `${hit}`)
    hits.push(hit[0]!)
  }
  // Spread over the shown part, from near its left edge to near its right one: not the centre alone.
  assert.ok(minOf(hits) < -0.4 && maxOf(hits) > 0.1, `${hits}`)
  const [dx, dy] = trace.lightSampleTrace(0, [2, 0.1, 0], [0.5, 0.5])
  const toCentre = Math.hypot(2, 0.1)
  assert.ok(Math.abs(dx! + 2 / toCentre) < 1e-6 && Math.abs(dy! + 0.1 / toCentre) < 1e-6)
})

test('a traced shadow ray aims at the part of the face the doors leave the point, and none where they hide it all', () => {
  const traced = shaderRun<{
    rtRect: (light: object, P: V, e: V) => { direction: V; reach: number; valid: boolean }
  }>(wgslModule(RAY_WGSL), ['rtRect'], {})
  const light = rect(0.5, 0.3, 0, 0.4)
  const P = [0.9, 1, 0]
  const [x0, x1] = bruteSpan(0.5, 0.9, 1, 0, 0.4)
  for (const e of [
    [0.05, 0.05],
    [0.95, 0.95],
    [0.05, 0.95],
    [0.95, 0.05],
  ]) {
    const ray = traced.rtRect(light, P, e)
    const t = -P[1]! / ray.direction[1]!
    const x = P[0]! + ray.direction[0]! * t
    assert.ok(ray.valid && x >= x0! - 1e-6 && x <= x1! + 1e-6, `${x}`)
  }
  assert.equal(traced.rtRect(light, [2, 0.1, 0], [0.5, 0.5]).valid, false)
})

test('the fog’s cells and the translucent light volume take a rect’s light through its doors, none where they hide the face', () => {
  for (const program of [FOG_PROGRAMS.scatter, INJECT_PROGRAM]) {
    const medium = shaderRun<{ volumeLamp: (light: object, P: V, bias: number) => V }>(
      program,
      ['volumeLamp'],
      { rangeWindow: () => 1 },
    )
    const P = [2, 0.1, 0]
    assert.ok(medium.volumeLamp(rect(0.5, 0.3, 88, 0.4), P, 0)[3]! > 0, 'doors flat: lit')
    assert.equal(
      medium.volumeLamp(rect(0.5, 0.3, 0, 0.4), P, 0)[3],
      0,
      'below the doors’ tips: none',
    )
  }
})
