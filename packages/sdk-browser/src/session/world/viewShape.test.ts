// A camera that keeps its own shape (`Camera.constrainAspectRatio`, Unreal's Constrain Aspect Ratio):
// its picture drawn at that shape inside the canvas or the view's rectangle, centred, black bars
// around it — the extents Unreal's `FViewport::CalculateViewExtents` gives —, the main view placed
// there before each frame, a view's picture measured there, and a ray read in it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { canvasPixels, constrainedRect, drawnRect } from './viewRect.ts'
import { measureView, shapeOf, type MeasuredView } from './viewShape.ts'
import { createWorldViews } from './views.ts'
import { createGuideSet } from '../../modules/guides/guideSet.ts'
import { canvasRay } from './raycast.ts'
import { followPageCamera } from './camera.ts'
import type { MeasuredWorld } from '../explorer.ts'
import { hostFramingCamera } from '../../scene/host/scan/graphObjects.ts'

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
const into = () => rect(0, 0, 0, 0)
/** A 200 × 100 CSS box drawn at twice its size. */
const canvas = { width: 400, height: 200, clientWidth: 200, clientHeight: 100 } as HTMLCanvasElement
const shaped = (aspect: number) => {
  const camera = new Camera('perspective', { aspect })
  camera.constrainAspectRatio = true
  return camera
}

test('a wider picture keeps the whole width, bars above and below; a narrower the height, bars at the sides', () => {
  assert.deepEqual(constrainedRect(rect(10, 20, 400, 200), 4, into()), rect(10, 70, 400, 100))
  assert.deepEqual(constrainedRect(rect(10, 20, 400, 200), 1, into()), rect(110, 20, 200, 200))
  // Rounded as Unreal rounds: 400 / 2.39 = 167.36 high, the top bar (200 - 167) / 2 = 16.5, 17.
  assert.deepEqual(constrainedRect(rect(0, 0, 400, 200), 2.39, into()), rect(0, 17, 400, 167))
  assert.deepEqual(
    constrainedRect(rect(0, 0, 3, 200), 0.001, into()),
    rect(1, 0, 1, 200),
    'a pixel at least',
  )
})

test('shapes 0.01 apart or nearer, and a shape that is no number above 0, leave the rectangle whole', () => {
  assert.deepEqual(constrainedRect(rect(0, 0, 400, 200), 2.01, into()), rect(0, 0, 400, 200))
  assert.deepEqual(constrainedRect(rect(0, 0, 400, 200), 2.0101, into()), rect(0, 1, 400, 199))
  for (const aspect of [0, -1, Number.NaN])
    assert.deepEqual(constrainedRect(rect(0, 0, 400, 200), aspect, into()), rect(0, 0, 400, 200))
})

test('the picture is worked out in whole canvas pixels and read back in CSS pixels', () => {
  const whole = canvasPixels(canvas, undefined, into())
  assert.deepEqual(whole, rect(0, 0, 400, 200), 'the whole canvas, its buffer')
  assert.deepEqual(canvasPixels(canvas, rect(0.3, 0, 50.2, 25), into()), rect(1, 0, 100, 50))
  const free = new Camera('perspective', { aspect: 4 })
  const own = rect(0, 0, 50, 50)
  assert.equal(
    drawnRect(canvas, own, free, into()),
    own,
    'a camera that keeps no shape: the rectangle',
  )
  assert.equal(drawnRect(canvas, undefined, free, into()), undefined, 'or the whole canvas')
  assert.deepEqual(drawnRect(canvas, undefined, shaped(4), into()), rect(0, 25, 200, 50))
  assert.deepEqual(
    drawnRect(canvas, rect(100, 0, 100, 100), shaped(0.5), into()),
    rect(125, 0, 50, 100),
  )
})

test('a ray is read in the picture, inside the bars, at the camera’s shape', () => {
  const camera = shaped(4)
  const centre = canvasRay(camera, canvas, { x: 100, y: 50 })
  assert.ok(centre.direction.distanceTo(camera.rayThrough(0, 0, 4).direction) < 1e-12)
  // The picture spans 25 to 75 CSS pixels down: its top edge at 25.
  const top = canvasRay(camera, canvas, { x: 200, y: 25 })
  assert.ok(top.direction.distanceTo(camera.rayThrough(1, 1, 4).direction) < 1e-12)
})

test('the session’s camera is drawn at the picture’s shape, inside a viewport too', () => {
  const page = shaped(4),
    session = hostFramingCamera(50, 1, 0.1, 100)
  followPageCamera(
    () => page,
    canvas,
    () => undefined,
  )(session)
  assert.equal(session.aspect, 4)
  // 2.39 inside 400 × 200: 400 × 167 pixels, the shape the picture is drawn at, not the camera's.
  page.aspect = 2.39
  followPageCamera(
    () => page,
    canvas,
    () => undefined,
  )(session)
  assert.equal(session.aspect, 400 / 167)
  page.constrainAspectRatio = false
  followPageCamera(
    () => page,
    canvas,
    () => rect(0, 0, 50, 100),
  )(session)
  assert.equal(session.aspect, 0.5, 'the viewport’s shape, the camera keeping none')
})

/** A view's record as `views.ts` keeps it, over `viewport` or its own `canvas`, its engine view
 *  recording the sizes and rectangles it is handed. */
function measured(
  camera: Camera,
  viewport?: { x: number; y: number; width: number; height: number },
) {
  const handed: unknown[][] = []
  const own = { width: 0, height: 0, clientWidth: 60, clientHeight: 30 } as HTMLCanvasElement
  const record: MeasuredView = {
    canvas: viewport ? canvas : own,
    viewport,
    camera,
    handle: {
      resize: (...args: unknown[]) => handed.push(args),
    } as unknown as MeasuredView['handle'],
    size: [1, 1],
    measuredOver: [0, 0],
    shapedAt: Number.NaN,
    asksSize: false,
  }
  return { record, handed, own }
}

test('a view over a rectangle is drawn at its camera’s shape inside it, the rectangle its frame', () => {
  const camera = shaped(1)
  const { record, handed } = measured(camera, rect(100, 0, 100, 100))
  measureView({ canvas, pixelRatio: 1 }, record)
  assert.deepEqual(
    handed.at(-1),
    [200, 200, rect(200, 0, 200, 200), rect(200, 0, 200, 200)],
    'a square in a square',
  )
  camera.aspect = 2
  measureView({ canvas, pixelRatio: 1 }, record)
  assert.deepEqual(handed.at(-1), [200, 100, rect(200, 50, 200, 100), rect(200, 0, 200, 200)])
  assert.deepEqual(record.size, [200, 100])
  assert.equal(record.shapedAt, 2)
  camera.constrainAspectRatio = false
  measureView({ canvas, pixelRatio: 1 }, record)
  assert.deepEqual(
    handed.at(-1),
    [200, 200, rect(200, 0, 200, 200)],
    'no frame: the rectangle whole',
  )
  assert.ok(Number.isNaN(record.shapedAt))
})

test('a view on a canvas of its own keeps the canvas whole, its picture at the shape inside it', () => {
  const { record, handed, own } = measured(shaped(4))
  measureView({ canvas, pixelRatio: 1 }, record)
  assert.deepEqual(handed.at(-1), [60, 15, rect(0, 8, 60, 15)])
  assert.deepEqual([own.width, own.height], [60, 30], 'the canvas asked at its whole size')
  record.camera = new Camera('perspective')
  measureView({ canvas, pixelRatio: 1 }, record)
  assert.deepEqual(handed.at(-1), [60, 30], 'whole again, no rectangle')
  assert.equal(
    record.asksSize,
    true,
    'its size still asked: the canvas no longer follows the picture',
  )
  const free = measured(new Camera('perspective'))
  measureView({ canvas, pixelRatio: 1 }, free.record)
  assert.deepEqual(
    [free.own.width, free.own.height],
    [0, 0],
    'a camera that keeps no shape asks nothing',
  )
  assert.equal(shapeOf(free.record.camera), Number.NaN)
})

/** The world's views over `canvas`, through `main`, and a session recording where the main view is
 *  placed. */
function placing(main: Camera) {
  const placed: unknown[] = []
  const views = createWorldViews({
    canvas,
    pixelRatio: 1,
    camera: () => main,
    invalidate: () => {},
    guides: () => createGuideSet(),
  })
  views.attach({ placeMain: (r: unknown) => placed.push(r) } as unknown as MeasuredWorld)
  return { views, placed }
}

test('the main view is placed at its camera’s shape before each frame, and only when that place moves', () => {
  const main = new Camera('perspective', { aspect: 4 })
  const { views, placed } = placing(main)
  assert.deepEqual(placed, [], 'the whole canvas, as ever: nothing placed')
  views.follow()
  assert.deepEqual(placed, [], 'nothing moved')
  main.constrainAspectRatio = true
  views.follow()
  assert.deepEqual(placed, [rect(0, 25, 200, 50)], 'bars above and below')
  views.follow()
  assert.equal(placed.length, 1, 'a place that stands is not asked again')
  views.viewport = rect(0, 0, 100, 100)
  assert.deepEqual(placed.at(-1), rect(0, 37.5, 100, 25), 'inside the world’s viewport')
  main.constrainAspectRatio = false
  views.follow()
  assert.deepEqual(placed.at(-1), rect(0, 0, 100, 100), 'the viewport whole again')
  assert.deepEqual(views.mainRect(), rect(0, 0, 100, 100), 'the frame a ray is read in')
})
