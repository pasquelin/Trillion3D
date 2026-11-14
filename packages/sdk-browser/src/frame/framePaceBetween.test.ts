// The work the session submits outside its images each frame (`Reading.between`): timed at the
// engine's own cadence whether a reader is open or not (`prepare/timing.ts` `followTime`), the pace
// weighs a whole spacing on it as on the chained gaps (`framePaceLaw.ts` `readBeside`) and the
// render scale's controller leaves it out of each aim's interval (`scale/scaleAim.ts`). Both weighed
// a frame on its image alone where the device also ran a page install, a refit or a field's kernels
// each frame, which no lower resolution shortens.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createFramePace, paceBetween, paceCost, paceFrame, resetPace } from './framePace.ts'
import { createLaw, FRAME_MARGIN_MS, stay } from './framePaceLaw.ts'
import type { Reading } from './framePaceWindow.ts'
import { HZ120, refreshControl } from './scale/scaleFit.fixture.ts'

/** The least spacing at delay 3 for the wall page at 120 Hz — 16.2 ms of GPU, 16.4 high, 3 ms of
 *  script read high —, the session submitting `between` ms outside its images each frame. */
function wallPage(between: number) {
  const reading = {
    ...{ work: 16.2, gpuMean: 16.2, gpu: 16.4, cpuMean: 2.4, cpu: 3 },
    ...{ gpuAt: 0, gpuHighAt: 0, untimed: Number.NaN, between },
  } satisfies Reading
  const law = { ...createLaw(), period: HZ120 }
  return stay(3, reading, law, FRAME_MARGIN_MS, true, false, { spacing: 1, late: false }).spacing
}

test('the work outside the images each frame and the image’s present are weighed as the chained gaps are: the wall page leaves every second refresh past 0.215 ms of it', () => {
  // Two refreshes give back 16.67 − 16.2 − (b + 0.25) a frame, of which the spread's runs ask
  // 0.0022 ms: every second refresh while b ≤ 0.215 ms.
  assert.equal(wallPage(Number.NaN), 2, 'unread: its present alone')
  assert.equal(wallPage(0.2), 2)
  assert.ok(wallPage(0.23) > 2, `none given back: ${wallPage(0.23)}`)
})

/** The pace alone at 120 Hz for six seconds on images of 16.2 ms behind 2.4 ms of script — its
 *  frames four refreshes apart till it spaces them, late at every refresh, then at its interval,
 *  each image's cost filed two frames on —, the session submitting `between` ms outside its images
 *  each frame (NaN: unread): the spacing it takes. */
function pacedWall(between: number) {
  const pace = createFramePace(),
    clock = { gap: Number.NaN, display: HZ120 },
    drawn = { drawnAt: Number.NaN },
    script = { cpuMs: 2.4 }
  if (between >= 0) for (let k = 0; k < 5; k++) paceBetween(pace, between)
  let now = 0,
    spaced = false
  for (let image = 0; now < 6000; image++) {
    spaced ||= pace.spacing > 1
    clock.gap = (spaced ? pace.interval : 4) * HZ120
    now += clock.gap
    drawn.drawnAt = now
    if (image >= 2) paceCost(pace, drawn, 16.2, script)
    paceFrame(pace, now, clock, pace.interval, script)
  }
  return pace.spacing
}

// The costs to come, which the schedule at a delay is sized on (`framePace.ts` `within`,
// `comingOf`), were carried without the work outside the images (`framePaceTrend.ts` `carry`): the
// pace slowed on them to every second refresh for the wall page beside 0.6 ms of it, and kept it on
// the band they held, which the reading itself refused.
test('the pace weighs the work outside the images on the costs to come as on its reading: the wall page beside 0.6 ms of it never every second refresh', () => {
  assert.equal(pacedWall(Number.NaN), 2, 'unread: every second refresh')
  const spacing = pacedWall(0.6)
  assert.ok(spacing > 2 && spacing < 3, `${spacing}`)
})

test('the work outside the images is read as the median of its last rounds, five at least, and kept whatever the pace does', () => {
  const p = createFramePace()
  for (let k = 0; k < 4; k++) paceBetween(p, 0.6)
  assert.ok(Number.isNaN(p.reading.between!), 'four rounds: unread')
  paceBetween(p, 9)
  assert.equal(p.reading.between, 0.6, 'a burst of page installs moves it not')
  resetPace(p)
  assert.equal(p.reading.between, 0.6, "the session's work, not the pace's frames")
})

test('the render scale leaves the work beside the image out of its aim: 6 ms at the floor beside 2 ms of it aims at two refreshes', () => {
  /** An 'auto' control past its refresh measure, told `between` ms of work outside its images five
   *  times, then images of 24 ms at full scale (6 at its floor of 0.5); its budget. */
  const budgetOf = (between: number) => {
    const control = refreshControl('auto')
    let now = 0
    for (let k = 0; k < 8; k++) {
      control.tick((now += HZ120), true)
      control.hold()
    }
    for (let k = 0; k < 5; k++) control.between(between)
    for (let k = 0; k < 4; k++) {
      control.tick((now += HZ120), true)
      const s = control.wanted()
      control.drew(s, true)
      control.observe(24 * s * s, s)
    }
    return control.budgetMs
  }
  // One refresh's target, 7.5 ms, holds 6; less 2.25 ms beside it (the work and a present), 5.5.
  // The refresh as the clock reads it: its intervals' mean, within a rounding of 1000/120.
  assert.ok(Math.abs(budgetOf(0)! - HZ120) < 1e-9, `${budgetOf(0)}`)
  assert.ok(Math.abs(budgetOf(2)! - 2 * HZ120) < 1e-9, `${budgetOf(2)}`)
})
