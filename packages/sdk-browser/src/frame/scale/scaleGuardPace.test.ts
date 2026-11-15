// The default fraction's guard spaces the frames (`scaleTick.ts` `guardAim`): once it read its
// times, the loop begins its frames its aim's interval apart at the least — 30 a second's for the
// boss's frame —, as the render scale's own aim begins them — never a faster fraction of it the
// pace's costs allow, whose held submits ran the boss's device back to back with less than a
// millisecond to spare and drained the loop one image in ten. A step down begins the pace again at
// that interval: the costs of the scale it left, heavier than the frames to come, space no frame.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createScaleControl, type ScaleControl } from './scaleControl.ts'
import { renderScaleBounds } from './renderScaleOption.ts'
import { HZ120 } from './scaleFit.fixture.ts'

/** A drawing buffer of 2880×1800 and its default fraction, below the display's own size. */
const WIDTH = 2880,
  HEIGHT = 1800,
  MAX = renderScaleBounds(undefined, WIDTH * HEIGHT).max
/** Three sixteenths under the fraction: where the boss's frame, read as the scale's side, holds 30
 *  images a second; and the six sixty-fourths over it its slot takes back four seconds on
 *  (`scaleGuard.test.ts`). */
const DOWN = MAX * (1 - 12 / 64),
  BACK = MAX * (1 - 6 / 64)
/** What the device runs beside each image, ms: the work outside the images. */
const BESIDE = 6.9
/** The loop's images the device runs at once (`../loop/deviceAccount.ts` `saturated`). */
const ON_DEVICE = 2
/** One image in this many, and its neighbour, timed while the pace alone wants the costs
 *  (`../prepare/timing.ts` `controllerEvery`). */
const READER_EVERY = 12

/** The GPU time at scale `s` of a scene costing `ms` at the default fraction: the area's. */
const scene = (ms: number) => (s: number) => ms * (s / MAX) ** 2

/** The loop's state across plays: the refresh it is at, the frames it drew, when the device runs
 *  out of the images it took, and those images — each one's end, GPU time, scale and whether the
 *  timer sampled it. */
type Loop = {
  control: ScaleControl
  k: number
  drawn: number
  free: number
  device: { end: number; ms: number; s: number; timed: boolean }[]
}

/** A frame drawn: the refresh it began at, its scale, and the pace's spacing as it began. */
type Frame = { k: number; s: number; spacing: number }

/** The guard of a 2880×1800 buffer, the device told what it runs beside each image. */
function page(): Loop {
  const control = createScaleControl(undefined)
  control.fit(WIDTH, HEIGHT)
  for (let i = 0; i < 5; i++) control.between(BESIDE)
  return { control, k: 0, drawn: 0, free: -Infinity, device: [] }
}

/**
 * The loop on a 120 Hz display as the engine runs it, for `refreshes` refreshes: each refresh's
 * tick read (`ticked`); one left out while the device runs `ON_DEVICE` of the loop's images or the
 * pace and the aims leave it out (`skips`); else a frame drawn at the control's scale, its image
 * run on the device after those before it — `gpu(scale)` ms of timed work and `BESIDE` of its
 * own —, timed as the controller's cadence asks (every image while the guard holds the scale under
 * the fraction or the pace's schedule is tight, one in twelve and its neighbour while the pace
 * wants the costs, none else), its time read at the first tick past its end. The frames drawn.
 */
function play(loop: Loop, refreshes: number, gpu: (s: number) => number) {
  const { control, device } = loop,
    frames: Frame[] = []
  for (const end = loop.k + refreshes; loop.k < end; loop.k++) {
    const now = loop.k * HZ120
    while (device.length > 0 && device[0].end <= now) {
      const image = device.shift()!
      if (image.timed) control.observe(image.ms, image.s)
    }
    control.ticked(now)
    if (device.length >= ON_DEVICE || control.skips(now)) continue
    control.tick(now, true)
    const s = control.wanted(),
      ms = gpu(s),
      timed =
        control.guarding || control.timesEvery || (control.pacing && loop.drawn % READER_EVERY < 2)
    control.drew(s, true)
    loop.free = Math.max(now, loop.free) + ms + BESIDE
    device.push({ end: loop.free, ms, s, timed })
    loop.drawn++
    frames.push({ k: loop.k, s, spacing: control.pace.spacing })
  }
  return frames
}

/** The refreshes between each frame of `frames` and the one before it. */
const intervalsOf = (frames: Frame[]) => frames.slice(1).map((f, i) => f.k - frames[i].k)

/** Two seconds of a light scene, each frame at every refresh, nothing timed; then the boss's
 *  frame, 31.5 ms at the fraction beside 6.9: `refreshes` of it. */
function bossFrame(refreshes: number) {
  const loop = page()
  play(loop, 240, scene(1))
  return { loop, frames: play(loop, refreshes, scene(31.5)) }
}

test('the guard holding the scale under the fraction begins the frames four refreshes apart at 120 Hz: no faster fraction its costs allow', () => {
  const { loop, frames } = bossFrame(720)
  const wanted = loop.control.wanted()
  assert.ok(wanted === DOWN || wanted === BACK, 'three sixteenths down, or six sixty-fourths back')
  // 20.8 ms there beside 6.9, 25.9 six sixty-fourths back: the guard's aim the four whole refreshes
  // they hold — never the fraction of them a pace's costs allow, 3.8 refreshes with no room but its
  // margin.
  const last = frames.filter((f) => f.k >= loop.k - 360),
    intervals = intervalsOf(last)
  assert.ok(intervals.length > 80, `${intervals.length} intervals in the last three seconds`)
  assert.deepEqual(new Set(intervals), new Set([4]), `intervals ${intervals.join(' ')}`)
  assert.ok(
    Math.abs(loop.control.budgetMs! - 4 * HZ120) < 1e-9,
    `the budget four refreshes: ${loop.control.budgetMs}`,
  )
})

test('a step down begins the pace again at the guard’s interval: the costs of the scale it left space no frame', () => {
  const { frames } = bossFrame(600),
    first = frames.findIndex((f) => f.s < MAX)
  assert.ok(first > 0, 'stepped under the fraction')
  assert.equal(frames[first].s, DOWN, 'three sixteenths down')
  // Timed one image in twelve at the fraction, the pace read its late frames before the guard read
  // five of its costs: it spaced them on 31.5 ms beside 6.9, past four refreshes.
  assert.ok(frames[first - 1].spacing > 4, `the pace before the step: ${frames[first - 1].spacing}`)
  // The device runs out of the fraction's images, then every frame four refreshes after the last
  // for the next second and a half — where the fraction's costs, two seconds in the pace's window,
  // kept them 4.6 refreshes apart.
  const from = frames[first].k,
    after = frames.slice(first + 3).filter((f) => f.k < from + 180),
    intervals = intervalsOf(after)
  assert.ok(intervals.length > 30, `${intervals.length} intervals after the step`)
  assert.deepEqual(new Set(intervals), new Set([4]), `intervals ${intervals.join(' ')}`)
  assert.equal(after.at(-1)!.spacing, 4, 'the pace at the interval')
})
