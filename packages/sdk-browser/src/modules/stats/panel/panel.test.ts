// The stats panel drawn on a document in Node: a still view says so, every summary line laid out
// whatever the frame; the image strip stands on every tab, on the sparkline's time axis; pointing
// at a cell names that image and reads it; a tab the page asks opens the details window on it,
// never kept as the viewer's; a fault of a viewer's read is kept as a tick's, and a mount that
// fails leaves nothing behind.
import test from 'node:test'
import assert from 'node:assert/strict'
import { statsParts } from '../../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { StatsWords } from '../../../../../sdk-core/src/modules/stats/words.ts'
import { fileStats } from '../filed.ts'
import { instrumentedWorld, opening, timeImage, whyImage, whyWindow } from '../stats.fixture.ts'
import { installDocument } from './dom.fixture.ts'
import { mounted, shownLines } from './mounted.fixture.ts'
import { mountStats } from './panel.ts'

/** The summary's lines shown, each its label, value and whether the value is a dim dash. */
const summaryOf = (panel: ReturnType<typeof mounted>) => {
  const lines = panel.byClass('t3s-line', panel.byClass('t3s-sum')[0])
  return shownLines(lines).map(([label, value], i) => [
    label,
    value,
    lines[i].children[1].className === 't3s-none',
  ])
}

test('a still view says so on its own line, its label left, its value right; a time not measured is a dim dash on its line', (t) => {
  const panel = mounted(t, true)
  const lines = summaryOf(panel)
  assert.deepEqual(lines[0], ['Still view', 'nothing drawn', false])
  assert.deepEqual(
    lines.find(([label]) => label === 'Frame'),
    ['Frame', '—', true],
    'the frame line stays, a dim dash',
  )
  panel.stop()
})

test('the summary keeps its lines from a still view to a drawn one: none comes or goes', async (t) => {
  const panel = mounted(t, true)
  const still = summaryOf(panel)
  assert.equal(panel.byClass('t3s-line', panel.byClass('t3s-sum')[0]).length, still.length)
  for (let i = 0; i < 8; i++) panel.frame(false)
  await opening()
  panel.tick(1000)
  const drawn = summaryOf(panel)
  assert.deepEqual(
    drawn.map(([label]) => label),
    still.map(([label]) => label),
    'the same lines, in the same order',
  )
  assert.deepEqual(drawn[0], ['Still view', '—', true], 'the still line a dim dash once drawn')
  assert.deepEqual(drawn.find(([label]) => label === 'Frame')?.slice(1), ['16.70 ms', false])
  panel.stop()
})

test('the why reader reads while the panel is open, on every tab, for the strip; folded it closes', async (t) => {
  const panel = mounted(t, false)
  await opening()
  assert.equal(panel.opened.why, 1, 'opened on the GPU tab: the strip stands on every tab')
  panel.byClass('t3s-head')[0].dispatch('click')
  panel.tick()
  assert.equal(panel.counted.whyClosed, 1, "a fold closes it at the next tick, the header's alone")
  panel.stop()
})

test("the strip stands under the sparkline on its time axis: an image's cell under its quarter second, pointing at one names it and reads it", async (t) => {
  const panel = mounted(t, false)
  await opening()
  panel.windows.time = {
    ...panel.windows.time,
    images: [timeImage(4, 'drawn', 8), timeImage(5, 'still', 9)],
  }
  panel.tick(1000)
  panel.windows.why = whyWindow([whyImage(4), whyImage(5, 'still', null, [])])
  panel.tick()
  panel.windows.why = null
  const [strip] = panel.byClass('t3s-strip')
  const [spark] = panel.byClass('t3s-spark')
  assert.equal(strip.parent, spark.parent, 'in the fixed block beside the sparkline')
  assert.equal(strip.width, 119 * 16, 'one slot between each two of its points')
  panel.tab('Why').dispatch('click')
  const value = (key: string) =>
    panel.byClass('t3s-row').find((row) => row.dataset.key === `why/${key}`)!.children[1]
      .textContent
  assert.deepEqual([value('image.frame'), value('image.gpuMs')], ['5', '9.00'], 'the last image')
  assert.equal(value('image.verdict'), 'still', "the verdict in the panel's words")
  // The newest slot spans the last quarter second, between the last two points of the sparkline.
  strip.clientWidth = 476
  strip.dispatch('pointermove', { offsetX: 473.5 })
  assert.deepEqual(
    [value('image.frame'), value('image.gpuMs')],
    ['4', '8.00'],
    'the one pointed at',
  )
  assert.equal(strip.title, 'drawn · viewMoved · viewMoved', 'named in the hint')
  strip.dispatch('pointermove', { offsetX: 200 })
  assert.equal(value('image.frame'), '5', 'a slot of no image points at none')
  strip.dispatch('pointerleave')
  assert.match(strip.title, /^One cell per image/)
  panel.stop()
})

test("a tab the page asks opens the details window on it for this mount, never kept as the viewer's", (t) => {
  const kept = new Map<string, string>()
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    },
  })
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'localStorage', before)
    else delete (globalThis as { localStorage?: unknown }).localStorage
  })
  const panel = mounted(t, false, { tab: 'why' })
  const selected = () =>
    panel.byClass('t3x-tab').find((one) => one.getAttribute('aria-selected') === 'true')!
      .textContent
  assert.equal(panel.details().hidden, false, 'the details window opened')
  assert.equal(selected(), 'Why')
  const row = panel.byClass('t3s-row').find((one) => one.dataset.key === 'why/why.roles')
  assert.ok(row, "the Why tab's rows")
  panel.byClass('t3s-head')[0].dispatch('click')
  const saved = () => JSON.parse([...kept.values()].at(-1)!).tab
  assert.equal(saved(), 'overview', "a fold keeps the layout, the viewer's tab in it: the default")
  panel.byClass('t3s-head')[0].dispatch('click')
  panel.tab('CPU').dispatch('click')
  assert.equal(saved(), 'cpu', "the viewer's own choice is kept")
  panel.stop()
})

test("the summary's hints hold the frame's details: counts, bounds, held, stutters, the clocks' steps", async (t) => {
  const panel = mounted(t, false)
  await opening()
  panel.tick(1000)
  const hint = (label: string) =>
    panel
      .byClass('t3s-line')
      .find((line) => line.children[0].textContent === label)!
      .getAttribute('title')!
  assert.match(
    hint('Frame'),
    /p50 16\.70 ms = 1 × 16\.67 ms · p95 16\.70 ms · n 4 · held 1 · stutters 0/,
  )
  assert.match(hint('GPU'), /n 4 · ±0\.10 ms · sampled 1 · dropped 0 · GPU timer 100\.0 µs/)
  assert.match(hint('CPU'), /n 4 · ±0\.01 ms · CPU clock 5\.0 µs/)
  const limited = panel
    .byClass('t3s-line')
    .find((line) => line.children[0].textContent === 'Limited by')!
  assert.equal(limited.children[1].textContent, 'display refresh', "the frame's own bound")
  assert.match(hint('Limited by'), /An image every refresh: the display's own rate/)
  panel.stop()
})

test("a script reads the instruments' last windows, each with its options, and what was asked", async (t) => {
  const panel = mounted(t, false)
  panel.windows.why = whyWindow([whyImage(4)])
  panel.tab('Why').dispatch('click')
  await opening()
  panel.tick(1000)
  const { report } = panel.instruments!
  assert.equal(report.schema, 'trillion3d-stats/3')
  assert.equal(report.quality, null, 'a world with no quality says none')
  assert.deepEqual(report.readers, { why: 'reading', time: 'reading' })
  assert.deepEqual(report.missing, [])
  assert.deepEqual(report.world, { index: 0, count: 1, waiting: false })
  assert.equal(report.why.at(-1), panel.windows.why, 'the why window as the engine gave it')
  assert.deepEqual(
    report.time.at(-1)?.options,
    { every: 1 },
    'the details window open: every image timed',
  )
  assert.equal(report.asked.drawStill, false)
  assert.equal(panel.instruments!.read().time?.frame.rate, 60)
  panel.stop()
})

test("the panel's own time counts the reads and draws the pointer asks between ticks", async (t) => {
  const panel = mounted(t, false)
  panel.tab('Why').dispatch('click')
  await opening()
  panel.tick(750)
  // The images of the last quarter second, under the strip's newest slot.
  panel.windows.why = whyWindow([whyImage(4), whyImage(5)])
  panel.tick(250)
  const [strip] = panel.byClass('t3s-strip')
  strip.clientWidth = 476
  strip.dispatch('pointermove', { offsetX: 473.5 })
  strip.dispatch('pointerleave')
  panel.tick(250)
  panel.tick(250)
  // Shown at the last tick, the second before it: three ticks, then a tick and the two pointings'
  // reads and draws — 6 spans, ± a 5 µs clock step each.
  const cost = panel.byClass('t3s-row').find((row) => row.dataset.key === 'why/why.panelCost')!
  assert.match(cost.getAttribute('title')!, /n 6 · ±0\.03 ms/)
  panel.stop()
})

test("a fault of a read or draw a viewer's click asks is kept as a tick's: said once, shown, never thrown to the page", (t) => {
  const said = t.mock.method(console, 'error', () => {})
  // Words whose tables' column names cannot be read: the first table drawn throws.
  const words = new Proxy({} as StatsWords, {
    get(_, key) {
      if (String(key).startsWith('table.')) throw new Error('no words for the table')
      return undefined
    },
  })
  const panel = mounted(t, false, { words })
  assert.doesNotThrow(() => panel.tab('Memory').dispatch('click'))
  assert.doesNotThrow(() => panel.tab('Scene').dispatch('click'))
  assert.equal(said.mock.callCount(), 1, 'said once on the console')
  assert.equal(panel.instruments!.report.fault, 'no words for the table', "on the controls' line")
  panel.stop()
})

test('a mount that fails half way leaves nothing on the page: no element, listener or watch', (t) => {
  const scope = globalThis as { ResizeObserver?: unknown }
  const before = scope.ResizeObserver
  // The sparkline's watch, then the frame's: the last thing the mount does is watch the panel.
  let made = 0,
    observed = 0,
    disconnected = 0
  scope.ResizeObserver = class {
    constructor() {
      made++
    }
    observe() {
      if (++observed === 3) throw new Error('the panel cannot be watched')
    }
    disconnect() {
      disconnected++
    }
  }
  const page = installDocument()
  t.after(() => {
    scope.ResizeObserver = before
    page.restore()
  })
  const { world, frame } = instrumentedWorld()
  const parts = statsParts(undefined)
  const filed = fileStats(world, parts)
  frame()
  assert.throws(
    () =>
      mountStats(page.body as unknown as HTMLElement, filed, parts, undefined, {
        corner: 'bottom-left',
      }),
    /cannot be watched/,
  )
  filed.stop()
  assert.deepEqual(page.body.children, [], 'its elements removed')
  assert.deepEqual(
    [page.listening('visibilitychange'), page.listening('keydown')],
    [0, 0],
    "the clock's and the details window's listeners taken off",
  )
  assert.deepEqual([made, disconnected], [2, 2], 'every watch it made stopped')
})
