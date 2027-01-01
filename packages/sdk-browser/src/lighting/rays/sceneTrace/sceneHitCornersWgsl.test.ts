// The surface a hit has between its triangle's corners, run from the shipped text: the interpolated coordinate, normal and colour.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat3 } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { sceneHitCornersWgsl } from './sceneHitCornersWgsl.ts'
import {
  RAY_TRACING_FLAG_ATTRIBUTES,
  RAY_TRACING_FLAG_NORMALS,
} from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'

type Corner = [number, number, number, number]
interface Surface {
  uv: [number, number]
  normal: [number, number, number]
  colour: [number, number, number, number]
}

const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0]
const corner = (u: number, v: number, normal: number, colour: number): Corner => [
  bits(u),
  bits(v),
  normal,
  colour,
]
const packColour = (r: number, g: number, b: number, a: number) =>
  (r | (g << 8) | (b << 16) | (a << 24)) >>> 0

const run = (corners: Corner[]) =>
  shaderRun<{
    stCornerSurface: (triangle: number, bary: [number, number], normalled: boolean) => Surface
  }>(sceneHitCornersWgsl({ group: 1, first: 0 }, { posed: true }), ['stCornerSurface'], {
    stTable: corners.flat(),
    stParams: { cornerWord: 0 },
    unpack4x8unorm: (w: number) => [0, 8, 16, 24].map((s) => ((w >>> s) & 255) / 255),
  })

test('the coordinate and the colour are interpolated by the weights', () => {
  const white = packColour(255, 255, 255, 255)
  const corners = [
    corner(0, 0, 0, white),
    corner(2, 0, 0, white),
    corner(0, 4, 0, packColour(0, 0, 0, 255)),
  ]
  const s = run(corners).stCornerSurface(0, [0.25, 0.5], false)
  assert.deepEqual(s.uv, [0.5, 2])
  assert.ok(Math.abs(s.colour[0] - 0.5) < 1e-6)
  assert.deepEqual(
    s.normal,
    [0, 0, 0],
    'corners without a normal (the record not flagged) give none',
  )
})

test('a triangle past the first is read at its own corners', () => {
  const white = packColour(255, 255, 255, 255)
  const corners = [
    corner(0, 0, 0, white),
    corner(2, 0, 0, white),
    corner(0, 4, 0, white),
    corner(9, 9, 0, white),
    corner(9, 9, 0, white),
    corner(9, 9, 0, white),
  ]
  const surface = run(corners)
  assert.deepEqual(surface.stCornerSurface(0, [0.25, 0.5], false).uv, [0.5, 2])
  assert.deepEqual(surface.stCornerSurface(1, [0.25, 0.5], false).uv, [9, 9])
})

test('the normal is the unit vector of the corners’ octahedral codes', () => {
  // The code zero is the pole, a +z normal like any other.
  const n = corner(0, 0, 0, 0)
  const s = run([n, n, n]).stCornerSurface(0, [0.3, 0.3], true)
  assert.ok(Math.abs(Math.hypot(...s.normal) - 1) < 1e-5)
  assert.ok(s.normal[2] > 0.999)
})

test('the surface reads the record’s attribute and normal flags from the triangle', () => {
  const text = wgslSource(sceneHitCornersWgsl({ group: 1, first: 0 }, { posed: true }))
  assert.match(text, new RegExp(`\\(flags&${RAY_TRACING_FLAG_ATTRIBUTES}u\\)!=0u`))
  assert.match(text, new RegExp(`\\(flags&${RAY_TRACING_FLAG_NORMALS}u\\)!=0u`))
  assert.match(text, /fn stHitSurface\(hit:StHit\)->StHitSurface\{/)
  assert.match(text, /stCornerSurface\(hit\.triangle,hit\.bary,/)
})

// Review round 2, #11 (#1867): a hit the trace met on a placement its pose moves is a run-time record's, which carries no corner
// attribute (`withRuntimeTrees` clears them): its surface is the geometry's where the pose put it — the normal the trace took of the
// posed triangle (`StHit.normal`, `faceNormal` of `stTrianglePoints`), its edges the posed triangle's —, never a rest normal beside a
// posed point. Mutant, red: the edges or the normal read off the rest triangle.
test('a posed hit is shaded by its posed triangle: its normal the trace took, its edges where the pose put it', () => {
  const posed = { a: [0, 0, 0], b: [2, 0, 0], c: [0, 0, 3] }
  let asked: unknown
  const { stHitSurface } = shaderRun<{
    stHitSurface: (hit: object) => {
      normal: number[]
      edge1: number[]
      edge2: number[]
      attributed: boolean
    }
  }>(sceneHitCornersWgsl({ group: 1, first: 0 }, { posed: true }), ['stHitSurface'], {
    // One record, no attribute: a run-time record's flags.
    stTable: new Array<number>(16).fill(0),
    stParams: { cornerWord: 0 },
    stDeformOf: (placement: number, record: number) => (asked = { placement, record }),
    stTrianglePoints: () => posed,
    worldsLinear: () =>
      new Mat3([
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ]),
  })
  const hit = { record: 0, triangle: 0, placement: 4, normal: [0, -1, 0], bary: [0, 0] }
  const surface = stHitSurface(hit)
  assert.equal(surface.attributed, false)
  assert.deepEqual(surface.normal, [0, -1, 0], 'the posed triangle’s normal the trace took')
  assert.deepEqual(
    [surface.edge1, surface.edge2],
    [
      [2, 0, 0],
      [0, 0, 3],
    ],
    'its posed edges',
  )
  assert.deepEqual(asked, { placement: 4, record: 0 }, 'the pose of the placement met')
})
