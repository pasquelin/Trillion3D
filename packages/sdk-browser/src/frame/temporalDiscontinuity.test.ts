import test from 'node:test'
import assert from 'node:assert/strict'
import { createFrameGateCore } from './gate/gateCore.ts'
import { createViewHold } from './view/viewRevision.ts'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { ViewCamera } from '../camera/world.ts'
import { Camera } from '../../../sdk-core/src/world/camera/camera.ts'
import { copyWorldCamera } from '../session/world/camera.ts'

const enter = (gate: ReturnType<typeof createFrameGateCore>, camera: ViewCamera) =>
  gate.enterFrame({}, camera, [640, 480], new Object3D(), [])

test('ordinary camera motion preserves history while an explicit cut invalidates it', () => {
  const gate = createFrameGateCore(1)
  const camera = G.perspectiveCamera() as ViewCamera
  enter(gate, camera)
  const first = gate.temporalRevision
  camera.position.x = 10
  enter(gate, camera)
  assert.equal(gate.temporalRevision, first)
  camera.temporalRevision = 1
  enter(gate, camera)
  assert.equal(gate.temporalRevision, first + 1)
  enter(gate, camera)
  assert.equal(gate.temporalRevision, first + 1)
  const replacement = camera.clone()
  replacement.temporalRevision = camera.temporalRevision
  enter(gate, replacement)
  assert.equal(gate.temporalRevision, first + 1, 'an identical wrapper is continuous')
  const elsewhere = camera.clone()
  elsewhere.position.z = 20
  enter(gate, elsewhere)
  assert.equal(gate.temporalRevision, first + 2)
})

test('each persistent view retains its own camera discontinuity revision', () => {
  const gate = createFrameGateCore(1)
  const a = G.perspectiveCamera() as ViewCamera
  const b = G.perspectiveCamera() as ViewCamera
  enter(gate, a)
  a.temporalRevision = 1
  enter(gate, a)
  const revision = gate.temporalRevision
  const main = gate.useViewHold(createViewHold(1, 1, 0))
  enter(gate, b)
  assert.equal(gate.temporalRevision, 1)
  gate.useViewHold(main)
  enter(gate, a)
  assert.equal(gate.temporalRevision, revision)
})

test('a projection switched on the page’s camera reaches the view, and cuts its history once', () => {
  const gate = createFrameGateCore(1)
  const page = new Camera('perspective', { top: 3, bottom: -3 }),
    drawn = new Camera('perspective') as ViewCamera
  const frame = () => (copyWorldCamera(page, drawn, 1.5), enter(gate, drawn))
  frame()
  frame()
  const first = gate.temporalRevision
  page.projection = 'orthographic'
  frame()
  assert.deepEqual([gate.cam.perspective, drawn.orthographic?.top], [0, 3], 'drawn orthographic')
  assert.equal(gate.temporalRevision, first + 1, 'its history cut')
  page.position.x = 2
  frame()
  frame()
  assert.equal(gate.temporalRevision, first + 1, 'kept from then on')
  page.projection = 'perspective'
  frame()
  assert.deepEqual([gate.cam.perspective, drawn.orthographic], [1, null])
  assert.equal(gate.temporalRevision, first + 2)
})

test('a camera put elsewhere by its pose alone cuts its view once; a turn past 75° too', () => {
  const gate = createFrameGateCore(1)
  const camera = G.perspectiveCamera() as ViewCamera
  enter(gate, camera)
  const first = gate.temporalRevision
  camera.position.z = -1
  enter(gate, camera)
  assert.equal(gate.temporalRevision, first, 'a step is motion')
  camera.position.set(-80, 6, -1795)
  enter(gate, camera)
  assert.equal(gate.temporalRevision, first + 1, 'a cut across the town')
  enter(gate, camera)
  assert.equal(gate.temporalRevision, first + 1, 'kept from then on')
  camera.rotation.y = Math.PI / 6
  enter(gate, camera)
  assert.equal(gate.temporalRevision, first + 1, 'a turn of 30° is motion')
  camera.rotation.y += Math.PI / 2
  enter(gate, camera)
  assert.equal(gate.temporalRevision, first + 2, 'a turn of 90° in one image is a cut')
})

test('a cut the camera asks at frame entry is a camera move, as its pose moving is', () => {
  const gate = createFrameGateCore(1)
  const camera = G.perspectiveCamera() as ViewCamera
  enter(gate, camera)
  gate.hold.drawn()
  camera.temporalRevision = 1
  enter(gate, camera)
  assert.equal(gate.hold.cameraMoving, true, 'the host cut its camera in place')
})
