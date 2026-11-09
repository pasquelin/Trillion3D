import assert from 'node:assert/strict'
import test from 'node:test'
import * as G from '../scene/host/graph/graph.fixture.ts'
import { createExplorerViewportApi, drawnAspect } from './viewportApi.ts'
import {
  askDrawingSize,
  drawingShown,
  drawingSize,
  drawingWithdrawn,
  presentDrawingSize,
} from '../gpu/core/drawingSize.ts'
import type { MeasuredWorldOptions } from '../session/options.ts'
import type { Engine } from '../session/engine/types.ts'
import type { ViewCamera } from '../camera/world.ts'

test('public resize sizes the page canvas the engine presents into, once it showed an image by its next image only', () => {
  const canvas = { width: 0, height: 0 } as HTMLCanvasElement
  const viewport: [number, number] = [0, 0]
  const camera = { aspect: 0, updateProjectionMatrix: () => {} }
  const api = createExplorerViewportApi({
    check: () => {},
    engine: {} as never,
    setCapturingSurface: () => {},
    camera: camera as never,
    canvas,
    viewport,
    options: { manifestUrl: '', pixelRatio: 1.5 },
  })
  api.resize(20, 10)
  assert.deepEqual(viewport, [30, 15])
  assert.deepEqual([canvas.width, canvas.height], [30, 15], 'no image yet: sized at once')
  // A presenter drew an image over it.
  presentDrawingSize(canvas, 30, 15)
  drawingShown(canvas)
  api.resize(40, 10)
  assert.deepEqual(viewport, [60, 15], 'the engine draws at the new size')
  assert.equal(camera.aspect, 4, 'the camera at its shape')
  assert.deepEqual([canvas.width, canvas.height], [30, 15], 'the image shown kept, never blanked')
  assert.equal(drawnAspect(canvas), 4)
  presentDrawingSize(canvas, 60, 15)
  assert.deepEqual([canvas.width, canvas.height], [60, 15], 'sized by the image drawn at it')
  drawingWithdrawn(canvas)
})

test('the main view over a rectangle of its canvas is drawn at its size and shape, and placed there', () => {
  const canvas = { width: 0, height: 0, clientWidth: 20, clientHeight: 10 } as HTMLCanvasElement
  const viewport: [number, number] = [0, 0]
  const camera = { aspect: 0, updateProjectionMatrix: () => {} }
  const placed: unknown[] = []
  const api = createExplorerViewportApi({
    check: () => {},
    engine: { placeMain: (rect: unknown) => placed.push(rect) } as never,
    setCapturingSurface: () => {},
    camera: camera as never,
    canvas,
    viewport,
    options: { manifestUrl: '', pixelRatio: 2 },
  })
  api.resize(20, 10)
  assert.deepEqual([viewport, placed.at(-1)], [[40, 20], undefined], 'the whole canvas')
  api.placeMain({ x: 10, y: 0, width: 10, height: 10 })
  assert.deepEqual(viewport, [20, 20], 'its rectangle’s pixels')
  assert.equal(camera.aspect, 1, 'its camera at the rectangle’s shape')
  assert.deepEqual(placed.at(-1), { x: 20, y: 0, width: 20, height: 20 }, 'presented there')
  Object.assign(canvas, { clientWidth: 40 })
  api.resize(40, 10)
  assert.deepEqual(viewport, [20, 20], 'a resized canvas keeps the rectangle')
  api.placeMain(undefined)
  assert.deepEqual([viewport, placed.at(-1), camera.aspect], [[80, 20], undefined, 4])
})

// THE CAPTURE VIEW IS AIMED AT A REAL HOST POINT.
//
// `captureSurfaceView` clones the live camera and aims it at the pose's target. A host's vector
// class tells its own vector from a triple of numbers by a flag of its own: handed a plain
// `{ x, y, z }` literal it reads the object as the first number and the other two as
// `undefined`, and the world matrix comes out `[NaN, NaN, NaN, 0]`. The existing capture tests
// call the backend directly and never go through this boundary, so the view is checked here,
// where it is built: its sixteen floats are finite and it looks at the target it was given.
test('captureSurfaceView hands the backend a finite view aimed at the pose target', async () => {
  const camera = G.perspectiveCamera(50, 1.5, 0.1, 100)
  camera.position.set(1, 2, 3)
  camera.updateMatrixWorld()
  let view: ViewCamera | undefined
  const backend = { id: 'webgpu-page-raster' } as Engine
  // What a real backend gives back needs a device; the view it was handed does not, so the
  // capture records it and stops there, and the boundary lowers its flag in its `finally`.
  backend.captureSurfaceView = async (given) => {
    view = given
    throw new Error('CAPTURE_STOPPED')
  }
  const api = createExplorerViewportApi({
    check: () => {},
    engine: backend,
    setCapturingSurface: () => {},
    camera,
    canvas: { width: 8, height: 8 } as HTMLCanvasElement,
    viewport: [8, 8],
    options: {} as MeasuredWorldOptions,
  })
  await assert.rejects(
    api.captureSurfaceView(
      { position: [4, 0, 0], target: [0, 0, 0], fov: 60, near: 0.5, far: 200 },
      { width: 4, height: 2 },
    ),
    /CAPTURE_STOPPED/,
  )
  assert.ok(view, 'the backend must have received a view')
  const elements = Array.from(view.matrixWorld.elements)
  assert.equal(elements.length, 16)
  assert.ok(
    elements.every((value) => Number.isFinite(value)),
    `the capture view must have a finite world matrix, got ${elements.join(', ')}`,
  )
  // Aimed at the origin from `+x`: a camera looks down its own `-z`, so the third column — the
  // axis pointing BACK from the target — is `+x`, and the fourth column is the eye.
  assert.ok(Math.abs(elements[8] - 1) < 1e-12, `looks at the target, got ${elements[8]}`)
  assert.deepEqual([elements[12], elements[13], elements[14]], [4, 0, 0])
})

test('a canvas whose image was withdrawn is sized at once again', () => {
  const canvas = { width: 8, height: 8 }
  drawingShown(canvas)
  askDrawingSize(canvas, 16, 8)
  assert.deepEqual([canvas.width, canvas.height], [8, 8], 'showing an image: only asked')
  drawingWithdrawn(canvas)
  assert.deepEqual([canvas.width, canvas.height], [16, 8], 'blank: it takes the size asked')
  askDrawingSize(canvas, 20, 10)
  assert.deepEqual([canvas.width, canvas.height], [20, 10])
  assert.deepEqual({ ...drawingSize(canvas) }, { width: 20, height: 10 })
  drawingWithdrawn(canvas)
})
