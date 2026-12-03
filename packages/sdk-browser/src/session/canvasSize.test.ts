// A canvas without a size yet (`sizedCanvas`): its session waits for the size its CSS box gets, and
// opens then, never refused (`openMeasuredWorld`); one sized, one the page gave both dimensions,
// one in a browser that cannot watch it, or a session drawn by hand open at once; a signal ends
// the wait.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { sizedCanvas } from './canvasSize.ts'
import { openMeasuredWorld } from './explorer.ts'

/** A canvas of `width` × `height` CSS pixels whose window watches it, its watchers in `watched`. */
function canvasOf(width: number, height: number, watching = true) {
  const watched: { fire: () => void; observed: unknown[]; disconnected: boolean }[] = []
  class Observer {
    record = { fire: () => {}, observed: [] as unknown[], disconnected: false }
    constructor(fire: () => void) {
      this.record.fire = fire
      watched.push(this.record)
    }
    observe(target: unknown) {
      this.record.observed.push(target)
    }
    disconnect() {
      this.record.disconnected = true
    }
  }
  const canvas = {
    nodeName: 'CANVAS',
    getContext() {},
    clientWidth: width,
    clientHeight: height,
    ownerDocument: { defaultView: watching ? { ResizeObserver: Observer } : {} },
  }
  return { canvas: canvas as unknown as HTMLCanvasElement & typeof canvas, watched }
}

/** How `promise` stands after a turn. */
async function settled(promise: Promise<unknown>) {
  let state = 'waiting'
  void promise.then(
    () => (state = 'open'),
    () => (state = 'refused'),
  )
  await tick()
  return state
}

const interactive = { interactive: true, manifestUrl: '' } as const

test('a canvas without a size waits for one, and opens at the first resize that gives it', async () => {
  const { canvas, watched } = canvasOf(0, 0)
  const waiting = sizedCanvas(canvas, interactive)
  assert.equal(await settled(waiting), 'waiting', 'no size: it waits')
  assert.deepEqual(watched[0].observed, [canvas])
  canvas.clientWidth = 640
  watched[0].fire()
  assert.equal(await settled(waiting), 'waiting', 'one axis alone is no size')
  canvas.clientHeight = 360
  watched[0].fire()
  assert.equal(await settled(waiting), 'open', 'sized: it opens')
  assert.equal(watched[0].disconnected, true, 'and watches no more')
  const wide = sizedCanvas(canvasOf(0, 0).canvas, { ...interactive, width: 640 })
  assert.equal(await settled(wide), 'waiting', 'a width given, its height still the box’s')
})

test('a sized canvas, given dimensions, a browser that cannot watch, a hand-drawn session open at once', async () => {
  for (const [canvas, options] of [
    [canvasOf(640, 360).canvas, interactive],
    [canvasOf(0, 0).canvas, { ...interactive, width: 0, height: 0 }],
    [canvasOf(0, 0, false).canvas, interactive],
    [canvasOf(0, 0).canvas, { ...interactive, interactive: false }],
  ] as const)
    assert.equal(await settled(sizedCanvas(canvas, options)), 'open')
})

test('a session opened on a canvas without a size waits for it, never refused, until its signal ends', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('no fetch')
  })
  const { canvas } = canvasOf(0, 0)
  const abort = new AbortController()
  const options = { ...interactive, manifestUrl: 'http://localhost/m.json', signal: abort.signal }
  const opening = openMeasuredWorld(canvas, options)
  assert.equal(await settled(opening), 'waiting', 'not refused for its size')
  abort.abort(new Error('gone'))
  await assert.rejects(opening, /gone/)
  assert.equal(fetch.mock.callCount(), 0)
})

test('a signal aborted ends the wait with its reason, watching no more', async () => {
  const { canvas, watched } = canvasOf(0, 360)
  const abort = new AbortController()
  const waiting = sizedCanvas(canvas, { ...interactive, signal: abort.signal })
  abort.abort(new Error('gone'))
  await assert.rejects(waiting, /gone/)
  assert.equal(watched[0].disconnected, true)
})
