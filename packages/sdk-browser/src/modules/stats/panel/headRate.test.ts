// The header's rate is the images a person was shown: a window of images drawn and all withheld
// (a world opening) shows no rate and says they are withheld; the cost lines keep their times, the
// screen and a display bound say nothing, as no image reached the display.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { TimeWindow } from '../../../../../sdk-core/src/diagnostic/frameTime.ts'
import { opening } from '../stats.fixture.ts'
import { mounted, shownLines } from './mounted.fixture.ts'

/** The header's rate, its ms and its first tag. */
const headOf = (panel: ReturnType<typeof mounted>) => {
  const [, rate, , ms, , tags] = panel.byClass('t3s-head')[0].children
  return [rate.textContent, ms.textContent, tags.children[0].textContent]
}

/** The summary line whose label starts with `label`: its value. */
const lineValue = (panel: ReturnType<typeof mounted>, label: string) =>
  shownLines(panel.byClass('t3s-line', panel.byClass('t3s-sum')[0])).find(([name]) =>
    name.startsWith(label),
  )?.[1]

/** The panel's window with its frame's `shown` images and their rate. */
const shownWindow = (time: TimeWindow, shown: number, shownRate: number | null): TimeWindow => ({
  ...time,
  frame: { ...time.frame, held: 0, shown, shownRate },
})

test('a window of withheld images alone shows no rate and says they are withheld', async (t) => {
  const panel = mounted(t, false)
  await opening()
  panel.windows.time = shownWindow(panel.windows.time, 0, null)
  panel.tick(1000)
  assert.deepEqual(headOf(panel), ['—', '—', 'withheld'], 'no rate, no ms: nothing was shown')
  assert.equal(lineValue(panel, 'Frame'), '16.70 ms', 'what computing an image costs stays')
  assert.equal(lineValue(panel, 'Screen'), '—', 'no image stayed on screen')
  assert.equal(lineValue(panel, 'Limited by'), '—', 'the display bounds no image withheld')
  panel.stop()
})

test('a window of shown images shows their rate and their time', async (t) => {
  const panel = mounted(t, false)
  await opening()
  panel.windows.time = shownWindow(panel.windows.time, 60, 60)
  panel.tick(1000)
  assert.deepEqual(headOf(panel), ['60', '16.67', ''])
  assert.equal(lineValue(panel, 'Screen'), '1 image / 1 refreshes')
  assert.equal(lineValue(panel, 'Limited by'), 'display pacing')
  panel.stop()
})

test('a mixed window counts the shown images alone', async (t) => {
  const panel = mounted(t, false)
  await opening()
  panel.windows.time = shownWindow(panel.windows.time, 30, 30)
  panel.tick(1000)
  assert.deepEqual(headOf(panel), ['30', '33.33', ''], 'half the images shown: half the rate')
  assert.equal(lineValue(panel, 'Frame'), '16.70 ms', 'every image drawn costs its time')
  panel.stop()
})
