// Frames in flight together (`BENCH_FED`) and `runFrames` writing the play's log (`frameLog.ts`, `frameLog.test.ts`).
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createFrameLog } from './frameLog.ts'
import { createClock, runFrames, type FrameRig } from './frames.ts'
import { idleGpu } from './idleGpu.fixture.ts'
import { listSink, frameGpu, record } from './frameLog.fixture.ts'
import type { FrameGpu } from './frameGpu.ts'

test('runFrames writes each frame to the file as it ends, the play still under way', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'frame-log-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const kept = process.env.BENCH_FIXED_STEP_MS
  delete process.env.BENCH_FIXED_STEP_MS
  t.after(() => {
    if (kept !== undefined) process.env.BENCH_FIXED_STEP_MS = kept
  })
  const listeners = new Set<(frame: { metrics: Record<string, unknown> }) => void>()
  const reader = { read: () => null, flush: async () => {}, close: () => {} }
  let drawn = 0
  const world = {
    clock: { paused: false },
    onFrame: (listener: (frame: { metrics: Record<string, unknown> }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    diagnostic: { time: { open: async () => reader } },
  }
  const browser = {
    canvases: [{ width: 1000 }],
    frame() {
      drawn++
      const metrics = { frame: drawn, heldOn: null, renderWidth: 750, renderHeight: 400 }
      listeners.forEach((listener) => listener({ metrics }))
    },
  }
  const gpu = { ...idleGpu(), timer: { open() {}, close: async () => frameGpu(['sky', 1.5]) } }
  const path = join(dir, 'play1-frames.ndjson')
  const log = createFrameLog(path)
  log.segment('drive')
  const rig = { browser, gpu, world, log } as unknown as FrameRig
  await runFrames(rig, createClock(), 3)
  // Not ended: the lines are on disk already.
  const lines = readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.deepEqual(
    lines.map(({ n, seg, img, gpuMs, scale, passes }) => [n, seg, img, gpuMs, scale, passes]),
    [0, 1, 2].map((k) => [k, 'drive', k + 1, 1.5, 0.75, { sky: 1.5 }]),
  )
  log.end()
})

test('a loss names every frame opened whose line is not written, two in flight together', () => {
  const { sink } = listSink()
  const log = createFrameLog('out/frames.ndjson', sink)
  log.close(log.open(0), record(0, null))
  log.open(10) // its work submitted, the timer reading it back
  log.open(20) // the next opened meanwhile
  const flying = log.lossLines().filter((line) => line.includes('in flight'))
  assert.equal(flying.length, 2, flying.join('\n'))
  assert.match(flying[0]!, /"n":1/, 'the older one, the possible killer, named too')
  assert.match(flying[1]!, /"n":2/)
})

test('a loss writes the frames read back behind one still out, in order, and names that one alone in flight', () => {
  const { lines, sink } = listSink()
  const log = createFrameLog('out/frames.ndjson', sink)
  const out = log.open(0)
  const second = log.open(10)
  const third = log.open(20)
  log.landed(third, record(3, null))
  log.landed(second, record(2, null))
  assert.deepEqual(lines, [], 'read back behind an older frame: not written yet')
  const flying = log.lossLines().filter((line) => line.includes('in flight'))
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).n),
    [1, 2],
    'written by the loss, in order',
  )
  assert.equal(flying.length, 1, flying.join('\n'))
  assert.match(flying[0]!, /"n":0/, 'the frame whose work never came back')
  log.close(out, record(1, null))
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).n),
    [1, 2, 0],
    'none written twice',
  )
})

/** A fed play of three frames on a world that draws each, its timer's reads `close` (the call's
 *  rank, from 1), its lines kept: `run` plays it. */
function fedPlay(close: (rank: number) => Promise<FrameGpu>) {
  const listeners = new Set<(frame: { metrics: Record<string, unknown> }) => void>()
  const reader = { read: () => null, flush: async () => {}, close: () => {} }
  let drawn = 0,
    closed = 0
  const world = {
    clock: { paused: false },
    onFrame: (listener: (frame: { metrics: Record<string, unknown> }) => void) => (
      listeners.add(listener),
      () => listeners.delete(listener)
    ),
    diagnostic: { time: { open: async () => reader } },
  }
  const browser = {
    canvases: [{ width: 1000 }],
    frame() {
      drawn++
      const metrics = { frame: drawn, heldOn: null }
      listeners.forEach((listener) => listener({ metrics }))
    },
  }
  const gpu = { ...idleGpu(), timer: { open() {}, close: () => close(++closed) } }
  const { lines, sink } = listSink()
  const log = createFrameLog('out/frames.ndjson', sink)
  const rig = { browser, gpu, world, log } as unknown as FrameRig
  const run = () => runFrames(rig, createClock(), 3, undefined, undefined, true)
  return { lines, log, run }
}

/** Plays with no fixed time step, the setting given back after `t`. */
function freeStep(t: { after(done: () => void): void }) {
  const kept = process.env.BENCH_FIXED_STEP_MS
  delete process.env.BENCH_FIXED_STEP_MS
  t.after(() => {
    if (kept !== undefined) process.env.BENCH_FIXED_STEP_MS = kept
  })
}

test('a fed play that throws writes the frames read back after the one that never came back', async (t) => {
  freeStep(t)
  // The second frame's GPU work never comes back: its read fails.
  const { lines, log, run } = fedPlay(async (rank) => {
    if (rank === 2) throw new Error('device lost')
    return frameGpu(['sky', 1])
  })
  await assert.rejects(run(), /device lost/)
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).n),
    [0, 2],
    'the third frame read back: written though the second never was',
  )
  const flying = log.lossLines().filter((line) => line.includes('in flight'))
  assert.equal(flying.length, 1)
  assert.match(flying[0]!, /"n":1/, 'the frame that never came back, named')
})

test('a device lost while a fed frame is out writes the frames read back behind it', async (t) => {
  freeStep(t)
  /** The third frame's read, landed. */
  let third: () => void = () => {}
  const landed = new Promise<void>((done) => (third = done))
  // The second frame's GPU work never comes back; the third's does, behind it.
  const { lines, log, run } = fedPlay((rank) => {
    if (rank === 2) return new Promise<FrameGpu>(() => {})
    if (rank === 3) setImmediate(third)
    return Promise.resolve(frameGpu(['sky', 1]))
  })
  void run()
  await landed
  await new Promise((done) => setImmediate(done))
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).n),
    [0],
    'the third waits behind the second',
  )
  // What the device's loss prints (`openPlay.ts`) before the play exits.
  const flying = log.lossLines().filter((line) => line.includes('in flight'))
  assert.deepEqual(
    lines.map((line) => JSON.parse(line).n),
    [0, 2],
    'the third, read back, written by the loss',
  )
  assert.equal(flying.length, 1, flying.join('\n'))
  assert.match(flying[0]!, /"n":1/, 'the second alone in flight')
})
