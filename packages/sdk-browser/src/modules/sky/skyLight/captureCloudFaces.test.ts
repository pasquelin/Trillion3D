// The sky light's capture traces the clouds of the faces a frame draws in one dispatch
// (`CloudTraceKey.faces`), the shipped program run in JavaScript or read as text: a face's rays are
// those the program of one face traced through that face's own matrix, bit for bit; a thread
// writes its face's layer, the dispatch's first face past its third coordinate; and nothing the
// program reads of the air's frame or of the trace block turns with the face, so that one frame
// and one block serve every face of the dispatch.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { reachedFunctions } from '../../../materials/texture/shaderRule.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { airlessPlanet, FRAME_FLOATS, writeAirFrame } from '../../../lighting/atmosphere/frame.ts'
import { FRAME_LAYOUT } from '../../../lighting/atmosphere/frameLayout.ts'
import {
  captureCloudKey,
  cloudTraceKeyText,
  type CloudTraceKey,
} from '../clouds/traceExtraLayout.ts'
import { CLOUD_FACES_LAYOUT, writeCloudFaces } from '../clouds/traceLayout.ts'
import { cloudTraceProgram } from '../clouds/traceWgsl.ts'
import { KEY, QUALITY } from '../clouds/trace.fixture.ts'
import { faceCamera } from './faces.ts'
import { CUBE_FACES } from './layout.ts'

/** Where the capture stands, scene metres, and the side of a face's traced clouds. */
const EYE = [3, 1.7, -40] as const
const SIDE = 8

/** The capture's key, and the same program for one face, which it traced a face at a time. */
const FACES_KEY = captureCloudKey(QUALITY, false, false, { rayMarchVolumeShadow: true })
const ONE_FACE: CloudTraceKey = { ...FACES_KEY, faces: false }

/** Every key the capture traces with: the sun's opaque shadow, no air, the shade from a map. */
const CAPTURE_KEYS = [false, true].flatMap((shadowed) =>
  [false, true].flatMap((airless) =>
    [false, true].map((marched) =>
      captureCloudKey(QUALITY, shadowed, airless, { rayMarchVolumeShadow: marched }),
    ),
  ),
)

/** Face `face`'s inverse view-projection, as the faces' block and the old trace block held it. */
const inverseOf = (face: number) => new Mat(Array.from(faceCamera(face, EYE).inverseViewProj))

type Ray = { origin: number[]; dir: number[] }
type Rays = { cloudViewRay: (ndc: number[]) => Ray; cloudNdc: (p: number[]) => number[] }

const TRACED = { traced: [SIDE, SIDE, 0, 0], jitter: [0, 0, 0, 0] }
const FRAME = { frame: { eye: [...EYE, 1] } }

test('a face’s rays are those the program of one face traced through its matrix, bit for bit', () => {
  const faces = { inverseView: Array.from({ length: CUBE_FACES }, (_, f) => inverseOf(f)) }
  const texels = [
    [0, 0],
    [3, 5],
    [SIDE - 1, SIDE - 1],
  ]
  const forward: number[][] = []
  for (let face = 0; face < CUBE_FACES; face++) {
    const one = shaderRun<Rays>(cloudTraceProgram(ONE_FACE), ['cloudViewRay', 'cloudNdc'], {
      cloudTrace: { ...TRACED, inverseView: inverseOf(face) },
      ...FRAME,
    })
    const all = shaderRun<Rays>(cloudTraceProgram(FACES_KEY), ['cloudViewRay', 'cloudNdc'], {
      cloudTrace: TRACED,
      ...FRAME,
      cloudFaces: { ...faces, first: [0, 0, 0, 0] },
      cloudFace: face,
    })
    for (const p of texels) {
      const ray = all.cloudViewRay(all.cloudNdc(p))
      assert.deepEqual(ray, one.cloudViewRay(one.cloudNdc(p)), `face ${face}, texel ${p}`)
      assert.deepEqual(ray.origin, [...EYE], 'from the capture’s place')
    }
    forward.push(all.cloudViewRay([0, 0]).dir)
  }
  // The six faces look six ways: the face's matrix is the one read, not the first face's.
  assert.equal(new Set(forward.map((dir) => dir.map((x) => x.toFixed(6)).join())).size, CUBE_FACES)
})

test('a thread writes its face’s layer: the dispatch’s first face past its third coordinate', () => {
  const stored: unknown[] = []
  const { cloudTraceMain } = shaderRun<{ cloudTraceMain: (id: number[]) => void }>(
    cloudTraceProgram(FACES_KEY),
    ['cloudTraceMain'],
    {
      cloudTrace: { traced: [SIDE, SIDE, 0, 0], mapping: [1, 4, 0, 0] },
      cloudFaces: { first: [2, 0, 0, 0] },
      cloudFace: 0,
      cloudStart: () => {},
      cloudLampsStart: () => {},
      cloudRayTrace: () => ({ colour: [1, 2, 3, 4], depth: [5, 6, 7, 8], closest: 0 }),
      colourOut: {
        store: (coords: number[], layer: number, value: number[]) =>
          stored.push([coords, layer, value]),
      },
    },
  )
  cloudTraceMain([1, 2, 0])
  cloudTraceMain([3, 4, 1])
  cloudTraceMain([SIDE, 0, 1])
  assert.deepEqual(
    stored,
    [
      [[1, 2], 2, [1, 2, 3, 4]],
      [[3, 4], 3, [1, 2, 3, 4]],
    ],
    'faces 2 and 3 of a dispatch from face 2; a thread past the side writes nothing',
  )
})

/** The fields of the air's frame `writeAirFrame` writes apart for two faces of the capture. */
function turnedFields() {
  const frames = Array.from({ length: CUBE_FACES }, (_, face) => {
    const camera = faceCamera(face, EYE)
    return writeAirFrame(
      new Float32Array(FRAME_FLOATS),
      { eye: EYE, world: camera.world, perspective: 1 },
      airlessPlanet(6360),
      camera.viewProj,
      camera.inverseViewProj,
      SIDE,
      SIDE,
    )
  })
  const starts = Object.entries(FRAME_LAYOUT.at).sort(([, a], [, b]) => a - b)
  /** Whether a word of the field from `from` to `to` differs from the first face's. */
  const apart = (from: number, to: number) =>
    frames.some((words) => words.some((w, k) => k >= from && k < to && w !== frames[0][k]))
  return starts
    .filter(([, from], i) => apart(from, starts[i + 1]?.[1] ?? FRAME_LAYOUT.words))
    .map(([name]) => name)
}

test('the trace over the faces reads nothing of the frame a face turns, nor the trace block’s matrix', () => {
  const turned = turnedFields()
  assert.ok(turned.includes('viewProj') && turned.includes('inverseViewProj'), turned.join())
  for (const key of CAPTURE_KEYS) {
    const reached = reachedFunctions(cloudTraceProgram(key), ['cloudTraceMain'], {})
    const read = new Set([...reached.matchAll(/\bframe\.(\w+)/g)].map(([, field]) => field))
    const name = cloudTraceKeyText(key)
    assert.ok(read.has('eye') && read.has('camera'), `${name}: the frame is read`)
    for (const field of turned) assert.ok(!read.has(field), `${name}: frame.${field} turns`)
    assert.ok(reached.includes('cloudFaces.inverseView[cloudFace]'), `${name}: the face’s matrix`)
    assert.ok(!reached.includes('cloudTrace.inverseView'), `${name}: never the block’s`)
  }
})

test('the capture’s program is one of its own: a colour of a layer a face, no depth, and the faces’ block', () => {
  assert.ok(CAPTURE_KEYS.every((key) => key.faces === true))
  assert.notEqual(cloudTraceKeyText(FACES_KEY), cloudTraceKeyText(ONE_FACE))
  const code = cloudTraceProgram(FACES_KEY)
  assert.match(code, /var colourOut:texture_storage_2d_array<rgba16float,write>;/)
  assert.doesNotMatch(code, /depthOut/, 'the capture reads no depth: none written')
  assert.match(code, /@group\(1\) @binding\(15\) var<uniform> cloudFaces:CloudFaces;/)
  assert.match(code, /struct CloudFaces\{inverseView:array<mat4x4f,6>,first:vec4u,\}/)
  // The view's program: its block's matrix, its two-dimensional images, its depth, no faces.
  const view = cloudTraceProgram(KEY)
  assert.doesNotMatch(view, /cloudFaces|texture_storage_2d_array/)
  assert.match(view, /textureStore\(depthOut,id\.xy,traced\.depth\);\}/)
  assert.match(view, /fn cloudInverseView\(\)->mat4x4f\{return cloudTrace\.inverseView;\}/)
})

test('the faces’ block holds the dispatch’s first face and each of its faces’ matrices in its slot', () => {
  const out = new Float32Array(CLOUD_FACES_LAYOUT.words).fill(-1)
  const two = Array.from({ length: 16 }, (_, i) => 200 + i),
    three = Array.from({ length: 16 }, (_, i) => 300 + i)
  writeCloudFaces(out, 2, [two, three])
  const { at } = CLOUD_FACES_LAYOUT
  assert.equal(new Uint32Array(out.buffer)[at.first], 2)
  assert.deepEqual([...out.subarray(at.inverseView + 32, at.inverseView + 48)], two)
  assert.deepEqual([...out.subarray(at.inverseView + 48, at.inverseView + 64)], three)
  assert.ok(
    out.subarray(at.inverseView, at.inverseView + 32).every((x) => x === -1),
    'faces 0, 1',
  )
  assert.equal(CLOUD_FACES_LAYOUT.words, 16 * CUBE_FACES + 4)
})
