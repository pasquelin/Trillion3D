// The refresh the pace spaces its frames on (`refreshClock.ts` `given`): what the browser gives the
// page, sustained — a display that falls to 60 Hz, one that rises to 120, a browser that gives every
// other refresh —, never a hidden page, a late tick, a tick run twice or a script that outlasts a
// refresh.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRefreshClock } from './refreshClock.ts'
import { createScaleControl } from './scale/scaleControl.ts'
import { HZ120, HZ60 } from './scale/scaleFit.fixture.ts'
import { delaysOf, intervals, run } from './cadence.fixture.ts'

/** A clock settled on `period`: a second of display frames given and drawn at it. */
function settledOn(period: number) {
  const clock = createRefreshClock(HZ60),
    at = { now: 0 }
  for (let frame = 0; frame < 1000 / period; frame++) {
    clock.tick((at.now += period))
    clock.given(at.now, 0)
  }
  assert.ok(Math.abs(clock.display - period) < 0.01, `${clock.display}`)
  return { clock, at }
}

/** `seconds` of display frames given every `gap` ms, the last frame's script `cpu` ms, one drawn in
 *  `drawn`; the refresh read after each. */
function give(
  { clock, at }: ReturnType<typeof settledOn>,
  seconds: number,
  gap: number,
  drawn = 1,
  cpu = 0,
) {
  const read: number[] = []
  for (let frame = 0; frame < (seconds * 1000) / gap; frame++) {
    clock.given((at.now += gap), cpu)
    if (frame % drawn === 0) clock.tick(at.now)
    read.push(clock.display)
  }
  return read
}

test('a display that falls from 120 to 60 Hz is the refresh half a second on, and stays', () => {
  const settled = settledOn(HZ120),
    read = give(settled, 2, HZ60)
  assert.ok(Math.abs(read[20] - HZ120) < 0.01, `held a third of a second: ${read[20]}`)
  assert.ok(Math.abs(read[40] - HZ60) < 0.01, `60 Hz from 0.67 s: ${read[40]}`)
  assert.ok(Math.abs(read.at(-1)! - HZ60) < 0.01, `${read.at(-1)}`)
})

test('a display that rises from 60 to 120 Hz is the refresh half a second on, the frames drawn every fourth refresh', () => {
  const settled = settledOn(HZ60),
    read = give(settled, 2, HZ120, 4)
  assert.ok(Math.abs(read[40] - HZ60) < 0.01, `held a third of a second: ${read[40]}`)
  assert.ok(Math.abs(read.at(-1)! - HZ120) < 0.01, `${read.at(-1)}`)
})

test('a hidden page, a tick a third of a refresh late, a tick run twice and a script that outlasts a refresh leave the refresh', () => {
  const sixty = settledOn(HZ60)
  sixty.clock.given((sixty.at.now += 5000), 0)
  const hidden = [sixty.clock.display].concat(give(sixty, 1, HZ60))
  sixty.clock.given((sixty.at.now += HZ60 * (4 / 3)), 0)
  sixty.clock.given((sixty.at.now += HZ60 * (2 / 3)), 0)
  sixty.clock.given(sixty.at.now, 0)
  const moved = hidden
    .concat(give(sixty, 1, HZ60))
    .find((display) => Math.abs(display - HZ60) >= 0.01)
  assert.equal(moved, undefined, `${moved}`)
  // 10 ms of script a frame at 120 Hz: the browser gives every other refresh, the page's own doing.
  const busy = give(settledOn(HZ120), 2, HZ60, 1, 10)
  assert.ok(Math.abs(busy.at(-1)! - HZ120) < 0.01, `${busy.at(-1)}`)
})

test('a browser that gives every other refresh of 120 Hz is a 60-Hz refresh to the page: one image a refresh given, or the whole cadence 60 Hz shows, each image at one delay', () => {
  // The display may refresh still between the ticks it gives (`refreshClock.ts` `vsync`): an image
  // put on the canvas before its work ends is shown at the first of its refreshes after that end.
  // 20 ms and the margin pass a tick given (16.7 ms): every second tick, as at 60 Hz, each image put
  // on the canvas a tick on and shown at the display's refresh after its work, three of 120 Hz after
  // its frame began.
  for (const [cost, unpaced] of [
    [5, true],
    [20, false],
  ] as const) {
    const control = createScaleControl(undefined),
      given = (k: number) => k % 2 === 0
    const { at } = run(control, 3, () => cost)
    const steady = run(control, 3, () => cost, run(control, 2, () => cost, at, { given }).at, {
      given,
    })
    assert.ok(Math.abs((control.refreshMs ?? 0) - HZ60) < 0.01, `${control.refreshMs}`)
    const sixty = createScaleControl(undefined)
    run(sixty, 6, () => cost, undefined, { period: HZ60 })
    assert.equal(control.presentsAfter, sixty.presentsAfter, `${cost} ms`)
    assert.equal(new Set(delaysOf(steady)).size, 1, `${cost} ms at one delay`)
    if (unpaced) assert.deepEqual(new Set(intervals(steady.begun)), new Set([2]))
    else {
      assert.deepEqual(new Set(intervals(steady.begun)), new Set([4]), 'every second tick')
      assert.deepEqual(new Set(delaysOf(steady)), new Set([3]), 'a tick and a refresh')
    }
  }
})
