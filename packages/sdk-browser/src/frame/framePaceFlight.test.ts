// The main images on the device and the misses that move the phase (`framePaceFlight.ts` `behind`),
// the ticks a frame begun would wait on the device (`queues`), and the pace that gives its images
// the most time it may (`framePace.ts` `pinned`), on a refresh of 120 Hz: dues, begins, sends,
// answers and ticks in refreshes, the device's answers as the count of images it still runs and the
// dates they came at (`heard`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { behind, createFlight, flightSent, heard, queues } from './framePaceFlight.ts'
import { createFramePace, pinned } from './framePace.ts'
import { createFrameCap, resetCadence, resetFrameCap } from './cadence.ts'

const P = 1000 / 120

/** Whether `ms` is `refreshes` of `P`, to the rounding of their sums. */
const at = (ms: number, refreshes: number) => Math.abs(ms - refreshes * P) < 1e-9

/** A loop image due at refresh `due`, its frame begun at refresh `begun`, sent at `sent` (with its
 *  tick by default). */
const send = (f: ReturnType<typeof createFlight>, due: number, begun: number, sent = begun) =>
  flightSent(f, due * P, begun * P, sent * P, false)

/** 13 ms of lead, in refreshes. */
const LEAD = 13 / P

type Flight = ReturnType<typeof createFlight>

/** The device's answers each flight heard, the last four dated, as the run keeps them
 *  (`loop/imageDelay.ts`). */
const answersOf = new WeakMap<Flight, { answers: number; dates: Float64Array }>()

/** The device's next answers come, at the refreshes `times`, `inFlight` main images left on it,
 *  then read (`heard`). */
function hear(f: Flight, inFlight: number, times: readonly number[]) {
  const run = answersOf.get(f) ?? { answers: 0, dates: new Float64Array(4) }
  answersOf.set(f, run)
  for (const time of times) run.dates[run.answers++ % run.dates.length] = time * P
  heard(f, inFlight, run.answers, run.dates)
}

/** A flight whose image begun at refresh 1, due at 5, missed by two refreshes under a pinned pace,
 *  and the frame begun after it on the phase it set — refresh 7, due at 11 — late there too. */
function run(lead = 0) {
  const f = createFlight()
  send(f, 5, 1, 1 + lead)
  assert.equal(behind(f, 1, 5 * P, P, true), true, 'late at its refresh: the tick left out')
  assert.equal(behind(f, 1, 6 * P, P, true), true, 'still on the device a refresh on')
  send(f, 11, 7, 7 + lead)
  // The first answered at 10, past its moved refresh.
  hear(f, 1, [10])
  assert.equal(behind(f, 1, 11 * P, P, true), false, 'the first image on that phase: none left out')
  return f
}

test('a pinned pace: a miss moves the phase once; the first image begun on that phase late too, and those right behind it, move nothing and are judged no more, till one is on time', () => {
  const f = run()
  assert.ok(at(f.shift, 2), `the frame begun next two refreshes past its cadence: ${f.shift}`)
  assert.equal(f.missed, 2)
  assert.ok(Number.isNaN(f.dues[1]), 'shown as its work ends, its due gone')
  assert.equal(behind(f, 1, 12 * P, P, true), false, 'nor while it stays on the device')
  // The next, encoded while the device ran that one, late as well: the same run.
  send(f, 15, 10)
  assert.equal(behind(f, 1, 15 * P, P, true), false, 'right behind a late image of the run')
  assert.equal(f.missed, 2, 'the run moved the phase once')
  assert.ok(at(f.shift, 2), 'and asked no more wait')
  // One on time — answered before its refresh —, then a late one: a miss again.
  send(f, 19, 14)
  hear(f, 0, [13, 16, 18])
  assert.equal(behind(f, 0, 18 * P, P, true), false)
  send(f, 23, 18)
  assert.equal(behind(f, 1, 23 * P, P, true), true, 'a miss after an image on time moves the phase')
  assert.equal(f.missed, 3)
})

test('an image on the device behind the one that moved the phase, late on the refresh it moved to, moves it again: a second slow image, not the schedule', () => {
  // Each image a refresh later: the one begun after it already sent when the first misses.
  const f = createFlight()
  send(f, 3, 0)
  send(f, 5, 2)
  assert.equal(behind(f, 2, 3 * P, P, true), true, 'the first late: both move a refresh')
  assert.ok(at(f.dues[1], 6), `the second due a refresh later: ${f.dues[1] / P}`)
  assert.equal(behind(f, 1, 6 * P, P, true), true, 'the second late on its moved refresh too')
  assert.equal(f.missed, 2)
  // The frame begun after both, late on the phase they set: the schedule holds no image.
  send(f, 11, 7)
  assert.equal(behind(f, 1, 11 * P, P, true), false)
})

test('a frame begun before the phase moved and sent at the tick it moved — held for its slot — is not the first image on that phase: late, it moves the phase again', () => {
  const f = createFlight()
  send(f, 5, 1)
  assert.equal(behind(f, 1, 5 * P, P, true), true)
  // Drawn at refresh 4, its submit held till the slot at refresh 5, sent there.
  send(f, 9, 4)
  // Red where the first image on the phase was the next one sent: exempted, its miss moved nothing.
  assert.equal(behind(f, 1, 9 * P, P, true), true, 'a miss of the old phase')
  send(f, 15, 10)
  assert.equal(behind(f, 1, 15 * P, P, true), false, 'the first begun on the new one: the run')
})

test('an explicit render on the device between two images of a run neither breaks the run nor moves the phase', () => {
  const f = run()
  // A render no tick began (`world.render`), then the loop's next image.
  flightSent(f, NaN, NaN, 9 * P, false)
  send(f, 15, 10)
  assert.equal(behind(f, 2, 15 * P, P, true), false, 'the render oldest: nothing to judge')
  // Red where the run was read in the order sent: the render between broke it, a miss again.
  assert.equal(behind(f, 1, 16 * P, P, true), false, 'the loop image after it, of the run')
  assert.equal(f.missed, 2)
})

test('the pace read at each tick: an image of a run moving the phase while the pace may slow stops once it gives its images the most time it may', () => {
  const f = createFlight()
  send(f, 5, 1)
  assert.equal(behind(f, 1, 5 * P, P, false), true)
  send(f, 11, 7)
  assert.equal(behind(f, 1, 11 * P, P, false), true, 'a slower schedule may come: moved')
  // Red where whether it moves was decided once, at the first tick it was seen late.
  assert.equal(behind(f, 1, 12 * P, P, true), false, 'pinned from this tick: moves no more')
})

test('a pace that may slow again: the images of the run on the device move nothing — their dues went —, and the first late one begun after is judged on its own due', () => {
  const f = run()
  // Red where the image of the run kept its due, two refreshes past: the phase moved by three.
  assert.equal(behind(f, 1, 13 * P, P, false), false, 'the run’s image moves nothing')
  assert.equal(f.missed, 2)
  send(f, 15, 12)
  assert.equal(behind(f, 1, 15 * P, P, false), true, 'the next judged on its own due')
  assert.equal(f.missed, 3, 'a refresh, as late as it is')
})

test('a pace that may still give its images more time: every miss moves the phase, the first image begun on it too', () => {
  const f = createFlight()
  send(f, 5, 1)
  assert.equal(behind(f, 1, 5 * P, P, false), true)
  assert.equal(behind(f, 0, 7 * P, P, false), false, 'answered')
  send(f, 11, 7)
  assert.equal(behind(f, 1, 11 * P, P, false), true, 'the first image on the new phase moves it')
  send(f, 16, 12)
  assert.equal(behind(f, 1, 17 * P, P, false), true, 'and the one behind it')
  assert.equal(f.missed, 1 + 1 + 2)
})

test('in a run, a frame waits where its work, sent the lead measured after its tick, would reach the device half a refresh or more before the device ends what it runs; an image on time ends the run', () => {
  const f = run(LEAD)
  // The image begun at 7, sent 13 ms on, ran from 10, when the one before was answered: to 10 + 63
  // ms. A frame's work reaches the device 13 ms after its tick, the lead the flight measured.
  assert.equal(queues(f, 1, 15 * P, P, 63), true, 'begun at 15: its work would wait 8 ms')
  // Red where the admission alone began it, its work behind the last; and where the lead was the
  // engine's CPU time, a part of it, the frame begun a refresh late, the device idle.
  assert.equal(queues(f, 1, 16 * P, P, 63), false, 'begun at 16: the device free as it ends')
  assert.equal(queues(f, 0, 16 * P, P, 63), false, 'nothing on the device')
  // An explicit render on the device: its work unknown, the admission alone.
  flightSent(f, NaN, NaN, 12 * P, false)
  assert.equal(queues(f, 2, 15 * P, P, 63), false)
  // An image answered before the tick of its refresh: on time, the run over.
  send(f, 23, 18, 18 + LEAD)
  hear(f, 0, [17, 17.5, 22])
  send(f, 27, 22, 22 + LEAD)
  // Red where the run outlived it: the answers, late and seen at ticks, held a schedule back.
  assert.equal(queues(f, 1, 23 * P, P, 63), false, 'out of a run: the schedule holds')
})

test('an image answered within the refresh before its due — after the tick a refresh before it, before its own — was on time: the run is over, judged on when the answer came', () => {
  const f = run()
  send(f, 15, 10)
  // Red where it was judged at the tick its answer was read, half a refresh before its due or
  // later: neither late nor on time, the run never over.
  hear(f, 0, [12, 14.6])
  send(f, 19, 15, 15 + LEAD)
  assert.equal(queues(f, 1, 16 * P, P, 63), false)
})

test('an image answered at or after the tick of its refresh, before that tick’s callback read it on the device, was late: noted so, the run goes on', () => {
  const f = run()
  send(f, 15, 10)
  send(f, 19, 14)
  // The image of the run answered at 13; the next at 15.2, past its due at 15, gone by the tick.
  hear(f, 1, [13, 15.2])
  // Red where only a tick that saw it on the device noted it: the run broke, the phase moved.
  assert.equal(behind(f, 1, 19 * P, P, true), false, 'the image after it, of the run')
  assert.equal(f.missed, 2)
})

test('the images answered between two reads are each judged on their own answer, not on the last', () => {
  const f = run()
  send(f, 15, 10)
  send(f, 19, 14)
  send(f, 23, 18, 18 + LEAD)
  // Read at one tick: the run's image at 12, the next at 14 — on time —, the one after at 19.5.
  hear(f, 1, [12, 14, 19.5])
  // Red where all were judged on the last answer: none on time, the run went on.
  assert.equal(queues(f, 1, 20 * P, P, 63), false, 'the run over')
})

test('a loop frame’s lead is the median of the last eight: one long script moves it not', () => {
  const f = createFlight()
  for (let i = 0; i < 7; i++) send(f, 10 + i, i, i + LEAD)
  // A collection holds the eighth frame's script 200 ms.
  send(f, 20, 8, 8 + 200 / P)
  // Red where it was a running mean: 36 ms, every frame of a run begun two refreshes early.
  assert.ok(Math.abs(f.lead - 13) < 1e-9, `${f.lead} ms`)
})

test('the run is forgotten with the pace’s cadence: another refresh, frame cap or display, a pace that spaces nothing', () => {
  for (const reset of [
    (c: ReturnType<typeof createFrameCap>) => resetFrameCap(c, P),
    resetCadence,
  ]) {
    const c = createFrameCap()
    Object.assign(c.flight, { runs: true, late: 2, next: 3, movedAt: 4 * P, freed: 5 * P })
    reset(c)
    // Red where the run outlived it: a run of another refresh's images, judged on this one's.
    assert.equal(c.flight.runs, false)
    assert.ok(Number.isNaN(c.flight.next) && Number.isNaN(c.flight.freed))
    assert.equal(c.flight.movedAt, Infinity)
  }
  // A pace that spaced nothing, no run: reset at every frame, the flight keeps the first miss of a
  // stuck device, whose pause ends the ticks it leaves out.
  const c = createFrameCap()
  c.flight.waits = 5 * P
  resetCadence(c)
  // Red where it forgot at every reset: the pause never ran out.
  assert.ok(at(c.flight.waits, 5))
})

test('a pace gives its images the most time it may at the most refreshes it may space them, each image a refresh later — or shown as its work ends under a view placed over the canvas', () => {
  const p = createFramePace()
  Object.assign(p, { spacing: 4, bound: 4, late: true, slotted: true })
  assert.equal(pinned(p, P), true)
  Object.assign(p, { late: false })
  assert.equal(pinned(p, P), false, 'its images may still go a refresh later')
  // Red where it asked its images a refresh later: under a placed view they never are.
  Object.assign(p, { slotted: false })
  assert.equal(pinned(p, P), true, 'not slotted: no later delay to come')
  Object.assign(p, { spacing: 3 })
  assert.equal(pinned(p, P), false, 'a slower cadence may still come')
  // An automatic scale aiming at every refresh: the pace spaces nothing, no image has a due.
  Object.assign(p, { spacing: 1, bound: 1 })
  // Red where a pace at every refresh under a placed view was pinned: a run never ended.
  assert.equal(pinned(p, P), false, 'a pace that spaces nothing')
})
