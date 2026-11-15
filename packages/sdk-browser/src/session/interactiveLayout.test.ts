// The interactive session's layout rules, which need a CSS box and no GPU: a hidden canvas keeps
// its drawing buffer, a canvas whose box follows its own drawing buffer is refused by name, and a
// disposed session hears no resize. Read here on a window and a canvas of the test's own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startInteractiveExplorer } from './interactive.ts'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'

/** A window whose `resize` listeners the test fires, its frames a queue the test runs. */
function testWindow(devicePixelRatio: number) {
  const events = new EventTarget(),
    frames = frameQueue(),
    reported: unknown[] = []
  return {
    frames,
    reported,
    view: {
      reportError: (error: unknown) => void reported.push(error),
      devicePixelRatio,
      requestAnimationFrame: frames.request,
      cancelAnimationFrame: frames.cancel,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
      matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }),
      resize: () => events.dispatchEvent(new Event('resize')),
    },
  }
}

/** Starts the loop on `canvas`, its session sized `width` × `height` at `pixelRatio`; the world's
 *  resizes are recorded and written into the canvas's drawing buffer, as the engine writes them
 *  before the canvas shows an image — once it shows one (`shown`), only asked, and written by the
 *  next image (`present`), at the window's ratio. */
function startOn(
  canvas: { width: number; height: number; clientWidth: number; clientHeight: number },
  view: ReturnType<typeof testWindow>['view'],
  options: { width: number; height: number; pixelRatio: number },
  shown = false,
) {
  const resized: number[][] = []
  const ownedControls: { dispose(): void }[] = []
  let asked = [canvas.width, canvas.height]
  const explorer = {
    render: () => ({}),
    resize(width: number, height: number) {
      resized.push([width, height])
      const ratio = shown ? view.devicePixelRatio : options.pixelRatio
      asked = [width * ratio, height * ratio]
      if (!shown) [canvas.width, canvas.height] = asked
    },
  }
  const present = () => void ([canvas.width, canvas.height] = asked)
  const runtime = {
    canvas: Object.assign(canvas, { ownerDocument: { defaultView: view } }),
    options: { ...options },
    ownedControls,
    state: { disposed: false, drawing: true },
    pendingFrame: async () => false,
    frameWaits: () => undefined,
    engine: {
      holdsFrame: () => false,
      skipsFrame: () => false,
      drawsApart: () => false,
    },
  }
  const events = { emit() {}, diagnose() {} }
  const config = { interactive: true }
  startInteractiveExplorer(explorer as never, runtime as never, config as never, events as never)
  return { resized, present, dispose: () => ownedControls.forEach((one) => one.dispose()) }
}

test('a hidden canvas keeps its drawing buffer until its box shows again', () => {
  const { view } = testWindow(2)
  const canvas = { width: 1120, height: 560, clientWidth: 560, clientHeight: 280 }
  const { resized } = startOn(canvas, view, { width: 560, height: 280, pixelRatio: 2 })
  canvas.clientWidth = canvas.clientHeight = 0
  view.resize()
  assert.deepEqual(resized, [], 'a box of no size resizes nothing')
  assert.deepEqual([canvas.width, canvas.height], [1120, 560])
  canvas.clientWidth = 200
  canvas.clientHeight = 280
  view.resize()
  assert.deepEqual(resized, [[200, 280]], 'the box shown again is drawn at its size')
})

test('a canvas whose CSS box follows its drawing buffer is refused by name', () => {
  const { view } = testWindow(2)
  // An unsized canvas: its CSS box is its drawing buffer's size, which the session doubles.
  const canvas = {
    width: 600,
    height: 300,
    get clientWidth() {
      return this.width
    },
    get clientHeight() {
      return this.height
    },
  }
  assert.throws(
    () => startOn(canvas, view, { width: 300, height: 150, pixelRatio: 2 }),
    /Set canvas CSS width and height independently of its drawing buffer/,
  )
})

test('a disposed session hears no resize and asks no frame', () => {
  const { view, frames } = testWindow(1)
  const canvas = { width: 400, height: 300, clientWidth: 400, clientHeight: 300 }
  const { resized, dispose } = startOn(canvas, view, { width: 400, height: 300, pixelRatio: 1 })
  frames.run()
  dispose()
  canvas.clientWidth = 200
  view.resize()
  assert.deepEqual(resized, [])
  assert.equal(frames.size, 0)
})

test('a canvas showing an image whose box follows its buffer is refused once it keeps growing by its ratio', () => {
  const { view, reported } = testWindow(1)
  // An unsized canvas at ratio 1 holds still: its box is its buffer, which the session keeps.
  const canvas = {
    width: 600,
    height: 300,
    get clientWidth() {
      return this.width
    },
    get clientHeight() {
      return this.height
    },
  }
  const { resized, present } = startOn(
    canvas,
    view,
    { width: 600, height: 300, pixelRatio: 1 },
    true,
  )
  // Moved to a display of ratio 2: the buffer is asked twice the box, which the image then gives it.
  view.devicePixelRatio = 2
  view.resize()
  assert.deepEqual(resized, [[600, 300]])
  present()
  view.resize()
  present()
  const logged = console.error
  console.error = () => {}
  try {
    view.resize()
  } finally {
    console.error = logged
  }
  assert.match(String(reported[0]), /Set canvas CSS width and height independently/)
})

test('a sized box set once to its buffer’s size is no refusal', () => {
  const { view } = testWindow(2)
  const canvas = { width: 1200, height: 600, clientWidth: 600, clientHeight: 300 }
  const { resized, present } = startOn(
    canvas,
    view,
    { width: 600, height: 300, pixelRatio: 2 },
    true,
  )
  canvas.clientWidth = 1200
  canvas.clientHeight = 600
  view.resize()
  present()
  canvas.clientWidth = 900
  view.resize()
  assert.deepEqual(resized, [
    [1200, 600],
    [900, 600],
  ])
})

test('a box at ratio 1 moved to a denser display, then set once to its buffer’s size, is no refusal', () => {
  const { view, reported } = testWindow(1)
  const canvas = { width: 600, height: 300, clientWidth: 600, clientHeight: 300 }
  const { resized, present } = startOn(
    canvas,
    view,
    { width: 600, height: 300, pixelRatio: 1 },
    true,
  )
  view.devicePixelRatio = 2
  view.resize()
  present()
  canvas.clientWidth = 1200
  canvas.clientHeight = 600
  view.resize()
  present()
  assert.deepEqual(resized, [
    [600, 300],
    [1200, 600],
  ])
  assert.deepEqual(reported, [])
})
