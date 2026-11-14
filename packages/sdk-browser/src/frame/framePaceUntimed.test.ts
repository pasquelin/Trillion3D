// The device's own time beside an image (`Reading.untimed`): the gaps between chained images the
// pace keeps (`framePaceWindow.ts` `keepUntimed`) for the work they were read beside
// (`framePace.ts` `renewUntimed`), and the law weighing a whole spacing's give on it
// where it passes an image's present (`framePaceLaw.ts` `readBeside`) — unread, or at most a
// present, the law exactly as it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createFramePace, paceUntimed, renewUntimed } from './framePace.ts'
import { choose, createLaw, FRAME_MARGIN_MS, holds, refusalOf, stay } from './framePaceLaw.ts'
import { createUntimed, keepUntimed, type Reading } from './framePaceWindow.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'
import { createScaleControl } from './scale/scaleControl.ts'
import { run } from './cadence.fixture.ts'

/** The law on a 120 Hz display, no schedule past 8 refreshes. */
const law = { ...createLaw(), period: HZ120, most: 8 }

/** A reading of the pace's, ms: the GPU's mean and high, the CPU's mean and high, the device's own
 *  time beside an image. */
const reading = (gpuMean: number, gpu: number, cpuMean: number, cpu: number, untimed: number) =>
  ({
    work: Math.max(gpuMean, cpuMean),
    gpuMean,
    gpu,
    cpuMean,
    cpu,
    gpuAt: 0,
    gpuHighAt: 0,
    untimed,
  }) satisfies Reading

test('the gaps kept read their median once five are, a gap misread moving it not', () => {
  const kept = createUntimed(),
    beside = reading(16.2, 16.4, 2.4, 3, Number.NaN),
    keep = (ms: number) => {
      keepUntimed(kept, ms, beside)
      return kept.median
    }
  for (const ms of [0.25, 0.5, 0.375, 0.3125]) assert.ok(Number.isNaN(keep(ms)))
  assert.equal(keep(9), 0.375, 'a frame begun on a device idle a moment')
  assert.equal(keep(0.4375), 0.40625)
  // The last 31 alone: older gaps leave as newer come, whatever their age.
  for (let k = 0; k < 31; k++) keep(0.2)
  assert.equal(keep(0.2), 0.2)
})

test('the gaps kept are the work’s they were read beside: kept while it stands, dropped once its GPU mean moved past its spread', () => {
  const p = createFramePace()
  Object.assign(p.reading, { gpuMean: 16.2, gpu: 16.3 })
  for (let k = 0; k < 5; k++) paceUntimed(p, 0.6)
  assert.equal(p.reading.untimed, 0.6)
  // Within its spread — 0.1 ms high, an image's present (0.25) at least —: the same work.
  p.reading.gpuMean = 16.4
  renewUntimed(p)
  assert.equal(p.reading.untimed, 0.6, 'kept whatever its age')
  // A scene twice as heavy: another work, unread till five gaps of its own are.
  p.reading.gpuMean = 32.4
  renewUntimed(p)
  assert.ok(Number.isNaN(p.reading.untimed), 'the old work’s share weighed on it never')
  for (let k = 0; k < 4; k++) paceUntimed(p, 0.3)
  assert.ok(Number.isNaN(p.reading.untimed), 'none of the old work’s gaps counted')
  paceUntimed(p, 0.3)
  assert.equal(p.reading.untimed, 0.3)
})

test('unread, or at most an image’s present, the law is exactly as it was: every schedule the same', () => {
  const out = { spacing: 1, late: false },
    same = { spacing: 1, late: false }
  let read = 0
  for (const gpuMean of [4, 7.9, 12.5, 16.07, 16.2, 23, 24.5])
    for (const spread of [0, 0.2, 1.3, 3.7])
      for (const cpu of [1, 2.4, 6])
        for (const slotted of [true, false])
          for (const held of [true, false]) {
            const unread = reading(gpuMean, gpuMean + spread, cpu, cpu * 1.2, Number.NaN)
            for (const untimed of [0, 0.1, 0.25]) {
              const r = { ...unread, untimed },
                at = `${gpuMean} ${spread} ${cpu} ${slotted} ${held} ${untimed}`
              choose(unread, law, FRAME_MARGIN_MS, slotted, held, out)
              choose(r, law, FRAME_MARGIN_MS, slotted, held, same)
              assert.deepEqual(same, out, at)
              for (const spacing of [1, 2, 2.4, 3]) {
                const now = { spacing, late: true }
                assert.equal(
                  holds(now, r, law, slotted, held),
                  holds(now, unread, law, slotted, held),
                  at,
                )
                assert.deepEqual(
                  refusalOf(r, HZ120, slotted, spacing, 0),
                  refusalOf(unread, HZ120, slotted, spacing, 0),
                  at,
                )
              }
              read++
            }
          }
  assert.equal(read, 7 * 4 * 3 * 2 * 2 * 3)
})

test('a pace whose work turns twice as heavy for good drops the gaps it read beside the old one as it reads the new', () => {
  const control = createScaleControl(undefined)
  const { at } = run(control, 3, () => 16.2)
  for (let k = 0; k < 5; k++) control.untimed(0.6)
  const kept = run(control, 2, () => 16.2, at)
  assert.equal(control.pace.reading.untimed, 0.6, 'the same work: kept, whatever its age')
  run(control, 3, () => 32.4, kept.at)
  assert.ok(Number.isNaN(control.pace.reading.untimed), `read ${control.pace.reading.untimed}`)
})

/** The least spacing at delay 3 for the wall page at 120 Hz — 16.2 ms of GPU, 16.4 high, 3 ms of
 *  script read high —, the device's own time beside an image `untimed` ms. */
const wallPage = (untimed: number) =>
  stay(3, reading(16.2, 16.4, 2.4, 3, untimed), law, FRAME_MARGIN_MS, true, false, {
    spacing: 1,
    late: false,
  }).spacing

test('the wall page at 120 Hz is every second refresh while the device’s own time beside an image leaves its frames something to give back', () => {
  // Two refreshes give back 16.67 − 16.2 − u a frame, of which the spread's runs ask
  // 0.2² / 4 / (5.6 − 1) = 0.0022 ms: every second refresh while u ≤ 0.465 ms.
  assert.equal(wallPage(Number.NaN), 2, 'unread: its present alone, 0.22 ms given back')
  assert.equal(wallPage(0.45), 2, '0.02 ms given back')
  assert.ok(wallPage(0.48) > 2, `none given back: ${wallPage(0.48)}`)
})
