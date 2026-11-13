// The details window drawn on a document in Node: closed at first, opened by the panel's Details
// button, closed by its × and by Esc; open, the instruments read in full (every image timed),
// closed, what the panel read before. Its tabs stand down its left side in the engine's order;
// the Overview draws the frame's stages, a click on one opens its row in the GPU table; the GPU
// table sorts, unfolds a stage into its passes, stripes and colours its rows; the History reads a
// second under the pointer.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TimeWindow } from '../../../../../../sdk-core/src/diagnostic/frameTime.ts'
import type { StatsRow } from '../../../../../../sdk-core/src/modules/stats/report.ts'
import type { HistoryPoint } from '../../history.ts'
import { opening } from '../../stats.fixture.ts'
import { mounted } from '../mounted.fixture.ts'
import { pointAt, spanOf } from './historyPane.ts'
import { sortedRows } from './table.ts'

const stat = (mean: number) => ({
  n: 4,
  mean,
  p50: mean,
  p95: mean * 1.2,
  max: mean * 1.5,
  boundMs: 0.1,
})

/** A GPU of four stages in the pipeline's order, the geometry of two passes, the present idle. */
const gpu = (time: TimeWindow): TimeWindow['gpu'] => ({
  ...time.gpu,
  frame: stat(10),
  stages: {
    selection: { ...stat(0.5), passes: { 'Trillion3D DAG selection': stat(0.5) } },
    geometry: {
      ...stat(6),
      passes: { 'Trillion3D visibility primary': stat(4), 'Trillion3D raster binning': stat(2) },
    },
    lighting: { ...stat(3), passes: { 'Trillion3D sun light': stat(3) } },
    present: { ...stat(0), passes: {} },
  },
})

/** A panel whose window holds that GPU, read once, its details window open. */
async function opened(t: Parameters<typeof mounted>[0]) {
  const panel = mounted(t, false)
  panel.windows.time = { ...panel.windows.time, gpu: gpu(panel.windows.time) }
  await opening()
  panel.tick(1000)
  panel.openDetails()
  await opening()
  panel.tick(1000)
  return panel
}

/** The table's rows shown: each its name and its classes. */
const tableOf = (panel: ReturnType<typeof mounted>) =>
  panel
    .byClass('t3x-row', panel.byClass('t3x-table')[0])
    .map((row) => [row.children[0].textContent, row.className] as const)

test('the Details button opens the window, × and Esc close it; open it times every image, closed what the panel did', async (t) => {
  const panel = mounted(t, false)
  await opening()
  const [open] = panel.byClass('t3s-open')
  assert.equal(panel.details().hidden, true, 'closed at first')
  assert.deepEqual(panel.opened.time.at(-1), { every: 12 })
  open.dispatch('click')
  await opening()
  assert.deepEqual([panel.details().hidden, open.getAttribute('aria-expanded')], [false, 'true'])
  assert.deepEqual(panel.opened.time.at(-1), { every: 1 }, 'the time reader opened anew')
  panel.byClass('t3x-close')[0].dispatch('click')
  await opening()
  assert.deepEqual([panel.details().hidden, open.getAttribute('aria-expanded')], [true, 'false'])
  assert.deepEqual(panel.opened.time.at(-1), { every: 12 }, 'closed: the panel costs what it did')
  open.dispatch('click')
  panel.key('Escape')
  assert.equal(panel.details().hidden, true, 'Esc closes it')
  assert.equal(panel.listening('keydown'), 1)
  panel.stop()
  assert.equal(panel.listening('keydown'), 0, 'stopped, the page holds no listener of it')
})

test("its tabs stand down its left side in the engine's order, one with nothing to show hidden, the Overview first", async (t) => {
  const panel = await opened(t)
  const tabs = panel.byClass('t3x-tab')
  assert.deepEqual(
    tabs.map((tab) => [tab.textContent, tab.hidden]),
    [
      ['Overview', false],
      ['GPU', false],
      ['CPU', false],
      ['Shadows', false],
      ['Memory', false],
      ['Scene', false],
      ['Why', false],
      ['History', false],
      ['All worlds', true],
    ],
  )
  assert.equal(tabs[0].getAttribute('aria-selected'), 'true')
  const shown = panel.byClass('t3x-pane').filter((pane) => !pane.hidden)
  assert.deepEqual(
    shown.map((pane) => pane.dataset.tab),
    ['overview'],
  )
  assert.ok(
    tabs.every((tab) => tab.title),
    'each tab says what it holds',
  )
  panel.stop()
})

test('the Overview draws each GPU stage as long as its time and says the frame in words; a click on a stage opens its row', async (t) => {
  const panel = await opened(t)
  const [said] = panel.byClass('t3x-said')
  assert.match(
    said.textContent,
    /^Limited by the display's refresh — an image every refresh: the image takes 16\.70 ms, the GPU 10\.00 ms, the CPU 1\.50 ms/,
    'the frame\'s own bound, the panel\'s "Limited by" too, in a sentence of its words',
  )
  const segments = panel.byClass('t3x-seg')
  assert.deepEqual(
    segments.map((one) => one.textContent),
    [
      ...['Selection', 'Geometry', 'Lighting', 'Outside timed passes'],
      ...['Encode', 'Instruments', 'Rest of the frame'],
    ],
    "the GPU's stages with time, then the CPU's under them",
  )
  const geometry = segments.find((one) => one.textContent === 'Geometry')!
  const selection = segments.find((one) => one.textContent === 'Selection')!
  const width = (one: typeof geometry) => parseFloat(one.style.width as string)
  assert.ok(Math.abs(width(geometry) - 12 * width(selection)) < 0.1, 'as long as its time')
  assert.match(geometry.title, /^Geometry: 6\.00 ms · 60\.0 % of the image — Rasterising/)
  geometry.dispatch('click')
  const selected = panel
    .byClass('t3x-tab')
    .find((tab) => tab.getAttribute('aria-selected') === 'true')
  assert.equal(selected?.textContent, 'GPU')
  const picked = tableOf(panel).find(([name]) => name === 'Geometry')!
  assert.match(picked[1], /t3x-picked/, 'its row marked')
  panel.stop()
})

test('the GPU table: the unit in its header, the pipeline order, a stage unfolded into its passes; sorted by a figure; zebra rows, budget colours, zeros dimmed', async (t) => {
  const panel = await opened(t)
  panel.tab('GPU').dispatch('click')
  const header = panel.byClass('t3x-th')[0].children.map((cell) => cell.textContent)
  assert.deepEqual(header, [
    'Name',
    'Avg (ms)',
    'p95 (ms)',
    'Max (ms)',
    '% of image',
    'Last minute',
  ])
  const names = () => tableOf(panel).map(([name]) => name)
  assert.deepEqual(names(), [
    'Selection',
    'Geometry',
    'Lighting',
    'Present',
    'Outside timed passes',
  ])
  const row = (name: string) => tableOf(panel).find(([one]) => one === name)![1]
  assert.match(row('Geometry'), /t3x-fold/, 'a stage of two passes folds')
  assert.doesNotMatch(row('Lighting'), /t3x-fold/, 'a stage of one pass is that pass')
  assert.match(row('Present'), /t3x-dim/, 'no time: greyed')
  assert.deepEqual(
    tableOf(panel).map(([, classes]) => /t3x-z/.test(classes)),
    [false, true, false, true, false],
    'every other row striped',
  )
  const cells = panel.byClass('t3x-row', panel.byClass('t3x-table')[0])[1].children
  assert.deepEqual(
    [
      cells[1].textContent,
      cells[1].className,
      cells[2].textContent,
      cells[3].textContent,
      cells[4].textContent,
    ],
    ['6.00', 't3s-warn', '7.20', '9.00', '60.0'],
    'a mean past a quarter of the refresh is orange',
  )
  cells[0].dispatch('click')
  assert.deepEqual(names().slice(1, 4), ['Geometry', 'visibility primary', 'raster binning'])
  const pass = panel.byClass('t3x-name').find((one) => one.textContent === 'raster binning')!
  assert.deepEqual(
    [pass.style['--depth'], pass.style['--guide']],
    ['1', 'block'],
    'a guide joins it',
  )
  const [, avg] = panel.byClass('t3x-th')[0].children
  avg.dispatch('click')
  assert.equal(avg.getAttribute('aria-sort'), 'descending')
  assert.deepEqual(names(), [
    'Geometry',
    'visibility primary',
    'raster binning',
    'Lighting',
    'Selection',
    'Present',
    'Outside timed passes',
  ])
  avg.dispatch('click')
  assert.equal(avg.getAttribute('aria-sort'), 'ascending')
  assert.equal(names()[0], 'Present', 'the other way')
  const [name] = panel.byClass('t3x-th')[0].children
  for (const click of [1, 2]) {
    name.dispatch('click')
    assert.equal(name.getAttribute('aria-sort'), 'other', `the pipeline's order, click ${click}`)
    assert.deepEqual(names().slice(0, 2), ['Selection', 'Geometry'])
  }
  panel.stop()
})

test('the shadows, the memory and the scene are tables of the same row pattern, the unit in the header', async (t) => {
  const panel = await opened(t)
  panel.tab('Shadows').dispatch('click')
  const pane = panel.byClass('t3x-pane').find((one) => !one.hidden)!
  const header = panel.byClass('t3x-th', pane)[0].children.map((cell) => cell.textContent)
  assert.deepEqual(header.slice(0, 2), ['Name', 'Avg (ms)'])
  assert.ok(panel.byClass('t3x-row', pane).length > 0, 'its rows in the table')
  assert.equal(panel.byClass('t3s-row', pane).length, 0, 'none of the panel rows')
  panel.stop()
})

test("the viewer's Details button takes the keyboard to the window; a tab the page asks leaves it on the page", async (t) => {
  const asked = mounted(t, false, { tab: 'gpu' })
  await opening()
  const close = asked.byClass('t3x-close')[0]
  assert.deepEqual([asked.details().hidden, close.focused], [false, 0])
  close.dispatch('click')
  asked.byClass('t3s-open')[0].dispatch('click')
  assert.equal(close.focused, 1)
  asked.stop()
})

test('a sort ranks the rows of the sum alone: the remainder, the views beside and the measures stay after them', () => {
  const row = (key: string, value: number, extra: Partial<StatsRow> = {}): StatsRow => ({
    key,
    value,
    max: null,
    unit: 'ms',
    share: value / 10,
    ...extra,
  })
  const rows = [
    row('a', 1),
    row('rest', 9, { remainder: true }),
    row('b', 3),
    row('views', 8, { share: null }),
    row('cpuFrame', 7, { profile: true, share: null }),
  ]
  const keys = (column: 'name' | 'avg', descending: boolean) =>
    sortedRows(rows, { column, descending }).map(({ key }) => key)
  assert.deepEqual(keys('name', false), ['a', 'rest', 'b', 'views', 'cpuFrame'])
  assert.deepEqual(keys('avg', true), ['b', 'a', 'rest', 'views', 'cpuFrame'])
})

test('the History draws the seconds kept and reads the one under the pointer; nothing kept, it says so', async (t) => {
  const panel = mounted(t, false)
  panel.tab('History').dispatch('click')
  const [read] = panel.byClass('t3x-read')
  assert.equal(read.textContent, 'Nothing read yet')
  panel.windows.time = { ...panel.windows.time, gpu: gpu(panel.windows.time) }
  await opening()
  panel.tick(1000)
  panel.tick(1000)
  const [chart] = panel.byClass('t3x-chart')
  chart.dispatch('pointermove', { offsetX: chart.clientWidth })
  assert.match(
    read.textContent,
    /^\d+ s ago · image 16\.70 ms \(max 16\.70\) · GPU 10\.00 ms · CPU 1\.50 ms$/,
  )
  chart.dispatch('pointerleave')
  assert.equal(read.textContent, '')
  panel.stop()
})

test('a pointer across the History reads the second under it by its time: a second never read is a gap', () => {
  const span = { from: 0, to: 300_000 }
  // Read at 297, 298 and 300 s: the 299th never was (the display paused).
  const points = [297_000, 298_000, 300_000].map((at) => ({ at }) as HistoryPoint)
  assert.equal(pointAt(points, 300, 300, span)?.at, 300_000)
  assert.equal(pointAt(points, 298, 300, span)?.at, 298_000)
  assert.equal(pointAt(points, 299.4, 300, span)?.at, 300_000, 'the nearest within a second')
  assert.equal(pointAt(points, 100, 300, span), null, 'two minutes back: none kept')
  assert.equal(pointAt([], 300, 300, span), null)
})

test('a drag across the History zooms on the span it covers, never under five seconds; a press is no zoom', () => {
  const span = { from: 0, to: 300_000 }
  assert.deepEqual(spanOf(span, [200, 100], 300), { from: 100_000, to: 200_000 })
  assert.deepEqual(spanOf(span, [150, 150.5], 300), null)
  assert.deepEqual(spanOf(span, [150, 154], 300), { from: 149_500, to: 154_500 })
})
