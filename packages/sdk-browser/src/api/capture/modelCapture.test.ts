// An image of a model alone, taken in its world without changing its view (`capture.model`, the
// reference's thumbnail of a mesh): a camera of its own frames the sphere of the model's box as the
// reference frames a thumbnail — a field of 30°, the sphere 1.15 times as wide filling the narrower
// side —, from the reference's orbit or along a direction asked, showing the model alone; the
// world's own camera untouched; the image top row first.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Box3 } from '../../../../sdk-core/src/world/math/box3.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { MeasuredWorld } from '../../session/explorer.ts'
import { Scene } from '../../session/world/scene.ts'
import { awaitViewPages, registerWorld } from '../../session/world/session.ts'
import { runtimeOf, sessionStandIn, type Open } from '../../session/world/runtime.fixture.ts'
import { framingCamera } from './modelCapture.ts'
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

test('the camera frames the sphere of the box as the reference frames a thumbnail, the model alone', () => {
  const model = boxed(10, 2)
  const camera = framingCamera(model, 1, [0, 0, -1])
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
  const tall = poseOf(framingCamera(model, 0.5, [0, 0, -1])).eye[2]
  assert.ok(tall > distance)
  const halfWidth = Math.atan(Math.tan((15 * Math.PI) / 180) * 0.5)
  assert.ok(Math.abs(tall - (1.15 * radius) / Math.sin(halfWidth)) < 1e-9)
})

test('the planes hold the whole sphere, whatever the model’s size', () => {
  for (const scale of [0.001, 1, 500, 50_000]) {
    const camera = framingCamera(boxed(0, scale), 1, [0, 0, -1])
    const radius = 1.15 * scale * Math.sqrt(3),
      distance = poseOf(camera).eye[2]!
    assert.ok(camera.far >= distance + radius, `far ${camera.far} at ${scale}`)
    assert.ok(
      camera.near > 0 && camera.near <= distance - radius,
      `near ${camera.near} at ${scale}`,
    )
  }
})

test('by default it looks from the reference orbit: from above and from the side of the front', () => {
  const { looks } = poseOf(framingCamera(boxed(), 1))
  const pitch = (11.25 * Math.PI) / 180,
    side = (22.5 * Math.PI) / 180
  assert.ok(
    near(looks, [
      -Math.cos(pitch) * Math.sin(side),
      -Math.sin(pitch),
      -Math.cos(pitch) * Math.cos(side),
    ]),
  )
  assert.throws(() => framingCamera(boxed(), 1, [0, 0, 0]), { code: 'INVALID_CAPTURE' })
  const empty = Object.assign(new Object3D(), { bounds: new Box3() })
  assert.throws(() => framingCamera(empty, 1), { code: 'INVALID_CAPTURE' })
})

test('capture.model draws its camera aside, the world’s own untouched, the image top row first', async () => {
  const { session } = sessionStandIn()
  const asked: { camera: Camera; size: { width: number; height: number } }[] = []
  Object.assign(session, {
    awaitPages: async () => {},
    engine: {
      captureColorView: async (camera: Camera, size: { width: number; height: number }) => (
        asked.push({ camera, size }),
        Uint8Array.from({ length: size.width * size.height * 4 }, (_, i) =>
          i < size.width * 4 ? 1 : 2,
        )
      ),
    },
  })
  const open = (async () => session) as unknown as Open
  const scene = new Scene()
  const runtime = runtimeOf(scene, Promise.resolve(), () => {}, open)
  const view = () => runtime.explorer as MeasuredWorld | null
  const world = { render: () => void runtime.render() }
  registerWorld(
    world,
    { session: view, last: () => null, awaitPages: () => awaitViewPages(runtime, view) },
    { particles: [] },
  )
  const model = boxed() as unknown as LoadedModel
  const { width, height, data } = await capture.model(world, model, { width: 4, height: 2 })
  assert.deepEqual([width, height, data.length], [4, 2, 32])
  assert.deepEqual([data[0], data.at(-1)], [2, 1], 'the top row first')
  assert.deepEqual(asked[0]!.size, { width: 4, height: 2 })
  assert.deepEqual(asked[0]!.camera.showOnly, [model])
  assert.equal(asked[0]!.camera.aspect, 2)
  runtime.dispose()
})
