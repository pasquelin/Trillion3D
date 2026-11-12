// The stats panel's instruments: the time read lightly unless its viewer asks more, the why
// instrument read only while the panel is open, the viewer's asks carried by the windows read.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  collectorOver,
  instrumentedWorld,
  opening,
  timeImage,
  whyImage,
  whyWindow,
} from './stats.fixture.ts'
import { lazyReader } from './lazyReader.ts'
import { collectStats } from './collect.ts'
import { fileStats } from './filed.ts'
import { statsParts } from '../../../../sdk-core/src/modules/stats/descriptor.ts'

test('a folded panel whose viewer asks nothing reads the time lightly and never opens the why reader', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { world, opened, frame } = instrumentedWorld()
  const { collector, stop } = collectorOver(world, frame)
  for (const tab of ['gpu', 'why', 'scene'] as const) {
    collector.report(false, tab)
    await opening()
    now += 1000
  }
  stop()
  assert.deepEqual(opened.time, [{ every: 12 }], 'one reader, one image in twelve, no still drawn')
  assert.equal(opened.why, 0, 'no why reader: its frames record nothing')
})

test('the why reader reads while the panel is open, on every tab, its section built for the why tab alone; a fold closes it at once', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { world, opened, counted, windows, frame } = instrumentedWorld()
  windows.why = whyWindow([whyImage(4)])
  const { collector, stop } = collectorOver(world, frame)
  collector.report(true, 'gpu')
  await opening()
  assert.equal(opened.why, 1, 'opened on the GPU tab: the image strip stands on every tab')
  now += 250
  const gpu = collector.report(true, 'gpu')!
  assert.deepEqual(
    [gpu.strip?.length, gpu.sections.find((one) => one.id === 'why')?.rows.length],
    [1, 0],
    "the strip, not the section's rows",
  )
  now += 250
  collector.report(true, 'why')
  assert.equal(counted.whyClosed, 0, 'another tab keeps it')
  now += 250
  collector.report(false, 'why')
  assert.deepEqual([opened.why, counted.whyClosed], [1, 1], 'folded it closes')
  stop()
})

test("the viewer's sampling and still pose open the time reader again with them, and its window says them", async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { world, opened, counted, frame } = instrumentedWorld()
  const { collector, stop } = collectorOver(world, frame)
  collector.report(true, 'gpu')
  await opening()
  Object.assign(collector.ask, { every: 1, drawStill: true })
  collector.refresh()
  assert.equal(counted.timeClosed, 1, 'the light reader closed at once')
  collector.report(true, 'gpu')
  await opening()
  now += 1000
  collector.report(true, 'gpu')
  assert.deepEqual(opened.time.at(-1), { every: 1, drawStill: true })
  assert.deepEqual(collector.windows().time?.options, { every: 1, drawStill: true })
  stop()
})

test("a refresh that leaves the time reader's options as they were keeps it open; one that changes them opens it again, the last window's figures standing till it reads", async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { world, opened, counted, frame } = instrumentedWorld()
  const { collector, stop } = collectorOver(world, frame)
  collector.report(true, 'gpu')
  await opening()
  now += 1000
  assert.equal(collector.report(true, 'gpu')?.summary.frameMs, 16.7)
  collector.ask.role = 'planarReflection'
  collector.refresh()
  assert.equal(counted.timeClosed, 0, 'nothing the time reader reads with changed')
  collector.ask.details = true
  collector.refresh()
  assert.deepEqual([counted.timeClosed, collector.timed()], [1, { every: 1 }])
  now += 250
  const reopened = collector.report(true, 'gpu')!
  await opening()
  assert.deepEqual(opened.time.at(-1), { every: 1 }, 'opened again with the options in force')
  assert.equal(reopened.summary.frameMs, 16.7, 'the last window stands meanwhile: no dash')
  stop()
})

test("the viewer's sampling holds whatever the details window: the panel's own cadence only while none is chosen", (t) => {
  t.mock.method(performance, 'now', () => 0)
  const { world, frame } = instrumentedWorld()
  const { collector, stop } = collectorOver(world, frame)
  const every = (asked: number | null, details: boolean) => {
    Object.assign(collector.ask, { every: asked, details })
    return collector.timed().every
  }
  assert.deepEqual(
    [every(null, false), every(null, true), every(12, true), every(3, false)],
    [12, 1, 12, 3],
    'none chosen: 1 in 12, every image with the details; 1 in 12 chosen stays so',
  )
  stop()
})

test('the why tab counts by view role, the counted names first, the others greyed; an image reads its own time', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { world, windows, frame } = instrumentedWorld()
  windows.why = whyWindow([whyImage(4), whyImage(5, 'drawn', 'forced', [])])
  windows.time = { ...windows.time, images: [timeImage(4, 'drawn', 8), timeImage(5, 'drawn', 9)] }
  const { collector, stop } = collectorOver(world, frame)
  collector.report(true, 'why')
  await opening()
  now += 1000
  const report = collector.report(true, 'why')!
  const rows = report.sections.find((section) => section.id === 'why')!.rows
  const row = (key: string) => rows.find((one) => one.key === key)!
  assert.deepEqual(
    row('why.roles').children!.map((one) => [one.key, one.value]),
    [
      ['role.main', 2],
      ['role.planarReflection', 1],
    ],
  )
  const verdicts = row('why.verdicts').children!
  assert.deepEqual(
    [verdicts[0].key, verdicts[0].value, verdicts[0].faint],
    ['verdict.drawn', 2, false],
  )
  assert.ok(
    verdicts.slice(1).every((one) => one.value === 0 && one.faint),
    'the zeros greyed',
  )
  assert.equal(report.strip?.length, 2, "the strip holds the main view's images")
  assert.deepEqual([row('image.frame').value, row('image.because').text], [5, 'forced'])
  assert.equal(row('image.gpuMs').value, 9, "the last image's own time")
  assert.deepEqual(
    ['image.gpuMs', 'image.cpuMs', 'image.waitMs'].map((key) => row(key).detail),
    [
      { n: 1, boundMs: 0.1 },
      { n: 1, boundMs: 0.005 },
      { n: 1, boundMs: 0.005 + 0.1 },
    ],
    "each time with its bound: the window's GPU bound, a CPU clock step, the two for the wait",
  )
  collector.select(report.strip![0])
  const pointed = collector.report(true, 'why')!.sections.find((one) => one.id === 'why')!.rows
  assert.equal(pointed.find((one) => one.key === 'image.gpuMs')!.value, 8, 'the image pointed at')
  assert.deepEqual(
    [row('why.sinceChange').value, row('why.sinceChange').target, row('why.sinceChange').text],
    [3, 12, undefined],
    'a count against what it must reach: both numbers, no text',
  )
  stop()
})

test("the why tab shows the main view's images held empty by answer, the answer holding it, the programs asked late with the last one's label, and the images cut at their fills with their parts", async () => {
  const { world, frame } = instrumentedWorld()
  const { collector, stop } = collectorOver(world, frame)
  frame(false, {
    heldEmptyByAnswer: { pipelines: 2, 'targets in flight': 1 },
    heldOn: 'pipelines',
    programsAskedLate: 2,
    lastProgramAskedLate: 'a shape program',
    imagesCut: 3,
    imageCutParts: 10,
  })
  collector.report(true, 'why')
  await opening()
  const rows = collector.report(true, 'why')!.sections.find((one) => one.id === 'why')!.rows
  const row = (key: string) => rows.find((one) => one.key === key)!
  const held = row('why.heldEmpty')
  assert.deepEqual(
    [held.value, held.children![0].key, held.children![0].value, row('why.heldOn').text],
    [3, 'answer.pipelines', 2, 'pipelines'],
  )
  assert.deepEqual(
    [row('why.programsAskedLate').value, row('why.programsAskedLate').text],
    [2, '2 (a shape program)'],
    'the count shown with the label, never replaced by it',
  )
  assert.deepEqual([row('why.imagesCut').value, row('why.imageCutParts').value], [3, 10])
  stop()
})

test('a paused display reads no window: its figures stay as they stood', async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { world, counted, frame } = instrumentedWorld()
  const { collector, stop } = collectorOver(world, frame)
  collector.report(true, 'why')
  await opening()
  collector.ask.paused = true
  now += 1000
  collector.report(true, 'why')
  assert.deepEqual([counted.timeReads, counted.whyReads], [0, 0])
  collector.ask.paused = false
  collector.refresh()
  collector.report(true, 'why')
  assert.deepEqual([counted.timeReads, counted.whyReads], [1, 1], 'played again, read again')
  stop()
})

test("a reader says where it stands: missing from the world's build, refused, reading", async () => {
  assert.equal(lazyReader(undefined).state(), 'missing')
  const refused = lazyReader(() => Promise.reject(new Error('family refused')))
  refused.keepOpen(0)
  await opening()
  assert.equal(refused.state(), 'failed')
  refused.stop()
  const read = lazyReader(() => ({ read: () => 1, close() {} }))
  read.keepOpen(0)
  assert.equal(read.state(), 'opening')
  await opening()
  assert.equal(read.state(), 'reading')
  read.release()
  assert.equal(read.state(), 'closed', 'released at once')
  read.stop()
})

test("the report keeps the minute's windows; the why window stays once the panel is folded", async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const { world, windows, frame } = instrumentedWorld()
  windows.why = whyWindow([whyImage(4)])
  const { collector, stop } = collectorOver(world, frame)
  collector.report(true, 'why')
  await opening()
  for (let k = 0; k < 4; k++) {
    now += 1000
    collector.report(true, 'why')
  }
  now += 250
  collector.report(false, 'gpu')
  assert.deepEqual(
    [collector.kept().why.length, collector.kept().time.length],
    [4, 4],
    'every window read, as the engine gave it',
  )
  assert.equal(collector.windows().why, windows.why, 'the panel folded, its last window stays')
  collector.reset()
  assert.deepEqual(collector.windows(), { why: null, time: null }, 'a reset empties them')
  stop()
})

test("the world control reads the page's world chosen, waits for its frame, and gives it back once gone", async (t) => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const first = instrumentedWorld(),
    second = instrumentedWorld()
  let page = [first.world, second.world]
  const parts = statsParts(undefined)
  const filed = fileStats(first.world, parts)
  first.frame()
  const collector = collectStats(filed, parts, () => page)
  collector.report(true, 'why')
  await opening()
  collector.watchAt(1)
  assert.deepEqual(collector.world(), { index: 1, count: 2, waiting: true })
  assert.equal(collector.report(true, 'why'), null, 'no frame of it yet: nothing to report')
  second.frame()
  now += 250
  assert.equal(collector.report(true, 'why')?.summary.worldIndex, 1)
  await opening()
  assert.deepEqual(
    [first.counted.whyClosed, first.counted.timeClosed, second.opened.why],
    [1, 1, 1],
    "the first world's readers closed, the second's opened",
  )
  page = [first.world]
  now += 250
  collector.report(true, 'why')
  assert.deepEqual(collector.world(), { index: 0, count: 1, waiting: false }, 'its own world again')
  collector.stop()
  filed.stop()
})
