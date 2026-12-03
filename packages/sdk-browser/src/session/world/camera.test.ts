import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { drawnView, perspectiveSlope } from '../../../../math/src/projection/camera.ts'
import { screenWorldLength } from '../../camera/controls/math.ts'
import { hostFramingCamera } from '../../scene/host/scan/graphObjects.ts'
import { followPageCamera } from './camera.ts'
import { canvasRay } from './raycast.ts'

const box = { left: -1, right: 3, top: 3, bottom: -1 }
const drawn = (camera: Camera, width: number, height: number) => {
  const session = hostFramingCamera(50, 1, 0.1, 100)
  followPageCamera(
    () => camera,
    { width, height } as HTMLCanvasElement,
    () => undefined,
  )(session)
  // The box is handed on as declared and fitted where a projection is composed.
  const [x, y, w, h] = drawnView(session.orthographic!, session.aspect, 1)
  return { left: x - w, right: x + w, top: y + h, bottom: y - h }
}

test('the main view over a rectangle of its canvas draws its camera at the rectangle’s shape', () => {
  const session = hostFramingCamera(50, 1, 0.1, 100)
  const canvas = {
    width: 800,
    height: 400,
    clientWidth: 400,
    clientHeight: 200,
  } as HTMLCanvasElement
  const left = { x: 0, y: 0, width: 100, height: 200 }
  followPageCamera(
    () => new Camera('perspective'),
    canvas,
    () => left,
  )(session)
  assert.equal(session.aspect, 0.5)
})

test('an orthographic camera fitted to the aspect keeps its height and centre at any canvas shape', () => {
  const camera = new Camera('orthographic', { ...box, fitAspect: true })
  assert.deepEqual(drawn(camera, 800, 400), { left: -3, right: 5, top: 3, bottom: -1 })
  assert.deepEqual(drawn(camera, 400, 800), { left: 0, right: 2, top: 3, bottom: -1 })
  assert.equal(camera.clone().fitAspect, true, 'a clone keeps the fit')
})

test('an orthographic camera fits its box to the picture unless it opts out', () => {
  assert.deepEqual(drawn(new Camera('orthographic', box), 800, 400), {
    left: -3,
    right: 5,
    top: 3,
    bottom: -1,
  })
  assert.deepEqual(drawn(new Camera('orthographic', { ...box, fitAspect: false }), 800, 400), box)
})

test('a fitted orthographic camera aims a canvas point where its fitted box draws it', () => {
  const camera = new Camera('orthographic', { ...box, fitAspect: true })
  const canvas = { clientWidth: 400, clientHeight: 200, width: 800, height: 400 }
  const edge = canvasRay(camera, canvas as HTMLCanvasElement, { x: 400, y: 100 })
  assert.deepEqual([edge.origin.x, edge.origin.y], [5, 1], 'the right edge of the 2 : 1 box')
})

test('an overscan widens what the camera draws by its share on each side: the engine’s frustum, the matrix, the rays and a pan', () => {
  const camera = new Camera('perspective', { fov: 60, zoom: 2 })
  const tight = camera.projectionMatrix.elements[5]!
  camera.overscan = 0.5
  const session = hostFramingCamera(50, 1, 0.1, 100)
  followPageCamera(
    () => camera,
    { width: 800, height: 400 } as HTMLCanvasElement,
    () => undefined,
  )(session)
  assert.equal(session.zoom, 2 / 1.5, 'the engine draws the camera’s frustum widened')
  assert.ok(
    Math.abs(camera.projectionMatrix.elements[5]! - tight / 1.5) < 1e-12,
    'the matrix a write recomposed',
  )
  const slope = perspectiveSlope(60, 2)
  const edge = camera.rayThrough(0, 1, 2).direction
  assert.ok(Math.abs(edge.y / -edge.z - slope * 1.5) < 1e-12, 'the top ray half again as steep')
  const lens = { fov: 60, zoom: 2 }
  const pan = screenWorldLength(camera, 10, 0.1)
  assert.ok(
    Math.abs(pan - screenWorldLength(lens, 10, 0.1) * 1.5) < 1e-12,
    'a pixel spans half again as much',
  )
  camera.overscan = 3
  assert.ok(
    Math.abs(
      camera.rayThrough(0, 1, 2).direction.y / -camera.rayThrough(0, 1, 2).direction.z - slope * 2,
    ) < 1e-12,
    'at most twice',
  )
  const flat = new Camera('orthographic', { ...box, overscan: 1, fitAspect: false })
  const corner = flat.rayThrough(1, 1, 1).origin
  assert.deepEqual([corner.x, corner.y], [5, 5], 'a box twice as wide about its centre')
})
