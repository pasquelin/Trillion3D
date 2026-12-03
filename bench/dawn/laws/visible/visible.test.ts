// The visible law's pure parts (#1618): the identifiers' colours and their read, the generated
// scenes, and the brute-force reference and judge the GPU run holds the engine's image to.
import test from 'node:test'
import assert from 'node:assert/strict'
import { boxMesh, visibleScene, type SceneBox } from './scene.ts'
import { MOST_OBJECTS, TRANSFERS, idColor, idLinear, idOf, srgbEncode } from './palette.ts'
import { LEAST_PIXELS, judgeImages, referenceIds, type RefView } from './reference.ts'

test('every identifier reads back from its colour through either transfer, a blended edge names none', () => {
  for (const transfer of TRANSFERS) {
    for (let id = 1; id <= MOST_OBJECTS; id++) {
      const [r, g, b] = idColor(id, transfer).map(Math.round)
      assert.equal(idOf(r, g, b, transfer), id, transfer)
    }
    // Halfway between two levels: an antialiased edge between two objects.
    const [a, b] = [idColor(1, transfer), idColor(2, transfer)]
    assert.equal(idOf((a[0] + b[0]) / 2, a[1], a[2], transfer), 0, transfer)
    assert.equal(idOf(0, 0, 0, transfer), 0, 'the background')
  }
})

test('a vertex colour encoded for the display with the sRGB curve reads back as its object', () => {
  // What the engine shows of a linear vertex colour with no display curve: the sRGB curve of it,
  // rounded to 8 bits, a step of dither either way.
  for (let id = 1; id <= MOST_OBJECTS; id++) {
    const shown = idLinear(id).map((v) => Math.round(255 * srgbEncode(v)))
    for (const dither of [-1, 0, 1]) {
      const [r, g, b] = shown.map((c) => Math.min(255, Math.max(0, c + dither)))
      assert.equal(idOf(r, g, b, 'srgb'), id, `${id} dithered ${dither}`)
    }
  }
  // The levels are those the palette says: 0, 124, 170, 203, 231, 255.
  assert.deepEqual(
    [0, 0.2, 0.4, 0.6, 0.8, 1].map((v) => Math.round(255 * srgbEncode(v))),
    [0, 124, 170, 203, 231, 255],
  )
})

test('a seed makes the same scene, its footbridges seven meshes of one material', () => {
  const { boxes, late } = visibleScene(7)
  assert.deepEqual(visibleScene(7), { boxes, late })
  const all = [...boxes, ...late]
  assert.deepEqual(
    all.map(({ id }) => id),
    all.map((_, k) => k + 1),
    'identifiers 1 up, each once',
  )
  assert.ok(all.length <= MOST_OBJECTS)
  const bridge = boxes.filter(({ kind }) => kind === 'plank' || kind === 'rail')
  assert.equal(bridge.length, 14, 'two footbridges of five planks and two rails')
  assert.equal(new Set(bridge.map(({ material }) => material)).size, 1)
})

test('a box mesh holds six faces wound outward about its centre', () => {
  const box: SceneBox = { id: 3, min: [1, 2, 3], max: [3, 5, 4], material: 0, kind: 'row' }
  const { positions, normals, indices } = boxMesh(box)
  assert.equal(positions.length, 24 * 3)
  assert.equal(indices.length, 36)
  for (let t = 0; t < indices.length; t += 3) {
    const [p, q, r] = [0, 1, 2].map((k) =>
      positions.slice(indices[t + k] * 3, indices[t + k] * 3 + 3),
    )
    const u = q.map((v, k) => v - p[k]),
      v = r.map((x, k) => x - p[k])
    const cross = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const n = normals.slice(indices[t] * 3, indices[t] * 3 + 3)
    assert.ok(cross[0] * n[0] + cross[1] * n[1] + cross[2] * n[2] > 0, `triangle ${t / 3} outward`)
  }
})

/** A view down +z from the origin, 64 × 64. */
const VIEW: RefView = { eye: [0, 0, 0], look: [0, 0, 1], fov: 60, near: 0.1, width: 64, height: 64 }
const box = (id: number, min: SceneBox['min'], max: SceneBox['max']): SceneBox => ({
  id,
  min,
  max,
  material: 0,
  kind: 'row',
})

test('the reference draws every box whole, the nearest at each pixel, behind the eye none', () => {
  const ids = referenceIds(
    [
      box(1, [-1, -1, 9], [1, 1, 10]),
      box(2, [-0.25, -0.25, 4], [0.25, 0.25, 5]),
      box(3, [-1, -1, -5], [1, 1, -4]),
      // Across the near plane, at the image's left edge.
      box(4, [-3, -0.1, -1], [-0.5, 0.1, 3]),
    ],
    VIEW,
  )
  const at = (x: number, y: number) => ids[y * 64 + x]
  assert.equal(at(32, 32), 2, 'the nearer box in front')
  assert.equal(at(32, 27), 1, 'the farther box around it')
  assert.ok(!ids.includes(3), 'nothing behind the eye')
  assert.ok(ids.includes(4), 'a box through the near plane is drawn')
})

test('an object the reference shows on 16 pixels and the engine on none is missing', () => {
  const reference = new Uint16Array(64)
  reference.fill(1, 0, LEAST_PIXELS)
  reference.fill(2, LEAST_PIXELS, LEAST_PIXELS + LEAST_PIXELS - 1)
  const drawn = new Uint16Array(64)
  assert.deepEqual(judgeImages(reference, drawn).missing, [{ id: 1, pixels: LEAST_PIXELS }])
  // Drawn on a single pixel, it is there: the law asks for no exact shape.
  drawn[3] = 1
  const held = judgeImages(reference, drawn)
  assert.deepEqual(held.missing, [])
  assert.equal(held.agreement, 1 / (2 * LEAST_PIXELS - 1))
})
