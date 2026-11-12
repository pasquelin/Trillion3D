// An image of a model alone, taken in its world without changing its view (`capture.model`, the
// reference's thumbnail of a mesh): a camera of its own frames the sphere of the model's box as the
// reference frames a thumbnail — a field of 30°, the sphere 1.15 times as wide whole in the narrower
// side, by the one framing of a sphere (`framingFromBounds`), its planes about it at any size —,
// from the reference's orbit or along a direction asked, of any length, showing the model alone —
// each read through `capture.model`, the one way to its camera —; drawn by the session's capture of
// a view aside, the world's own camera untouched; the image top row first; the camera framed at the
// pose the model is drawn at, once the world drew what it will; a direction or a size it cannot take
// refused by name at once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Box3 } from '../../../../sdk-core/src/world/math/box3.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { sessionStandIn, type Open } from '../../session/world/runtime.fixture.ts'
import { captureWorld } from './captureWorld.fixture.ts'
import type { ModelCaptureOptions } from './modelCapture.ts'
import { capture } from './index.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'

/** A model of the box from (-1, 0, -1) to (1, 2, 1) at `x` along the world's x, `scale` times. */
function boxed(x = 0, scale = 1) {
  const model = Object.assign(new Object3D(), {
    bounds: new Box3(new Vector3(-1, 0, -1), new Vector3(1, 2, 1)),
  })
  model.position.set(x, 0, 0)
  model.scale.setScalar(scale)
  model.updateMatrixWorld(true)
  return model
}

/** Where `camera` stands and the way it looks. */
const poseOf = (camera: Camera) => {
  const m = camera.matrixWorld.elements
  return { eye: [m[12], m[13], m[14]], looks: [-m[8], -m[9], -m[10]] }
}
const near = (a: readonly number[], b: readonly number[]) =>
  a.every((x, k) => Math.abs(x - b[k]) < 1e-9)

/** The camera `capture.model` takes `model`'s image by, asked `options`, in a world of its own. */
async function framed(model: Object3D, options: ModelCaptureOptions) {
  const { world, asked, dispose } = capturing()
  try {
    await capture.model(world, model as unknown as LoadedModel, options)
    return asked[0]!
  } finally {
    dispose()
  }
}

/** Along −z, three times a unit: a direction need not be unit. */
const ALONG = { x: 0, y: 0, z: -3 }

test('the camera frames the sphere of the box as the reference frames a thumbnail, the model alone', async () => {
  const model = boxed(10, 2)
  const camera = await framed(model, { width: 2, height: 2, direction: ALONG })
  // The sphere: centred 2 up, its radius the box's half diagonal at twice its size, √3 · 2; 1.15
  // times as wide, whole in the field: its silhouette touches the field's side.
  const radius = 2 * Math.sqrt(3)
  const distance = (1.15 * radius) / Math.sin((15 * Math.PI) / 180)
  const { eye, looks } = poseOf(camera)
  assert.ok(near(eye, [10, 2, distance]), `${eye}`)
  assert.ok(near(looks, [0, 0, -1]))
  assert.equal(camera.fov, 30)
  assert.deepEqual(camera.showOnly, [model], 'the model alone')
  // A tall image frames the sphere by its width: farther, by the narrower half angle.
  const tall = poseOf(await framed(model, { width: 1, height: 2, direction: ALONG })).eye[2]
  assert.ok(tall > distance)
  const halfWidth = Math.atan(Math.tan((15 * Math.PI) / 180) * 0.5)
  assert.ok(Math.abs(tall - (1.15 * radius) / Math.sin(halfWidth)) < 1e-9)
})

test('the planes hold the whole sphere, whatever the model’s size', async () => {
  for (const scale of [0.001, 1, 500, 50_000]) {
    const camera = await framed(boxed(0, scale), { width: 2, direction: ALONG })
    const radius = 1.15 * scale * Math.sqrt(3),
      distance = poseOf(camera).eye[2]!
    assert.ok(camera.far >= distance + radius, `far ${camera.far} at ${scale}`)
    assert.ok(
      camera.near > 0 && camera.near <= distance - radius,
      `near ${camera.near} at ${scale}`,
    )
  }
})

test('by default it looks from the reference orbit: from above and from the side of the front', async () => {
  const { looks } = poseOf(await framed(boxed(), { width: 2 }))
  const pitch = (11.25 * Math.PI) / 180,
    side = (22.5 * Math.PI) / 180
  assert.ok(
    near(looks, [
      -Math.cos(pitch) * Math.sin(side),
      -Math.sin(pitch),
      -Math.cos(pitch) * Math.cos(side),
    ]),
  )
  const empty = Object.assign(new Object3D(), { bounds: new Box3() })
  await assert.rejects(framed(empty, { width: 2 }), { code: 'INVALID_CAPTURE' })
})

test('capture.model draws its camera aside, the world’s own untouched, the image top row first', async () => {
  const { session } = sessionStandIn()
  const asked: { camera: Camera; size: { width: number; height: number } }[] = []
  Object.assign(session, {
    awaitPages: async () => {},
    // The session's capture of a view aside, with the camera of its own.
    captureView: async (width: number, height: number, camera: Camera) => (
      asked.push({ camera, size: { width, height } }),
      Uint8Array.from({ length: width * height * 4 }, (_, i) => (i < width * 4 ? 1 : 2))
    ),
  })
  const { world, dispose } = captureWorld((async () => session) as unknown as Open)
  // The world's own camera, its view: what it shows and where, read before and after.
  const own = new Camera('perspective', { fov: 50, aspect: 1.5 })
  own.set({ position: [3, 4, 5], target: [0, 0, 0] })
  own.updateMatrixWorld(true)
  Object.assign(world, { camera: own })
  const viewOf = () => ({
    ...{ world: [...own.matrixWorld.elements], fov: own.fov, aspect: own.aspect },
    ...{ showOnly: own.showOnly, hidden: [...(own.hidden ?? [])] },
  })
  const before = viewOf()
  const model = boxed() as unknown as LoadedModel
  const { width, height, data } = await capture.model(world, model, { width: 4, height: 2 })
  assert.deepEqual(viewOf(), before, 'the world’s camera and what it shows untouched')
  assert.notEqual(asked[0]!.camera, own, 'drawn by a camera of its own')
  assert.deepEqual([width, height, data.length], [4, 2, 32])
  assert.deepEqual([data[0], data.at(-1)], [2, 1], 'the top row first')
  assert.deepEqual(asked[0]!.size, { width: 4, height: 2 })
  assert.deepEqual(asked[0]!.camera.showOnly, [model])
  assert.equal(asked[0]!.camera.aspect, 2)
  dispose()
})

/** A world whose session's capture of a view aside records the camera it is given; `pages` runs
 *  while the world waits for what it will draw. */
function capturing(pages: () => void = () => {}) {
  const { session } = sessionStandIn()
  const asked: Camera[] = []
  Object.assign(session, {
    awaitPages: async () => pages(),
    captureView: async (width: number, height: number, camera: Camera) => (
      asked.push(camera),
      new Uint8Array(width * height * 4)
    ),
  })
  return { asked, ...captureWorld((async () => session) as unknown as Open) }
}

test('capture.model frames the model at the pose it is drawn at, once the world drew what it will', async () => {
  // A model whose box is still to come, moved while the world opens, its world not composed yet.
  const model = Object.assign(new Object3D(), { bounds: new Box3() })
  const { world, asked, dispose } = capturing(() => {
    model.bounds.set(new Vector3(-1, 0, -1), new Vector3(1, 2, 1))
    model.position.set(7, 0, 0)
  })
  const direction = { x: 0, y: 0, z: -1 }
  await capture.model(world, model as unknown as LoadedModel, { width: 2, height: 2, direction })
  const { eye } = poseOf(asked[0]!)
  assert.ok(near(eye.slice(0, 2), [7, 1]), `framed at its pose then: ${eye}`)
  dispose()
})

test('capture.model refuses a direction or a size it cannot take, by name, before anything is drawn', async () => {
  const { world, asked, dispose } = capturing()
  const model = boxed() as unknown as LoadedModel
  const refused = { code: 'INVALID_CAPTURE' }
  const directions = [
    { x: 0, y: 0, z: 0 },
    { x: NaN, y: 0, z: 1 },
    { x: Infinity, y: 0, z: 0 },
  ]
  for (const direction of directions)
    await assert.rejects(capture.model(world, model, { direction }), refused)
  for (const size of [{ width: 0 }, { width: -4 }, { width: 2.5 }, { width: 4, height: NaN }])
    await assert.rejects(capture.model(world, model, size), refused, JSON.stringify(size))
  await assert.rejects(capture.buffer(world, { width: 0, height: 4 }), refused)
  assert.equal(asked.length, 0, 'nothing drawn')
  dispose()
})
