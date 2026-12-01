// The header's rate and time are the last image shown, never a mean: each image's own interval
// from the image shown before it, written as it lands, not at the panel's tick; the summary's lines
// say that same image, the GPU the timer's last sample, marked when it is an earlier image's. A
// window of images drawn and all withheld (a world opening) shows no rate and says they are
// withheld; the screen and a display bound say nothing, as no image reached the display.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { opening } from '../stats.fixture.ts'
import { mounted, shownLines } from './mounted.fixture.ts'

type Panel = ReturnType<typeof mounted>

/** The header's rate, its ms and its first tag. */
const headOf = (panel: Panel) => {
  const [, rate, , ms, , tags] = panel.byClass('t3s-head')[0].children
  return [rate.textContent, ms.textContent, tags.children[0].textContent]
}

/** The header's tag of a GPU time an earlier image's. */
const lastTag = (panel: Panel) => panel.byClass('t3s-head')[0].children[5].children[1].textContent

/** The summary's lines shown, each its label and value. */
const linesOf = (panel: Panel) => shownLines(panel.byClass('t3s-line', panel.byClass('t3s-sum')[0]))

/** The summary line whose label starts with `label`: its value. */
const lineValue = (panel: Panel, label: string) =>
  linesOf(panel).find(([name]) => name.startsWith(label))?.[1]

/** A panel open, its first report drawn: what an image shown writes from then on. */
async function drawn(t: Parameters<typeof mounted>[0]) {
  const panel = mounted(t, false)
  await opening()
  panel.tick()
  return panel
}

/** One image shown, `intervalMs` after the image before, with `more` of its metrics. */
const shown = (panel: Panel, intervalMs: number, more: Partial<FrameMetrics> = {}) =>
  panel.frame(false, { frameVerdict: 'drawn', rafIntervalMs: intervalMs, ...more })

test('the header is the last image shown, written as it lands: its own time, never a mean', async (t) => {
  const panel = await drawn(t)
  for (const ms of [16, 16, 120, 16]) {
    shown(panel, ms)
    assert.deepEqual(
      headOf(panel),
      [String(Math.round(1000 / ms)), ms.toFixed(2), ''],
      `the image of ${ms} ms, with no tick between`,
    )
  }
  panel.tick()
  assert.deepEqual(headOf(panel), ['63', '16.00', ''], 'the tick writes the same image, no mean')
  panel.stop()
})

test('an image shown after withheld ones: its time is from the image shown before, theirs summed in', async (t) => {
  const panel = await drawn(t)
  shown(panel, 16.7)
  for (let i = 0; i < 3; i++) panel.frame(false, { frameVerdict: 'withheld', rafIntervalMs: 16.7 })
  assert.deepEqual(headOf(panel), ['60', '16.70', ''], 'a withheld image writes nothing')
  shown(panel, 16.7)
  assert.deepEqual(
    headOf(panel),
    ['15', '66.80', ''],
    'four refreshes since the image shown before',
  )
  panel.stop()
})

test('the lines say the image of the header; the GPU the last image timed, marked when earlier', async (t) => {
  const panel = await drawn(t)
  const gpuPassMs = { frame: 5, totalMs: 9.5, passes: [] }
  shown(panel, 16.7, { frame: 5, gpuFrameMs: 9.5, gpuIdleMs: 0.4, gpuPassMs })
  assert.deepEqual(
    [lineValue(panel, 'GPU'), lineValue(panel, 'GPU idle')],
    ['9.50 ms', '0.40 ms'],
    'the image timed is the one shown',
  )
  assert.ok(
    linesOf(panel).some(([label]) => label === 'GPU'),
    'its own: no mark',
  )
  shown(panel, 120, { frame: 6, cpuFrameMs: 3 })
  assert.deepEqual(headOf(panel), ['8', '120.00', ''])
  assert.equal(lastTag(panel), 'last', "the header's GPU time an earlier image's")
  assert.equal(lineValue(panel, 'Frame'), '120.00 ms', "the header's image")
  assert.equal(lineValue(panel, 'CPU'), '3.00 ms')
  assert.equal(lineValue(panel, 'Beyond'), '110.50 ms', 'its interval less the busier processor')
  assert.equal(lineValue(panel, 'Screen'), '1 image / 7 refreshes')
  assert.equal(lineValue(panel, 'Limited by'), 'display pacing')
  assert.ok(
    linesOf(panel).some(([label, value]) => label === 'GPU · last' && value === '9.50 ms'),
    "the GPU line says it is the last image timed, the timer's own time",
  )
  shown(panel, 16.7, { frame: 7 })
  assert.equal(lineValue(panel, 'Frame'), '16.70 ms', 'the next image, at once')
  assert.equal(lineValue(panel, 'Screen'), '1 image / 1 refreshes')
  panel.stop()
})

test('images drawn and all withheld for a window show no rate and say they are withheld', async (t) => {
  const panel = await drawn(t)
  for (let i = 0; i < 6; i++) {
    panel.tick()
    panel.frame(false, { frameVerdict: 'withheld', rafIntervalMs: 16.7, cpuFrameMs: 2 })
  }
  panel.tick()
  assert.deepEqual(headOf(panel), ['—', '—', 'withheld'], 'no rate, no ms: nothing was shown')
  assert.equal(lineValue(panel, 'Frame'), '16.70 ms', 'what computing the last image cost stays')
  assert.equal(lineValue(panel, 'CPU'), '2.00 ms')
  assert.equal(lineValue(panel, 'Screen'), '—', 'no image stayed on screen')
  assert.equal(lineValue(panel, 'Limited by'), '—', 'the display bounds no image withheld')
  shown(panel, 16.7)
  assert.deepEqual(headOf(panel), ['9', '116.90', ''], 'the first image shown, at once')
  panel.stop()
})

test('paused, an image shown writes nothing: the header stays on the image the display froze on', async (t) => {
  const panel = await drawn(t)
  shown(panel, 20)
  panel
    .byClass('t3s-ctl')
    .find((button) => /Pause/.test(button.textContent))!
    .dispatch('click')
  shown(panel, 40)
  panel.tick()
  assert.deepEqual(headOf(panel).slice(0, 2), ['50', '20.00'])
  panel.stop()
})

test("each image's write is the panel's own time, counted with its ticks", async (t) => {
  const panel = await drawn(t)
  panel.tick()
  const before = panel.instruments!.report.asked.panel!.n
  for (let i = 0; i < 10; i++) shown(panel, 16.7)
  panel.tick()
  assert.equal(panel.instruments!.report.asked.panel!.n, before + 11, 'ten images and a tick')
  panel.stop()
})
