// A play's frame log (`frameLog.ts`): one line a frame, written to its file the moment the frame's
// GPU work is read back — before the play ends, so a device lost later leaves it —, with the
// frame's segment, its GPU time and heaviest passes (batches of one label as one, the rest added),
// its render size and scale, the engine's counts as read and the change of those kept since the
// session opened, and the engine's GPU sample only on the line of the image it first landed on. A
// loss prints the log's path, its last `LOSS_TAIL` lines and the frame whose GPU work never came back.
// Mutants, each red here: `close` writing no line until `end` (the file empty mid-play); a count
// kept since the session written as read (`loads` 12 not 2); the passes not grouped by `passKey`
// (`shadow *` split in two); the engine's sample on every line, or a pass of its whose pair could
// not be read named at 0; `lossLines` keeping every line or forgetting a frame in flight. Frames in
// flight together (`BENCH_FED`): a loss names every one unwritten, a play that throws still writes
// those whose GPU work came back, whatever came before them, and a loss writes those read back
// behind one still out before naming that one alone in flight.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { LOG_PASSES, LOSS_TAIL, createFrameLog, type LineSink } from './frameLog.ts'
import { createClock, runFrames, type FrameRig } from './frames.ts'
import type { FrameGpu, TimedPass } from './frameGpu.ts'
import type { FrameRecord } from './frameRecord.ts'
import type { EngineSample } from './imageNumbers.ts'
import { idleGpu } from './idleGpu.fixture.ts'

/** A sink that keeps the lines. */
function listSink() {
  const lines: string[] = []
  const sink: LineSink = { write: (line) => void lines.push(line), close() {} }
  return { lines, sink }
}

const pass = (label: string, ms: number) => ({ label, ms }) as TimedPass

/** A frame's GPU read back: `passes` (label, ms), their union the sum. */
const frameGpu = (...passes: [string, number][]): FrameGpu => ({
  passes: passes.map(([label, ms]) => pass(label, ms)),
  unionMs: passes.reduce((sum, [, ms]) => sum + ms, 0),
  gapMs: 0,
  windowMs: 40,
  notWhole: null,
})

/** A drawn frame's record, its image `frame`, its GPU `gpu`, the engine's last sample `sample`. */
const record = (frame: number, gpu: FrameGpu | null, sample: EngineSample | null = null) =>
  ({
    drawn: true,
    frame,
    gpu,
    sample,
    cpuMs: 3,
    wallMs: 41,
    loopMs: 2,
    counts: { submits: 4 },
    heldOn: null,
  }) as unknown as FrameRecord

test("a frame's line: its segment, GPU time, heaviest passes, render scale, the engine's counts and their change", () => {
  const { lines, sink } = listSink()
  const log = createFrameLog('frames.ndjson', sink)
  log.segment('drive')
  /** The engine's sample of image 5: a pass timed, one whose pair could not be read. */
  const sample: EngineSample = {
    frame: 5,
    totalMs: 9,
    passes: [
      { name: 'Trillion3D shadow 0', gpuMs: 9, ownMs: 8 },
      { name: 'sky', gpuMs: null, reason: 'invalid-timestamps' },
    ],
    idleMs: null,
  }
  const metrics = (loads: number) => ({
    renderWidth: 1280,
    renderHeight: 720,
    shadowPagedMapPagesAllocated: 900,
    shadowPagedMapPagesRendered: 950,
    pageLoads: loads,
    imagesCut: 1,
    gpuFrameMs: 30,
  })
  const first = log.open(1000)
  log.image(first, metrics(10), 2560)
  log.close(
    first,
    record(7, frameGpu(['Trillion3D shadow 0', 9], ['Trillion3D shadow 1', 6]), sample),
  )
  const second = log.open(1000 + 1000 / 120)
  log.image(second, metrics(12), 2560)
  const half = frameGpu(['lighting', 2])
  half.notWhole = { cause: 'half', pass: 'Trillion3D lighting 1' }
  log.close(second, record(8, half, sample))
  const [a, b] = lines.map((line) => JSON.parse(line))
  assert.ok(lines.every((line) => line.endsWith('\n')))
  assert.deepEqual(
    [a.n, a.seg, a.i, a.t, a.img, a.gpuMs, a.windowMs, a.submits],
    [0, 'drive', 0, 0, 7, 15, 40, 4],
  )
  assert.deepEqual(a.passes, { 'shadow *': 15 }, 'batches of one label as one')
  assert.deepEqual([a.px, a.scale, a.shGrant, a.shDrawn], ['1280x720', 0.5, 900, 950])
  assert.equal(a.loads, undefined, 'no change known at the first image read')
  assert.deepEqual(a.engine, { img: 5, gpuMs: 30, passes: { 'shadow *': 8 }, restMs: 0 })
  assert.deepEqual([b.i, b.t, b.loads, b.cuts], [1, 0.008, 2, 0])
  assert.equal(b.engine, undefined, 'the same sample is carried once')
  assert.equal(a.notWhole, undefined, 'a frame read whole says nothing')
  assert.deepEqual(
    b.notWhole,
    { cause: 'half', pass: 'Trillion3D lighting 1' },
    'why, and the pass that says it',
  )
})

test('a line names the heaviest passes and adds the others', () => {
  const { lines, sink } = listSink()
  const log = createFrameLog('frames.ndjson', sink)
  const many = Array.from(
    { length: LOG_PASSES + 3 },
    (_, k) => [`p${k}`, k + 1] as [string, number],
  )
  log.close(log.open(0), record(1, frameGpu(...many)))
  const line = JSON.parse(lines[0])
  assert.equal(Object.keys(line.passes).length, LOG_PASSES)
  assert.equal(Object.keys(line.passes)[0], `p${LOG_PASSES + 2}`, 'the heaviest first')
  assert.equal(line.restMs, 1 + 2 + 3)
  assert.equal(line.gpuMs, ((LOG_PASSES + 3) * (LOG_PASSES + 4)) / 2)
})

test('a loss prints the path, the last lines and the frame in flight', () => {
  const { sink } = listSink()
  const log = createFrameLog('out/frames.ndjson', sink)
  log.segment('drive')
  for (let k = 0; k < LOSS_TAIL + 5; k++) log.close(log.open(k * 10), record(k, null))
  const lost = log.open(999)
  log.image(lost, { renderWidth: 640, renderHeight: 360, shadowPagedMapPagesAllocated: 4000 })
  const printed = log.lossLines()
  assert.match(printed[0], /out\/frames\.ndjson/)
  const tail = printed.slice(1, -1).map((line) => JSON.parse(line))
  assert.equal(tail.length, LOSS_TAIL)
  assert.deepEqual(
    [tail[0].n, tail.at(-1).n],
    [5, LOSS_TAIL + 4],
    'the last lines, the earliest dropped',
  )
  assert.equal(tail[0].gpuMs, null, 'a frame the timer did not read')
  assert.match(printed.at(-1)!, /in flight/)
  assert.match(printed.at(-1)!, /"n":25/)
  assert.match(printed.at(-1)!, /"shGrant":4000/)
  // A frame read back is no longer in flight.
  log.close(lost, record(99, null))
  assert.match(log.lossLines().at(-1)!, /no frame was in flight/)
})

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
