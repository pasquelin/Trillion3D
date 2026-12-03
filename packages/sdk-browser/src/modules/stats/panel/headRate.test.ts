// The header's rate is the last image shown's, never a mean: 1000 over its real interval from the
// image shown before it, written as it lands, not at the panel's tick. Everything else — the
// header's ms, its CPU · GPU, every summary line — is the window's, written at the panel's tick: an
// image shown between two window reads moves none of it. A window of images drawn and all
// withheld (a world opening) shows no rate and says they are withheld.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { TimeWindow } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'
import { opening } from '../stats.fixture.ts'
import { mounted, shownLines } from './mounted.fixture.ts'

type Panel = ReturnType<typeof mounted>

/** The header's rate, its ms and its first tag. */
const headOf = (panel: Panel) => {
  const [, rate, , ms, , tags] = panel.byClass('t3s-head')[0].children
  return [rate.textContent, ms.textContent, tags.children[0].textContent]
}

/** Everything the panel writes but the rate: the header's text past it, and every summary line. */
const allButRate = (panel: Panel) => {
  const [, , ...head] = panel.byClass('t3s-head')[0].children
  const lines = shownLines(panel.byClass('t3s-line', panel.byClass('t3s-sum')[0]))
  return [head.map((part) => part.textContent), lines]
}

/** The summary line whose label starts with `label`: its value. */
const lineValue = (panel: Panel, label: string) =>
  shownLines(panel.byClass('t3s-line', panel.byClass('t3s-sum')[0])).find(([name]) =>
    name.startsWith(label),
  )?.[1]

/** A panel open, its first time window read and drawn: what an image shown writes from then on. */
async function drawn(t: Parameters<typeof mounted>[0]) {
  const panel = mounted(t, false)
  await opening()
  panel.tick(1000)
  return panel
}

/** One image shown, `intervalMs` after the image before, with `more` of its metrics. */
const shown = (panel: Panel, intervalMs: number, more: Partial<FrameMetrics> = {}) =>
  panel.frame(false, { frameVerdict: 'drawn', rafIntervalMs: intervalMs, ...more })

test("the header's rate is the last image shown's, written as it lands: never a mean", async (t) => {
  const panel = await drawn(t)
  const rates = [16, 16, 120, 16].map((ms) => (shown(panel, ms), headOf(panel)[0]))
  assert.deepEqual(rates, ['63', '63', '8', '63'], 'each image its own, with no tick between')
  panel.tick()
  assert.equal(headOf(panel)[0], '63', 'the tick writes the same image, no mean')
  panel.stop()
})

test("an image shown moves nothing but the rate: the header's ms and every line stay the window's", async (t) => {
  const panel = await drawn(t)
  const before = allButRate(panel)
  for (const ms of [16, 120, 40]) shown(panel, ms, { cpuFrameMs: 9, gpuFrameMs: 30 })
  assert.deepEqual(allButRate(panel), before, 'between two window reads: as they were')
  panel.tick()
  assert.deepEqual(allButRate(panel), before, "the panel's tick: the same window, the same text")
  assert.deepEqual(headOf(panel).slice(1), ['16.67', ''], "the window's time per image shown")
  assert.equal(lineValue(panel, 'Frame'), '16.70 ms', "the window's mean interval")
  panel.stop()
})

test('an image shown after withheld ones: its rate is over the time from the image shown before', async (t) => {
  const panel = await drawn(t)
  shown(panel, 16.7)
  for (let i = 0; i < 3; i++) panel.frame(false, { frameVerdict: 'withheld', rafIntervalMs: 16.7 })
  assert.equal(headOf(panel)[0], '60', 'a withheld image writes nothing')
  shown(panel, 16.7)
  assert.equal(headOf(panel)[0], '15', 'four refreshes since the image shown before')
  panel.stop()
})

/** The panel's window with its frame's `shown` images and their rate. */
const shownWindow = (time: TimeWindow, shown: number, shownRate: number | null): TimeWindow => ({
  ...time,
  frame: { ...time.frame, held: 0, shown, shownRate },
})

test('a window of withheld images alone shows no rate and says they are withheld', async (t) => {
  const panel = await drawn(t)
  panel.windows.time = shownWindow(panel.windows.time, 0, null)
  for (let i = 0; i < 4; i++) {
    panel.frame(false, { frameVerdict: 'withheld', rafIntervalMs: 16.7 })
    panel.tick()
  }
  assert.deepEqual(headOf(panel), ['—', '—', 'withheld'], 'no rate, no ms: nothing was shown')
  assert.equal(lineValue(panel, 'Frame'), '16.70 ms', 'what computing an image costs stays')
  assert.equal(lineValue(panel, 'Screen'), '—', 'no image stayed on screen')
  assert.equal(lineValue(panel, 'Limited by'), '—', 'the display bounds no image withheld')
  panel.stop()
})

test('paused, an image shown writes nothing: the rate stays the one the display froze on', async (t) => {
  const panel = await drawn(t)
  shown(panel, 20)
  panel
    .byClass('t3s-ctl')
    .find((button) => /Pause/.test(button.textContent))!
    .dispatch('click')
  shown(panel, 40)
  panel.tick()
  assert.equal(headOf(panel)[0], '50')
  panel.stop()
})

test("each image's write is the panel's own time, counted with its ticks", async (t) => {
  const panel = await drawn(t)
  panel.tick()
  const before = panel.instruments!.report.asked.panel!.n
  for (let i = 0; i < 10; i++) shown(panel, 16.7)
  panel.tick()
  assert.equal(
    panel.instruments!.report.asked.panel!.n,
    before + 10,
    'a second of ticks, as before, and ten images',
  )
  panel.stop()
})
