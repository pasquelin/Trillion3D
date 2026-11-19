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
import { test } from 'node:test'
import { LOG_PASSES, LOSS_TAIL, createFrameLog } from './frameLog.ts'
import type { EngineSample } from './imageNumbers.ts'
import { listSink, frameGpu, record } from './frameLog.fixture.ts'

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
