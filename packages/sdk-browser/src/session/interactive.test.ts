import test from 'node:test'
import assert from 'node:assert/strict'
import { startInteractiveExplorer } from './interactive.ts'
import type { MeasuredWorldOptions } from './options.ts'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'

const listeners = { addEventListener() {}, removeEventListener() {} }
/** The window's frames, a queue the test runs. */
const queued = (frames: ReturnType<typeof frameQueue>) => ({
  requestAnimationFrame: frames.request,
  cancelAnimationFrame: frames.cancel,
})

/** Starts the loop on a stub window and a canvas of `width` × `height` CSS pixels. */
function start(
  explorer: object,
  schedule: {
    requestAnimationFrame: (callback: () => void) => unknown
    cancelAnimationFrame: (id: number) => void
    reportError?: (error: unknown) => void
  },
  {
    width = 4,
    height = 4,
    pixelRatio = 1,
    config = { pixelRatio: 1 },
    holds = () => false,
    reference,
  }: {
    width?: number
    height?: number
    pixelRatio?: number
    reference?: MeasuredWorldOptions['reference']
    /** The host's options the loop reads; the rest of a world's options stays out of it. */
    config?: Partial<MeasuredWorldOptions>
    /** Whether the engine holds the frame that began (`Engine.holdsFrame`). */
    holds?: () => boolean
  } = {},
) {
  const view = {
    ...schedule,
    ...listeners,
    matchMedia: () => listeners,
    devicePixelRatio: pixelRatio,
  }
  const canvas = { clientWidth: width, clientHeight: height, ownerDocument: { defaultView: view } }
  const runtime = {
    canvas,
    options: { width, height, pixelRatio, reference },
    ownedControls: [],
    state: { disposed: false },
    pendingFrame: async () => false,
    frameWaits: () => undefined,
    engine: {
      holdsFrame: holds,
      skipsFrame: () => false,
    },
  }
  const invalidate = startInteractiveExplorer(
    explorer as never,
    runtime as never,
    config as never,
    {
      emit() {},
      diagnose() {},
    },
  )
  return { canvas, invalidate }
}

test('a frame that throws is said once on the console and to the page, and the loop goes on', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const frames = frameQueue(),
    reported: unknown[] = []
  let drawn = 0
  const explorer = {
    render() {
      if (++drawn > 1) throw new Error('WEBGPU_LOST')
      return {}
    },
    resize() {},
  }
  // Reported as an uncaught error is, the page's own watcher names it.
  const reportError = (error: unknown) => void reported.push(error)
  start(explorer, { ...queued(frames), reportError }, { config: { pixelRatio: 1, onFrame() {} } })
  assert.ok(frames.run())
  assert.equal(drawn, 2)
  assert.equal(frames.size, 1, 'a frame after it')
  assert.ok(frames.run())
  assert.equal(drawn, 3, 'drawn again')
  assert.equal(logged.mock.callCount(), 1, 'the same failure said once')
  assert.match(String(logged.mock.calls[0].arguments[0]), /A frame failed/)
  assert.match(String(logged.mock.calls[0].arguments[1]), /WEBGPU_LOST/)
  assert.match(String(reported), /WEBGPU_LOST/)
  assert.equal(reported.length, 1)
})

test('a failure whose words change at every frame is said once a second, never at the display pace', (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const frames = frameQueue()
  let drawn = 0
  const explorer = {
    render() {
      if (++drawn > 1) throw new Error(`Scene node node-${drawn} was destroyed`)
      return {}
    },
    resize() {},
  }
  start(explorer, queued(frames), { config: { pixelRatio: 1, onFrame() {} } })
  for (let frame = 0; frame < 5; frame++, now += 16) assert.ok(frames.run())
  assert.equal(logged.mock.callCount(), 1, 'five failures in a second, one said')
  now += 1000
  assert.ok(frames.run())
  assert.equal(logged.mock.callCount(), 2, 'the next one, a second after')
  assert.equal(drawn, 7, 'every frame drawn')
})

test('the first image is drawn at start even for a host with no frame hook', async () => {
  let frames = 0
  start(
    { render: () => (frames++, {}), resize() {} },
    { requestAnimationFrame: () => 0, cancelAnimationFrame() {} },
  )
  assert.equal(frames, 1)
})

test('a canvas whose box grows after start is resized and scheduled a frame', (t) => {
  let observed: (() => void) | undefined
  Object.assign(globalThis, {
    ResizeObserver: class {
      constructor(callback: () => void) {
        observed = callback
      }
      observe() {}
      disconnect() {}
    },
  })
  t.after(() => Reflect.deleteProperty(globalThis, 'ResizeObserver'))
  const frames = frameQueue()
  const sizes: number[][] = []
  // The box the lesson's canvas had when its world opened: 488 × 20 px.
  const { canvas } = start(
    { render: () => ({}), resize: (w: number, h: number) => sizes.push([w, h]) },
    queued(frames),
    { width: 488, height: 20, pixelRatio: 2, config: { interactive: true } },
  )
  assert.ok(frames.run())
  canvas.clientHeight = 300
  observed!()
  assert.deepEqual(sizes, [[488, 300]])
  assert.equal(frames.size, 1, 'the grown box schedules a frame')
})

test('a box the page moved between frames is read at the next frame, before it draws', () => {
  const frames = frameQueue()
  const log: string[] = []
  const { canvas } = start(
    {
      render: () => (log.push('render'), {}),
      resize: (w: number, h: number) => log.push(`resize ${w}x${h}`),
    },
    queued(frames),
    { width: 100, height: 50, config: { interactive: true } },
  )
  assert.ok(frames.run())
  log.length = 0
  // A panel dragged: the box moved, and no listener heard it yet — `ResizeObserver` answers after
  // the frames of the display frame it moved in.
  canvas.clientWidth = 120
  assert.ok(frames.run())
  assert.deepEqual(log, ['resize 120x50', 'render'], 'resized in the frame, before it draws')
})

test('a box the host’s prologue moves is read before the frame draws', () => {
  const frames = frameQueue()
  const log: string[] = []
  // A splitter that follows the pointer, laid out in the host's own prologue.
  const box = { width: 100, moved: 100 }
  const { canvas } = start(
    {
      render: () => (log.push('render'), {}),
      resize: (w: number, h: number) => log.push(`resize ${w}x${h}`),
    },
    queued(frames),
    {
      width: 100,
      height: 50,
      config: { interactive: true, beforeFrame: () => void (box.width = box.moved) },
    },
  )
  Object.defineProperty(canvas, 'clientWidth', { get: () => box.width })
  assert.ok(frames.run())
  log.length = 0
  box.moved = 140
  assert.ok(frames.run())
  assert.deepEqual(log, ['resize 140x50', 'render'])
})

test('a capture, colour or surface, leaves the loop drawing a frame every tick', async () => {
  const frames = frameQueue()
  let taken: Promise<Uint8Array> = Promise.resolve(new Uint8Array(4))
  const explorer = {
    render: () => ({}),
    resize() {},
    captureView: () => taken,
    captureSurfaceView: () => taken,
  }
  start(explorer, queued(frames))
  assert.ok(frames.run())
  await new Promise((wake) => setImmediate(wake))
  assert.equal(frames.size, 1, 'the loop never idles')
  await explorer.captureView()
  assert.equal(frames.size, 1, 'a colour capture leaves one frame asked')
  assert.ok(frames.run())
  await new Promise((wake) => setImmediate(wake))
  await explorer.captureSurfaceView()
  assert.equal(frames.size, 1, 'a surface capture leaves one frame asked')
  assert.ok(frames.run())
  await new Promise((wake) => setImmediate(wake))
  taken = Promise.reject(new Error('CAPTURE_NOT_READY'))
  await assert.rejects(explorer.captureView(), /CAPTURE_NOT_READY/)
  assert.equal(frames.size, 1, 'a failed capture too')
})

test('the frame a capture asks waits while the next capture draws', async (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const frames = frameQueue()
  const turn = () => new Promise((wake) => setImmediate(wake))
  // An image drawn during a capture is refused, as the engines refuse it.
  let busy = false,
    drawn = 0,
    finish = () => {}
  const taking = () => {
    busy = true
    return new Promise<Uint8Array>(
      (done) => (finish = () => ((busy = false), done(new Uint8Array(4)))),
    )
  }
  const explorer = {
    render() {
      if (busy) throw new Error('SURFACE_CAPTURE_BUSY')
      drawn++
      return {}
    },
    resize() {},
    captureView: taking,
    captureSurfaceView: taking,
  }
  start(explorer, queued(frames))
  assert.ok(frames.run())
  await turn()
  const first = explorer.captureView()
  finish()
  await first
  assert.equal(frames.size, 1, 'the loop draws on after the first capture')
  const second = explorer.captureSurfaceView()
  const during = drawn
  assert.ok(frames.run())
  await turn()
  assert.equal(logged.mock.callCount(), 0, 'the loop still runs')
  assert.equal(drawn, during, 'nothing is drawn while the capture draws')
  finish()
  await second
  assert.equal(frames.size, 1, 'the next tick is asked')
  const before = drawn
  assert.ok(frames.run())
  assert.equal(drawn, before + 1, 'the view is drawn again')
})

// A capture the engine draws of its own between two frames — a sky light's captured scene written
// into a running world, a reflection capture — refuses an image drawn meanwhile: the loop holds its
// frames while it runs, and never stops on it.
test('the loop holds its frames while the engine captures aside, and draws once it is done', async (t) => {
  const logged = t.mock.method(console, 'error', () => {})
  const frames = frameQueue()
  let capturing = false,
    drawn = 0
  const explorer = {
    render() {
      if (capturing) throw new Error('SURFACE_CAPTURE_BUSY')
      drawn++
      return {}
    },
    resize() {},
  }
  start(explorer, queued(frames), { holds: () => capturing })
  assert.ok(frames.run())
  const before = drawn
  capturing = true
  for (let tick = 0; tick < 3; tick++) {
    assert.ok(frames.run(), 'a frame is asked at every tick')
    await new Promise((wake) => setImmediate(wake))
  }
  assert.equal(drawn, before, 'nothing drawn while the capture draws')
  assert.equal(logged.mock.callCount(), 0, 'the loop never stopped')
  capturing = false
  assert.ok(frames.run())
  assert.equal(drawn, before + 1, 'drawn again once the capture gave the view back')
})

test('in reference mode the loop draws no frame while the capture draws its own, and draws again once it is over', async () => {
  const frames = frameQueue()
  const turn = () => new Promise((wake) => setImmediate(wake))
  let drawn = 0,
    give = (_: Uint8Array) => {}
  const capture = () => new Promise<Uint8Array>((taken) => (give = taken))
  const explorer = { render: () => (drawn++, {}), resize() {}, capture }
  start(explorer, queued(frames), { reference: { factor: 2 } })
  assert.ok(frames.run())
  await turn()
  const before = drawn
  const taken = explorer.capture()
  for (let tick = 0; tick < 4; tick++) {
    frames.run()
    await turn()
  }
  assert.equal(drawn, before, 'held while the reference draws')
  give(new Uint8Array(4))
  await taken
  await turn()
  assert.ok(frames.run(), 'a frame asked once it is over')
  assert.equal(drawn, before + 1, 'drawn again')
})
