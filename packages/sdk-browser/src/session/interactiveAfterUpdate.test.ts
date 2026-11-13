// The interactive loop draws a frame whose image waits for a later tick's slot after its tick's
// rendering update (`interactive.ts` `later`): nothing of it in the tick; then the engine dates its
// image again (`beginsAfterUpdate`), and the host's hooks and the explorer's frame run.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startInteractiveExplorer } from './interactive.ts'
import { frameQueue } from '../frame/schedule/frameQueue.fixture.ts'

const listeners = { addEventListener() {}, removeEventListener() {} }

/** The loop on a queue of display frames, its engine and its hooks noting each call in `log`; the
 *  loop held — a family on its way — while `waits.now`. */
function loop(log: string[], waits = { now: false }) {
  const frames = frameQueue()
  const view = {
    requestAnimationFrame: frames.request,
    cancelAnimationFrame: frames.cancel,
    ...listeners,
    matchMedia: () => listeners,
    devicePixelRatio: 1,
  }
  const canvas = { clientWidth: 4, clientHeight: 4, ownerDocument: { defaultView: view } }
  const runtime = {
    canvas,
    options: { width: 4, height: 4, pixelRatio: 1 },
    ownedControls: [],
    state: { disposed: false },
    pendingFrame: async () => false,
    frameWaits: () => (waits.now ? Promise.resolve() : undefined),
    engine: {
      holdsFrame: () => false,
      skipsFrame: () => false,
      drawsAfterUpdate: () => (log.push('tick'), true),
      beginsAfterUpdate: () => void log.push('dated'),
    },
  }
  const explorer = { render: () => (log.push('render'), {}), resize() {} },
    config = {
      pixelRatio: 1,
      beforeFrame: () => void log.push('before'),
      onFrame: () => void log.push('after'),
    }
  startInteractiveExplorer(explorer as never, runtime as never, config as never, {
    emit() {},
    diagnose() {},
  })
  // The first image is drawn as the loop starts, in no tick.
  log.length = 0
  return frames
}

const tasks = async () => {
  for (let turn = 0; turn < 3; turn++) await new Promise(setImmediate)
}

test('a frame whose image waits for its slot is drawn after its tick, its image dated again first, the host’s hooks with it', async () => {
  const log: string[] = [],
    frames = loop(log)
  assert.ok(frames.run())
  assert.deepEqual(log, ['tick'], 'nothing of the frame in its tick')
  await tasks()
  assert.deepEqual(log, ['tick', 'dated', 'before', 'render', 'after'])
})

test('a loop held since the tick dates its frame’s image again and draws none; one held at its tick posts none', async () => {
  const log: string[] = [],
    waits = { now: false },
    frames = loop(log, waits)
  assert.ok(frames.run())
  waits.now = true
  await tasks()
  assert.deepEqual(log, ['tick', 'dated'], 'the date put back, no frame drawn')
  log.length = 0
  assert.ok(frames.run())
  await tasks()
  assert.deepEqual(log, [], 'held at its tick: no frame drawn after its update')
})
