// The frame pace across what is no frame of its window (`framePace.ts`): a pause past the sample
// time — a page hidden for seconds — begins its frames again, so the first frame back, a refresh
// late, is no window of its own and the schedule stays (`paceFrame`); and a measured refresh that
// takes over from another keeps the pace's costs, the device's, and where their work fits no
// refresh takes the schedule they hold there at once (`refreshPace`), where it began again at every
// refresh and turned two seconds on.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createFramePace,
  paceCost,
  paceFrame,
  paceTick,
  refreshPace,
  type FramePace,
} from './framePace.ts'
import { FRAME_MARGIN_MS } from './framePaceLaw.ts'

const HZ60 = 1000 / 60,
  HZ120 = 1000 / 120

/** `seconds` of frames of `cost` ms of GPU, begun at the pace's own intervals on a refresh of
 *  `period` ms after `at` ms: when the last began. */
function draw(p: FramePace, period: number, cost: number, seconds: number, at: number) {
  for (const end = at + seconds * 1000; at < end;) {
    const gap = p.interval * period
    at += gap
    paceTick(p, at)
    paceCost(p, { drawnAt: at }, cost, { cpuMs: 0 })
    paceFrame(p, at, { gap, display: period }, p.interval)
  }
  return at
}

/** A pace spacing `cost` ms on a refresh of `period` ms, settled: begun at `from` refreshes. */
function paced(period: number, cost: number, from: number) {
  const p = createFramePace()
  p.spacing = p.interval = from
  return { p, at: draw(p, period, cost, 4, 0) }
}

test('a page hidden past the sample time keeps its schedule: the first frame back, a refresh late, is no window of its own', () => {
  const { p, at } = paced(HZ60, 25, 2),
    before = `${p.spacing} late ${p.late}`
  assert.ok(p.spacing > 1, `the pace spaces 25 ms at 60 Hz: ${before}`)
  // Five seconds hidden: the first frame back is a pause, no frame of the pace's; the next comes a
  // refresh past its interval, every refresh given — late.
  const back = at + 5000,
    gap = (p.interval + 1) * HZ60
  paceTick(p, back)
  paceFrame(p, back, { gap: 5000, display: HZ60 }, p.interval)
  for (let refresh = 1; refresh <= p.interval + 1; refresh++) paceTick(p, back + refresh * HZ60)
  paceCost(p, { drawnAt: back + gap }, 25, { cpuMs: 0 })
  paceFrame(p, back + gap, { gap, display: HZ60 }, p.interval)
  assert.equal(`${p.spacing} late ${p.late}`, before, 'the late frame back judged as a window')
  draw(p, HZ60, 25, 2.5, back + gap)
  assert.equal(`${p.spacing} late ${p.late}`, before, 'judged again on frames of its own')
})

test('a refresh that falls from 120 to 60 Hz, its costs’ work past a refresh, takes the schedule they hold there at once; a pace at every refresh stays there', () => {
  const { p } = paced(HZ120, 20, 3)
  assert.ok(p.spacing > 2, `20 ms at 120 Hz: ${p.spacing}`)
  refreshPace(p, HZ60)
  // Its cost and margin to the law's rounding (`framePaceLaw.ts` `ROUNDING_MS`): 1.25997 refreshes.
  assert.ok(
    p.spacing * HZ60 > 20 + FRAME_MARGIN_MS - 0.001 && p.spacing < 2,
    `20 ms at 60 Hz, its fraction at once: ${p.spacing} late ${p.late}`,
  )
  const every = createFramePace()
  draw(every, HZ120, 5, 3, 0)
  refreshPace(every, HZ60)
  assert.equal(every.spacing, 1, 'nothing spaced, nothing taken')
})
