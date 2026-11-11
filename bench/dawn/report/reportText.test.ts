// A bench report's text: a segment that held a frame empty is flagged and its times struck through,
// and its detail lists the programs asked, each label once with its count.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BenchReport } from './merge.ts'
import { reportText } from './reportText.ts'
import { segmentDetail } from './segmentText.ts'

type Segment = BenchReport['segments'][number]

/** A measured segment of one play, 4 ms on the GPU, its frames held empty by answer and the
 *  programs it asked as given, every other number absent. */
const segment = (name: string, heldEmpty: Record<string, number>, programsAsked: string[] = []) =>
  ({
    name,
    measured: true,
    gpuMs: { median: 4, min: 3, max: 5 },
    engineGpuMs: null,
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
  assert.deepEqual(held.slice(1, 8), [
    '~~4.00 (3.00–5.00)~~',
    '~~120~~',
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
  const cells = row(reportText(report([merged])), 'merged')
  assert.deepEqual(cells.slice(-2), ['? · 2 (pipelines 2)', '? · 1'])
  assert.equal(
    segmentDetail(merged).find((line) => line.startsWith('Programs asked')),
    'Programs asked (first play): not recorded.',
  )
})
