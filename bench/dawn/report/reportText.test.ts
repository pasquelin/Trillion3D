// A bench report's text: a segment that held a frame empty is flagged and its times struck through,
// and its detail lists the programs asked, each label once with its count; the engine's idle before
// its sampled images is printed beside the image's GPU time, its absence as such.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FrameMetrics } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import type { FrameRecord } from '../capture/frames.ts'
import { sampleOf } from '../capture/imageNumbers.ts'
import type { Counts } from '../capture/captureGpu.ts'
import type { BenchPlay } from '../runs/play.ts'
import { mergePlays, type BenchReport } from './merge.ts'
import { errorLines, reportText, sideErrorLines } from './reportText.ts'
import { segmentDetail } from './segmentText.ts'
import { passTimes, roundNumbers } from './summary.ts'

type Segment = BenchReport['segments'][number]

/** A measured segment of one play, 4 ms on the GPU, its frames held empty by answer and the
 *  programs it asked as given, every other number absent. */
const segment = (name: string, heldEmpty: Record<string, number>, programsAsked: string[] = []) =>
  ({
    name,
    measured: true,
    gpuMs: { median: 4, min: 3, max: 5 },
    engineGpuMs: null,
    engineGpuIdleMs: null,
    cpuMs: null,
    wallMs: null,
    worstGpuMs: null,
    worstCpuMs: null,
    hitchFrames: [[]],
    spread: null,
    stable: false,
    sameImages: [],
    drawn: ['3/3'],
    heldFrom: [null],
    heldEmpty: [heldEmpty],
    programsAsked: [programsAsked],
    taaFormats: {},
    computeMs: null,
    renderMs: null,
    frame: null,
    idleMs: null,
    doubts: [],
    benchPasses: [],
    passes: { samples: 0, stages: [] },
    hitches: [],
    counts: {},
    shots: [],
    images: [],
  }) as unknown as Segment

/** A report of one play of `segments`, nothing else measured. */
const report = (segments: Segment[]) =>
  ({
    bench: {
      page: 'cube',
      scenario: 'still',
      switches: [],
      title: 'Cube',
      engine: 'webgpu',
      commit: '0123456789abcdef',
      subject: 'a commit',
      dirty: 0,
      date: '2026-11-11',
      gpu: 'a GPU',
      node: 'v24',
      profile: 'full',
      featuresOff: [],
      display: { width: 1920, height: 1080, ratio: 1 },
      scale: 1,
    },
    plays: 1,
    gpuBusy: [],
    calibration: null,
    gbPerSecond: null,
    readySeconds: null,
    segments,
    engine: {},
    cpu: null,
    cpuSteps: null,
    errors: [],
  }) as unknown as BenchReport

/** The cells of the segment table's row whose name begins with `name`. */
const row = (text: string, name: string) =>
  text
    .split('\n')
    .find((line) => line.startsWith(`| ${name}`))!
    .slice(2, -2)
    .split(' | ')

test('a segment that held a frame empty is named HELD EMPTY in the table, its times struck through; one that held none reads plain', () => {
  const text = reportText(report([segment('still', { pipelines: 2 }), segment('move', {})]))
  const held = row(text, 'still')
  assert.equal(held[0], 'still HELD EMPTY')
  assert.deepEqual(held.slice(1, 10), [
    '~~4.00 (3.00–5.00)~~',
    '~~120~~',
    '~~—~~',
    '~~—~~',
    '~~—~~',
    '~~—~~',
    '~~—~~',
    '~~— · —~~',
    '~~0~~',
  ])
  assert.deepEqual(row(text, 'move').slice(0, 3), ['move', '4.00 (3.00–5.00)', '120'])
})

test("a segment's detail names each program asked once with its count, in the order first asked, and counts those past forty", () => {
  const programs = (labels: string[]) =>
    segmentDetail(segment('still', {}, labels)).find((line) => line.startsWith('Programs asked'))
  assert.equal(programs(['b', 'a', 'b', 'b']), 'Programs asked (first play): 4: b ×3, a.')
  const many = Array.from({ length: 42 }, (_, i) => `p${i}`)
  assert.equal(
    programs(many),
    `Programs asked (first play): 42: ${many.slice(0, 40).join(', ')}, and 2 more.`,
  )
  assert.equal(programs([]), 'Programs asked (first play): none.')
})

test('a play merged from a run file older than the held and programs counts prints `?` for them in the table, and its programs as not recorded in the detail, never a measured 0 or none', () => {
  const merged = {
    ...segment('merged', {}),
    heldEmpty: [undefined, { pipelines: 2 }],
    programsAsked: [undefined, ['a']],
  } as unknown as Segment
  const text = reportText(report([merged]))
  // Read by the columns' names: a column added to the table moves none of them.
  const header = row(text, 'segment')
  const cells = row(text, 'merged')
  const cell = (name: string) => cells[header.findIndex((column) => column.startsWith(name))]
  assert.deepEqual(
    [cell('held empty'), cell('programs asked'), cell('scene drawn')],
    ['? · 2 (pipelines 2)', '? · 1', '—'],
    'and no census, which a run file older than it holds none of',
  )
  assert.equal(
    segmentDetail(merged).find((line) => line.startsWith('Programs asked')),
    'Programs asked (first play): not recorded.',
  )
})

/** A frame drawn whose metrics carried `metrics`' sample of the engine's timer (`sampleOf`), every
 *  other number absent. */
const drawn = (metrics: Partial<FrameMetrics>): FrameRecord => ({
  drawn: true,
  frame: null,
  gpu: null,
  cpuMs: 2,
  wallMs: 8,
  loopMs: 1,
  counts: {} as Counts,
  engineCpuMs: null,
  engineGpuMs: null,
  sample: sampleOf(metrics as FrameMetrics),
  counters: {},
  heldOn: null,
  programs: [],
})

/** One play of `segments`, each its frames by name, summed by the play's own rule
 *  (`roundNumbers`), nothing else measured. */
const play = (segments: Record<string, FrameRecord[]>) =>
  ({
    bench: report([]).bench,
    gpuBusy: { before: null, after: null },
    readySeconds: 1,
    calibration: { median: 1, gbPerSecond: 10 },
    machine: null,
    segments: Object.entries(segments).map(([name, frames]) => ({
      name,
      measured: true,
      numbers: roundNumbers(frames),
      passes: passTimes(frames),
      benchPasses: [],
      passTotals: null,
      doubts: [],
      counts: {},
      image: null,
      shots: [],
      captures: [],
      refused: [],
      taaFormats: {},
    })),
    cpu: null,
    cpuSteps: null,
    engine: {},
    errors: [],
  }) as unknown as BenchPlay

test("the engine's idle before its sampled images is printed beside the image's GPU time and kept in the run's JSON; a capture with none prints its absence, never 0", () => {
  const sampled = (frame: number, gpuIdleMs: number | null) =>
    drawn({ gpuPassMs: { frame, totalMs: 4, passes: [] }, gpuIdleMs })
  const untimed = drawn({ gpuPassMs: null, gpuIdleMs: null })
  const merged = mergePlays([
    play({
      // An image sampled with its neighbour, read by two frames: the first has no image before
      // it timed whole.
      timed: [sampled(12, null), sampled(13, 0.4), sampled(13, 0.4)],
      // The device without `timestamp-query`: no sample, no idle.
      untimed: [untimed, untimed],
      // Samples no neighbour was timed with.
      unpaired: [sampled(12, null), sampled(24, null)],
    }),
  ])
  // The run's JSON is the merged report (`run.ts`): its key, the plays' medians.
  const [timed, none, unpaired] = merged.segments
  assert.equal(timed.engineGpuIdleMs?.median, 0.4)
  assert.deepEqual([none.engineGpuIdleMs, unpaired.engineGpuIdleMs], [null, null], 'never 0')
  const text = reportText(merged)
  const head = row(text, 'segment')
  const idle = head.indexOf('engine GPU idle ms')
  assert.equal(idle, head.indexOf('engine GPU ms') + 1, "beside the image's GPU time")
  assert.deepEqual(
    ['timed', 'untimed', 'unpaired'].map((name) => row(text, name)[idle]),
    ['0.40', '—', '—'],
  )
})

test('the table prints the booked sum beside the frame time, the detail the passes left out of it, and the report the slow plays', () => {
  const dropped = [{ label: 'motion blur', reason: 'no-work', frames: 2 }]
  const measured = { ...segment('move', {}), sumMs: { median: 3.5 }, dropped } as unknown as Segment
  const slow = {
    play: 2,
    segment: 'move',
    ms: 9,
    medianMs: 4,
    ratio: 2.25,
    gauge: { median: 3, max: 5, n: 20 },
  }
  const text = reportText({ ...report([measured]), replayed: [slow], slow: [] })
  assert.deepEqual(row(text, 'move').slice(1, 4), ['4.00 (3.00–5.00)', '120', '3.50'])
  assert.ok(
    text.includes('- "motion blur": encoded nothing, 2 frames'),
    'the pass the union left out',
  )
  assert.ok(
    text.includes(
      'SLOW SEGMENTS, their play played again and replaced:\n- play 3, move: 9.00 ms against the plays’ median 4.00 ms (2.25×); GPU use through it, the bench’s own frames included: 3 % median, 5 % highest, 20 readings',
    ),
  )
  assert.ok(!text.includes('STILL SLOW'), 'none still slow')
  assert.ok(segmentDetail(segment('still', {})).includes('No pass left out of the frame time.'))
})

test("a report says each error of its plays once, an A/B's by its side, and none as none", () => {
  const failed = 'physics failed: PHYSICS_FAILED Cannot find module'
  assert.deepEqual(errorLines([failed, failed]), ['## Errors', '', `- ${failed}`, ''])
  const sides = { a: [{ errors: [failed] }, { errors: [failed] }], b: [{ errors: [] }] }
  assert.deepEqual(sideErrorLines(sides), ['## Errors', '', `- A: ${failed}`, ''])
  assert.deepEqual(errorLines([]), ['## Errors', '', 'None.', ''])
})
