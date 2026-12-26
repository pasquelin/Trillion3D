// A uniform probe stays on the surface it stood on at rest (#1598, `spStayingPixel`, `placeWgsl.ts`, run in JavaScript by `shaderRun`). The
// image is drawn at a sub-pixel jitter that turns every image: a pixel at a silhouette shows the near face one image and the wall behind
// the next. The probe on such a pixel took each in turn, so its history was lost and the pixels round it took or lost a corner on their
// plane every other image: the indirect light of a tile's patch stepped at rest. Now the probe keeps the surface of its last record while
// that surface is seen at its pixel or beside it (the first of the eight in a fixed order), whichever surface it first stood on — the wall
// seen just past an edge-on face lies on the face's plane but far from its points, and is told from it. With no history, or where the
// surface left the eight, it takes its own pixel's, as before. The adaptive placement reads the probe at the pixel it was written at.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Vec3 } from '../../../../../math/src/vector/vectorTuple.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { adaptiveShader, placeShader } from './placeWgsl.ts'
import { VIEW_PROBE_FLAGS as F } from '../../../lighting/bounce/screen/viewProbeLayout.ts'

const PLACE = placeShader([4, 2])
/** The uniform probe's own pixel, on the silhouette between the pillar's narrow face (x up to 19) and the wall (x from 21). */
const OWN = [20, 5]
/** The jitter's phases in a cycle, in this test: its first phase on every image a whole number of them. */
const JITTER_CYCLE = 8
const FACE: Vec3 = [1, 0, 0]
const WALL: Vec3 = [0, 0, -1]

/** The surface at `pix` on image `image`: the face at depth 2.5 and up, seen edge-on (its plane x = -0.4); the wall at depth 8.5, the
 *  point just past the silhouette on the face's plane; column 20 shows the face on the images of one parity, the wall on the other's. */
function surfaceOf(pix: number[], image: number) {
  const [x, y] = pix as [number, number]
  const face = x < 20 || (x === 20 && image % 2 === 0)
  const P: Vec3 = face
    ? [-0.4, y * 0.01, 2.5 + (20 - x) * 0.01]
    : [-0.4 + (x - 20) * 0.001, y * 0.02, 8.5]
  return { lit: true, P, N: face ? FACE : WALL, z: 0, hair: false, foliage: false, backface: false }
}

/** The probe's records over `images` images from image `first`, each image's placement reading the last one's record, the history read
 *  where `temporal`, the jitter at its first phase on the images a whole number of its cycles (`SP_FLAG_CANONICAL_JITTER`): the normal of
 *  the surface it stood on and its pixel, each image. */
function stays(images: number, first: number, temporal = true) {
  let kept = [0, 0, 0, -1]
  const records: { N: Vec3; pixel: number[] }[] = []
  const historyInfo = {}
  for (let image = first; image < first + images; image++) {
    const { spStayingPixel } = shaderRun<{ spStayingPixel: (tile: number[]) => number[] }>(
      PLACE,
      ['spStayingPixel'],
      {
        sp: { size: [64, 32, 16, 0], mode: [0, 0, 0, 0], grid: [4, 2, 2, 0] },
        historyInfo,
        // The history read where `temporal`; the jitter's first phase on every image a whole number of its cycles of eight phases.
        spFlag: (bit: number) =>
          bit === F.canonicalJitter ? image % JITTER_CYCLE === 0 : temporal,
        spUniformPixel: () => OWN,
        spSurfaceAt: (pix: number[]) => surfaceOf(pix, image),
        spDepthOf: (P: Vec3) => P[2],
        textureLoad: (texture: unknown) => (assert.equal(texture, historyInfo), kept),
      },
    )
    const pixel = spStayingPixel([1, 0])
    const s = surfaceOf(pixel, image)
    records.push({ N: s.N, pixel })
    kept = [...s.P, s.P[2]]
  }
  return records
}

test('at rest a uniform probe on a silhouette stays on the surface it first stood on within a cycle of the noise, whatever the jitter shows at its pixel', () => {
  for (const [first, surface] of [
    [0, FACE],
    [1, WALL],
  ] as const) {
    const records = stays(7, first)
    assert.ok(
      records.every((r) => r.N === surface),
      `from image ${first}: ${records.map((r) => (r.N === FACE ? 'face' : 'wall'))}`,
    )
    // Its own pixel where that pixel shows its surface, the first beside it in the fixed order that does where it does not.
    assert.deepEqual(records[0]!.pixel, OWN)
    assert.deepEqual(records[1]!.pixel, surface === FACE ? [19, 4] : [21, 4])
    assert.deepEqual(records[2]!.pixel, OWN)
  }
})

// A world that reached a still view by another history held its probes on the surfaces that history left them on: on a silhouette, the
// wall a probe stood on while the view moved, where a world that always stood there holds the face — a few pixels of other light at
// rest, for ever (the ghost proof of the indirect light, #1598). At the jitter's first phase (the temporal pass's `sample` zero, the one a
// still view is held on) the probe takes its own pixel's surface, the jitter there the same in both worlds.
test('two histories that reached one still view place a probe alike from the jitter’s first phase on', () => {
  const surfaces = (first: number) =>
    stays(16 - first, first)
      .slice(8 - first)
      .map((r) => (r.N === FACE ? 'face' : 'wall'))
  assert.deepEqual(surfaces(1), surfaces(0))
  assert.deepEqual(surfaces(1), new Array(8).fill('face'))
})

test('at rest a probe stands on one surface from one image to the next, canonical phases included, whatever the jitter shows', () => {
  // Three cycles of the noise from the wall it first stood on: the face from the first canonical phase on, every image.
  const surfaces = stays(25, 1).map((r) => (r.N === FACE ? 'face' : 'wall'))
  assert.deepEqual(surfaces.slice(0, 7), new Array(7).fill('wall'))
  assert.deepEqual(surfaces.slice(7), new Array(18).fill('face'))
})

test('with no history, or where its surface left the pixels beside it, a probe takes its own pixel’s surface, as before', () => {
  const plain = stays(6, 0, false)
  assert.deepEqual(
    plain.map((r) => (r.N === FACE ? 'face' : 'wall')),
    ['face', 'wall', 'face', 'wall', 'face', 'wall'],
  )
  assert.ok(plain.every((r) => r.pixel[0] === OWN[0] && r.pixel[1] === OWN[1]))
  // A record a metre off: no pixel beside it holds it.
  const { spStayingPixel } = shaderRun<{ spStayingPixel: (tile: number[]) => number[] }>(
    PLACE,
    ['spStayingPixel'],
    {
      sp: { size: [64, 32, 16, 0], mode: [0, 0, 0, 0], grid: [4, 2, 2, 0] },
      historyInfo: {},
      spFlag: () => true,
      spUniformPixel: () => OWN,
      spSurfaceAt: (pix: number[]) => surfaceOf(pix, 1),
      spDepthOf: (P: Vec3) => P[2],
      textureLoad: () => [-0.4, 0.05, 3.5, 3.5],
    },
  )
  assert.deepEqual(spStayingPixel([1, 0]), OWN)
})

test('the adaptive placement reads a uniform probe at the pixel its placement wrote, and the placement writes the staying pixel', () => {
  const asked: number[][] = []
  const { spCornerProbe } = shaderRun<{ spCornerProbe: (tile: number[]) => { P: Vec3 } }>(
    PLACE,
    ['spCornerProbe'],
    {
      sp: { size: [64, 32, 16, 0], mode: [0, 0, 0, 0], grid: [4, 2, 2, 0] },
      pixels: [0, 0, 0, 0, 0, 19 | (4 << 16)],
      spSurfaceAt: (pix: number[]) => (asked.push([...pix]), surfaceOf(pix, 1)),
      spDepthOf: (P: Vec3) => P[2],
    },
  )
  spCornerProbe([1, 1])
  assert.deepEqual(asked, [[19, 4]])
  assert.match(PLACE, /spWriteProbe\(spIndexOf\(id\.xy\),spStayingPixel\(id\.xy\)\);/)
  // The adaptive placement's own program reads the uniform probe where its placement wrote it.
  assert.match(
    adaptiveShader([4, 2]),
    /if\(!spSampleSees\(pix,s,spPlacedPixel\(tile\),spCornerProbe\(tile\)\.P\)\)\{/,
  )
})
