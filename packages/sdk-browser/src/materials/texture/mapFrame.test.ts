// A map of tangent-space normals read through a UV transform bends in the frame of the transformed
// coordinate (`mapFrameWgsl.ts`): the shipped WGSL is run on the CPU against the frame the triangle
// gives once its coordinates are written transformed — the cotangent frame of the new deltas, or
// the unit tangents a page would store for them, bitangent along +v or along −v as glTF has it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from './shaderRun.fixture.ts'
import { MAP_FRAME_WGSL } from './mapFrameWgsl.ts'
import { SAMPLE_TRANSFORMED } from './sampling.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { cross, unit, type Vec3 } from '../../../../math/src/vector/vectorTuple.ts'
import { dotVector3 } from '../../../../math/src/vector/vector.ts'

type V2 = [number, number]
type Frame = { T: Vec3; B: Vec3 }
/** A linear part by its columns and an offset: `Texture.transform`'s six words. */
type Transform = [V2, V2, V2]
type FrameOf = (
  slot: number,
  sampled: boolean,
  ...rest: [Vec3, Vec3, Vec3, V2, V2, Frame, boolean]
) => Frame

const TURNED = 7
/** The slot the run reads its transform from: `TURNED` carries the flag, any other none. */
let transform: Transform = [
  [1, 0],
  [0, 1],
  [0, 0],
]
const { dataMapFrame, bendNormal } = shaderRun<{
  dataMapFrame: FrameOf
  bendNormal: (N: Vec3, T: Vec3, B: Vec3, flip: number, m: Vec3) => Vec3
}>(wgslBlock('mapFrameProbe', [MAP_FRAME_WGSL], ''), ['dataMapFrame', 'bendNormal'], {
  dataSlot: (slot: number) => ({ sampling: slot === TURNED ? SAMPLE_TRANSFORMED : 0 }),
  dataUvTransform: () => transform,
})

/** `a * x + b * y`. */
const mix = (a: Vec3, x: number, b: Vec3, y: number): Vec3 =>
  [0, 1, 2].map((i) => a[i]! * x + b[i]! * y) as Vec3
const apply = ([c0, c1]: Transform, d: V2): V2 => [
  c0[0] * d[0] + c1[0] * d[1],
  c0[1] * d[0] + c1[1] * d[1],
]
/** The longer of two vectors unit, the other scaled alike: a cotangent frame's rule. */
function longerUnit(T: Vec3, B: Vec3): Frame {
  const s = 1 / Math.sqrt(Math.max(dotVector3(T, T), dotVector3(B, B)))
  return { T: mix(T, s, B, 0), B: mix(T, 0, B, s) }
}
/** The gradient in the plane of `e1`, `e2` of the function rising by `a` along `e1` and `b`
 *  along `e2`. */
function gradient(e1: Vec3, e2: Vec3, a: number, b: number): Vec3 {
  const g11 = dotVector3(e1, e1),
    g12 = dotVector3(e1, e2),
    g22 = dotVector3(e2, e2),
    det = g11 * g22 - g12 * g12
  return mix(e1, (a * g22 - b * g12) / det, e2, (b * g11 - a * g12) / det)
}
/** The cotangent frame about `N` of the deltas `d1`, `d2` along `e1`, `e2`: each coordinate's
 *  gradient, on the side of `N` the edges turn about, the longer unit. */
function cotangent(N: Vec3, e1: Vec3, e2: Vec3, d1: V2, d2: V2): Frame {
  const side = Math.sign(dotVector3(N, cross(e1, e2)))
  const [u, v] = [gradient(e1, e2, d1[0], d2[0]), gradient(e1, e2, d1[1], d2[1])]
  return longerUnit(mix(u, side, u, 0), mix(v, side, v, 0))
}
/** The point's derivatives along each coordinate, `dP/du` and `dP/dv`, from the deltas along
 *  the edges. */
function tangents(e1: Vec3, e2: Vec3, d1: V2, d2: V2): [Vec3, Vec3] {
  const det = d1[0] * d2[1] - d1[1] * d2[0]
  return [mix(e1, d2[1] / det, e2, -d1[1] / det), mix(e1, -d2[0] / det, e2, d1[0] / det)]
}
/** The unit tangents a page stores for the deltas `d1`, `d2`: `T` along `u`, `B` along `σ v`. */
function storedFrame(e1: Vec3, e2: Vec3, d1: V2, d2: V2, sigma: number): Frame {
  const [u, v] = tangents(e1, e2, d1, d2)
  return { T: unit(u), B: unit(mix(v, sigma, v, 0)) }
}
function close(got: Frame, want: Frame, what: string) {
  for (const k of ['T', 'B'] as const)
    got[k].forEach((x, i) =>
      assert.ok(Math.abs(x - want[k][i]!) < 1e-9, `${what} ${k}: ${got[k]} ≠ ${want[k]}`),
    )
}

/** A random triangle of normal `N`: its two edges, and the deltas of a conformal coordinate (a
 *  similarity of the plane, mirrored or not) along them. */
function triangle(random: () => number) {
  const N = unit([random() - 0.5, random() - 0.5, random() - 0.5])
  const a = unit(cross(N, Math.abs(N[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])),
    b = cross(N, a)
  const p = Array.from({ length: 4 }, () => random() * 2 - 1)
  const e1 = mix(a, p[0]!, b, p[1]!),
    e2 = mix(a, p[2]!, b, p[3]!)
  const turn = random() * 7,
    scale = 0.2 + random() * 4,
    mirror = random() < 0.5 ? -1 : 1
  const uv = (x: number, y: number): V2 => [
    scale * (Math.cos(turn) * x - Math.sin(turn) * y),
    mirror * scale * (Math.sin(turn) * x + Math.cos(turn) * y),
  ]
  return { N, e1, e2, d1: uv(p[0]!, p[1]!), d2: uv(p[2]!, p[3]!) }
}
/** A turn, a stretch `sx`, `sy` before it and an offset: what `Texture.transform` holds. */
const turned = (angle: number, sx: number, sy: number): Transform => [
  [Math.cos(angle) * sx, Math.sin(angle) * sx],
  [-Math.sin(angle) * sy, Math.cos(angle) * sy],
  [0.3, -1.2],
]

test('a frame rebuilt from the triangle is the cotangent frame of the transformed coordinate', () => {
  const random = mulberry32(1286)
  for (let i = 0; i < 200; i++) {
    const { N, e1, e2, d1, d2 } = triangle(random)
    transform = turned(
      random() * 7,
      0.1 + random() * 5,
      (random() < 0.5 ? -1 : 1) * (0.1 + random() * 5),
    )
    const want = cotangent(N, e1, e2, apply(transform, d1), apply(transform, d2))
    close(dataMapFrame(TURNED, true, N, e1, e2, d1, d2, want, false), want, `triangle ${i}`)
  }
})

test('a stored frame turns as the coordinate does, whether its bitangent runs along +v or −v', () => {
  const random = mulberry32(441)
  for (let i = 0; i < 200; i++) {
    const { N, e1, e2, d1, d2 } = triangle(random)
    const sigma = random() < 0.5 ? -1 : 1
    // A turn, a uniform scale, a mirror: the frame a page stores for the coordinates written so.
    const scale = 0.1 + random() * 5
    transform = turned(random() * 7, scale, (random() < 0.5 ? -1 : 1) * scale)
    const [n1, n2] = [apply(transform, d1), apply(transform, d2)]
    const got = dataMapFrame(
      TURNED,
      true,
      N,
      e1,
      e2,
      d1,
      d2,
      storedFrame(e1, e2, d1, d2, sigma),
      true,
    )
    close(got, storedFrame(e1, e2, n1, n2, sigma), `triangle ${i}, bitangent ${sigma}`)
  }
})

test('a stretch along the axes leaves a stored frame unit, as tangents stored for it are', () => {
  const random = mulberry32(7)
  for (let i = 0; i < 50; i++) {
    const { N, e1, e2, d1, d2 } = triangle(random)
    transform = turned(0, 0.1 + random() * 5, 0.1 + random() * 5)
    const [n1, n2] = [apply(transform, d1), apply(transform, d2)]
    const got = dataMapFrame(TURNED, true, N, e1, e2, d1, d2, storedFrame(e1, e2, d1, d2, -1), true)
    close(got, storedFrame(e1, e2, n1, n2, -1), `triangle ${i}`)
  }
})

test('a map turned a quarter lights its reliefs from the side its texels face, not the geometry’s', () => {
  // A floor, u along x and v along y, its tangents stored as glTF stores them (bitangent along −v);
  // the map turned a quarter: its u runs along −y. A texel leaning toward its own +u leans the
  // normal toward −y; read in the untransformed frame it leaned toward +x.
  transform = turned(Math.PI / 2, 1, 1)
  const floor: Frame = { T: [1, 0, 0], B: [0, -1, 0] }
  const args = [
    [0, 0, 1],
    [1, 0, 0],
    [0, 1, 0],
    [1, 0],
    [0, 1],
  ] as [Vec3, Vec3, Vec3, V2, V2]
  for (const [stored, frame] of [
    [true, floor],
    [false, floor],
  ] as const) {
    const f = dataMapFrame(TURNED, true, ...args, frame, stored)
    const bent = bendNormal([0, 0, 1], f.T, f.B, 1, [0.6, 0, 0.8])
    bent.forEach((x, i) =>
      assert.ok(Math.abs(x - [0, -0.6, 0.8][i]!) < 1e-12, `stored ${stored}: ${bent}`),
    )
  }
})

test('a map read untransformed keeps its frame, bit for bit: no slot flag, or no filter rule', () => {
  const random = mulberry32(3)
  const { N, e1, e2, d1, d2 } = triangle(random)
  transform = turned(1, 2, 3)
  const stored = storedFrame(e1, e2, d1, d2, -1)
  const rebuilt = dataMapFrame(0, true, N, e1, e2, d1, d2, stored, false)
  for (const [slot, sampled] of [
    [0, true],
    [TURNED, false],
  ] as const) {
    assert.deepEqual(dataMapFrame(slot, sampled, N, e1, e2, d1, d2, stored, true), stored)
    assert.deepEqual(dataMapFrame(slot, sampled, N, e1, e2, d1, d2, stored, false), rebuilt)
  }
  // The untransformed rebuilt frame is the triangle's own cotangent frame.
  close(rebuilt, cotangent(N, e1, e2, d1, d2), 'rebuilt')
})
