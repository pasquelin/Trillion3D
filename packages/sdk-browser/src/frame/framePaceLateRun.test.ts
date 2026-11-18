// The pace slows on what a run of late frames shows (`framePaceJudge.ts` `slow`, `shown`,
// `proved`): each began as many refreshes after the last as its work took, which bounds that work
// before the timer — one image in twelve and the next — reads it. A step turns the delay once, at
// the frame its late frames pass the window's share; a cost of theirs read is one more witness,
// never a schedule of its own turned back at the next frame; a costlier image now and then is no
// run; a burst that passed is left at the second cost filed after the slowing. On the pace alone
// and a device of its own at 120 Hz, 2 ms of script before each submit.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createFramePace,
  paceCost,
  paceFrame,
  paced,
  resetPace,
  timesEvery,
  wantsCosts,
} from './framePace.ts'
import { delayOf } from './framePaceLaw.ts'
import { createRing, filedFrom, gpuOf, push } from './framePaceWindow.ts'
import { sampled } from './paceGridQueue.fixture.ts'
import { HZ120 } from './scale/scaleFit.fixture.ts'

/** The script before each submit, ms. */
const CPU_MS = 2
/** The frames a GPU time is read after its own: filed at the begin of the one before, as the
 *  engine files a cost at the last frame drawn (`scale/scaleTick.ts` `observeFrame`). */
const LAG = 2

type Change = { image: number; schedule: string }

/**
 * The pace alone at 120 Hz on a device idle as each frame begins: a frame begun at the pace's
 * interval after the last — or, where the last image's script and work end past the refresh it is
 * shown at, at the first refresh after them: late. Each image's cost is filed `lag` frames on where
 * the GPU timed it: one in twelve and the next, and every one while the pace asks it (`timesEvery`)
 * where the timer reads all it is `asked` — else none more, a timer whose readbacks are in flight.
 * `unread`: work of an image the timer does not read, ms — another program's on the device, a
 * present. Each change of the schedule with the image it came at.
 */
function onDevice(asked: boolean, lag = LAG) {
  const pace = createFramePace(),
    timed: { image: number; gpu: number; paced: boolean }[] = [],
    changes: Change[] = [],
    clock = { now: 0, last: 0, gap: HZ120, images: 0, sampled: -Infinity }
  const frame = (gpu: number, unread = 0) => {
    const image = clock.images++
    clock.now += clock.gap
    while (timed.length && image - timed[0].image >= lag) {
      const cost = timed.shift()!
      paceCost(pace, clock.last, cost.gpu, CPU_MS, cost.paced)
    }
    paceFrame(pace, clock.now, clock.gap, HZ120, pace.interval, CPU_MS)
    clock.last = clock.now
    if (sampled(clock, image, wantsCosts(pace), asked && timesEvery(pace)))
      timed.push({ image, gpu, paced: paced(pace) })
    const end = CPU_MS + gpu + unread
    clock.gap = (end > delayOf(pace) * HZ120 ? Math.ceil(end / HZ120) : pace.interval) * HZ120
    const schedule = `${pace.spacing}${pace.late ? ' late' : ''}`
    if (changes.at(-1)?.schedule !== schedule) changes.push({ image, schedule })
  }
  return { pace, frame, changes, clock }
}

/**
 * A load played from its event on: `before` ms an image for 9 s (image `n` of the run), on till the
 * image begun next is `after` images past the last one the timer's cadence sampled — 1, the event's
 * first image is the second of a pair, read; 2, the event begins right after a pair, none of its
 * images read for ten —, then `then` ms an image (image `i` of the event), with `unread` ms the
 * timer does not read, to 14 s. The schedules taken from the event on, each with the image of the
 * event it came at; the pace.
 */
function played(
  before: (n: number) => number,
  after: number,
  then: (i: number) => number,
  { asked = false, lag = LAG, unread = 0 } = {},
) {
  const { pace, frame, changes, clock } = onDevice(asked, lag)
  let n = 0
  while (clock.now < 9000 || (clock.images !== clock.sampled + after && clock.now < 12000))
    frame(before(n++))
  assert.equal(clock.images, clock.sampled + after, 'the event begins where the timer asked')
  const event = clock.images
  while (clock.now < 14000) frame(then(clock.images - event), unread)
  const taken = changes
    .filter(({ image }) => image >= event)
    .map(({ image, schedule }) => ({ schedule, at: image - event }))
  return { pace, taken, schedules: taken.map(({ schedule }) => schedule) }
}

/** 37 ms an image: every fifth refresh, each image five on. */
const flat = () => 37
/** 37 ms swaying 0.6 ms either way from one image to the next. */
const sways = (n: number) => 37 + 0.6 * Math.sin(n * 1.7)

test('a step of +30 % none of whose costs is read turns the delay once, as its late frames pass the share: to the schedule their intervals show', () => {
  // 48.1 ms behind 2 ms of script end past the sixth refresh: each frame begun seven after the
  // last, so its work took more than six — more than 48 ms of GPU time, which every sixth refresh
  // holds, each image seven on. Left to the next looser schedule, each image six on, the frames
  // stayed late till the step's costs came: every sixth refresh five images on, each image seven
  // on three more — three turns.
  for (const options of [{}, { asked: true }, { lag: 3 }]) {
    const { pace, taken, schedules } = played(flat, 2, () => 48.1, options)
    assert.deepEqual(schedules, ['6 late'], JSON.stringify(options))
    assert.ok(taken[0].at <= 6, `turned ${taken[0].at} images into the step`)
    assert.equal(pace.refused.spacing, 0, 'the costs read the rise: nothing refused')
  }
})

test('a step of +30 % whose first image is read turns the delay once: its one cost is a witness beside its late frames, never a schedule the next frame turns back', () => {
  // The window leaves one cost out as a spike: taken on that cost alone, every sixth refresh was
  // turned back at the next frame, the frames late again, and taken again at each cost read — five
  // turns in thirteen images.
  for (const asked of [false, true])
    assert.deepEqual(played(flat, 1, () => 48.1, { asked }).schedules, ['6 late'], `asked ${asked}`)
})

test('what the late frames show bounds the work from under: a step of +60 % is every seventh refresh at once, then every eighth as its costs are read', () => {
  // 59.2 ms behind 2 ms of script: each frame eight refreshes after the last, its work past seven —
  // 56.3 ms of GPU time at least, which every seventh refresh holds, each image eight on. Its costs
  // read 59.2: every eighth.
  assert.deepEqual(played(flat, 2, () => 59.2).schedules, ['7 late', '8'])
})

test('a costlier image now and then is no run of late frames: the schedule moves as its costs alone move it', () => {
  // One image in nine of 48.1 ms, or of 60: a ninth of the frames late, past the share, each
  // followed by frames on time. What one image took is not what each takes: slowed on it, every
  // image went at the cadence of the costliest. The next looser schedule, as before.
  for (const spike of [48.1, 60]) {
    const { schedules } = played(flat, 2, (i) => (i % 9 === 0 && i < 63 ? spike : 37))
    assert.deepEqual(schedules, ['5 late', '5'], `${spike} ms`)
  }
  // One image in two for twelve images, none read: late frames past the share before two costs
  // are filed, never two in a row.
  const { schedules } = played(flat, 2, (i) => (i % 2 === 0 && i < 12 ? 48.1 : 37))
  assert.deepEqual(schedules, ['5 late', '5'], 'one image in two')
})

test('a burst of eight images none of which is read: slowed on what its late frames showed, then left for the next looser schedule at the second cost filed after it', () => {
  // The two costs filed after the slowing are of images drawn after the burst: the window holds the
  // next looser schedule, each image six on, where the costs alone would have left the pace.
  const { taken, schedules } = played(flat, 2, (i) => (i < 8 ? 48.1 : 37))
  assert.deepEqual(schedules, ['6 late', '5 late', '5'])
  assert.ok(taken[1].at - taken[0].at <= 10, `back ${taken[1].at - taken[0].at} images on`)
})

test('a burst of eight images, the first read: slowed on it and its late frames, then back to the schedule it left at the second cost filed after it', () => {
  // With one of their costs read the slowing is proven against the schedule it left: the window,
  // that cost left out, holds it again.
  const { taken, schedules } = played(flat, 1, (i) => (i < 8 ? 48.1 : 37))
  assert.deepEqual(schedules, ['6 late', '5'])
  assert.ok(taken[1].at - taken[0].at <= 10, `back ${taken[1].at - taken[0].at} images on`)
  const light = played(flat, 1, (i) => (i < 8 ? 41 : 37))
  assert.deepEqual(light.schedules, ['5 late', '5'])
  assert.ok(light.taken[1].at - light.taken[0].at <= 10)
})

test('a burst that falls to a cost the schedule it left holds with no margin only is not left for it: the window takes the one that holds it with the margin', () => {
  // 48.1 ms for eight images, the first read, then 39: every fifth refresh, 41.67 ms, ends 39 ms
  // behind 2 ms of script with 0.67 ms to spare — under the margin. A schedule is taken with its
  // margin: each image a refresh later, as the window reads at that frame.
  const { schedules } = played(flat, 1, (i) => (i < 8 ? 48.1 : 39))
  assert.deepEqual(schedules.slice(0, 2), ['6 late', '5 late'])
})

test('work the timer does not read, for good: slowed on what the late frames showed, left once as the costs read no rise, then slowed a refresh at a time as any schedule the costs read held', () => {
  // 12 ms of another program's work behind each image: 51 ms an image, the costs still 37. At the
  // proof the window holds the next looser schedule, as after a burst that passed: back to it, its
  // frames late again. What they show is that schedule's next looser one now: taken as any
  // refusal takes it, no proof awaited; the earlier delay the costs still hold is tried once,
  // refused, and the pace rests.
  const { taken, schedules } = played(flat, 2, () => 37, { unread: 12 })
  assert.deepEqual(schedules, ['6 late', '5 late', '6 late', '6', '6 late'])
  assert.ok(taken[4].at <= 30, JSON.stringify(taken))
})

test('two costs of the late frames read that the schedule held: they judge alone — refused for the next looser schedule, never for what the frames showed', () => {
  // The work the timer does not read begins one image before a pair it times: both costs are
  // filed, 37 ms, as the late frames pass the share. The late frames bound that work from below
  // only — work that ends just past a refresh is held by the same cadence a refresh later, an
  // image late now and then, where the cadence the frames showed draws a quarter fewer: 30 ms
  // and 3.6 unread at 90 Hz, 29.5 images a second against 22.5 (the stage's `untimed`).
  const { schedules } = played(flat, 11, () => 37, { unread: 12 })
  assert.equal(schedules[0], '5 late')
})

test('two costs of the late frames read that ask more time: their schedule at once, the cost before them not read with them', () => {
  // A pair timed across the step, filed three frames on: both are costs of the late frames as
  // these pass the share. Read with the cost filed before them, the costliest of three is left
  // out as a spike and the two that remain read that the schedule held: refused for the next
  // looser one, each image a refresh later, late again.
  const { schedules } = played(flat, 1, () => 48.1, { lag: 3 })
  assert.equal(schedules[0], '6 late')
})

test('the scale able to go down holds the pace to a spacing: frames that show more than it holds take it at once, each image a refresh later', () => {
  // 37 ms stepping to 70 with the pace bound to every seventh refresh: no schedule within it
  // holds what the late frames show. Left to the next looser schedule, the pace climbed a refresh
  // at each share of late frames: each image six on, seven, then eight.
  const { pace, frame, changes, clock } = onDevice(false)
  while (clock.now < 9000 || clock.images !== clock.sampled + 2) frame(37)
  pace.bound = 7
  const event = clock.images
  while (clock.now < 14000) frame(70)
  const taken = changes.filter(({ image }) => image >= event)
  assert.deepEqual(
    taken.map(({ schedule }) => schedule),
    ['7 late'],
  )
  assert.ok(taken[0].image - event <= 6, `turned ${taken[0].image - event} images into the step`)
})

test("none of the late frames' costs read: the schedule is refused at the newest cost, the level the costs stand at — a fall under way before the frames came late forgets no refusal", () => {
  // 34 ms falling 0.04 ms an image from 7 s on, then 30 % more: late at every fifth refresh, each
  // image a refresh later. Refused at the window's mean, above the newest cost, the costs read
  // under it within a few frames: the refusal forgotten, every fourth refresh taken on costs filed
  // before the rise, its frames late.
  const { pace, frame, changes, clock } = onDevice(false)
  while (clock.now < 7000) frame(34)
  let n = 0
  while (clock.now < 9500 || clock.images !== clock.sampled + 2) frame(34 - Math.min(3, 0.04 * n++))
  const event = clock.images,
    level = 34 - Math.min(3, 0.04 * n)
  while (changes.at(-1)!.image < event && clock.now < 14000) frame(1.3 * level)
  assert.ok(changes.at(-1)!.image >= event, 'slowed')
  assert.equal(pace.refusedAt, gpuOf(pace.costs, pace.costs.count - 1), 'the newest cost alone')
  while (clock.now < 14000) frame(1.3 * level)
  const schedules = changes.filter(({ image }) => image >= event).map(({ schedule }) => schedule)
  assert.equal(schedules[0], '5 late')
  assert.ok(!schedules.includes('4 late'), schedules.join(', '))
})

test('a cost swaying about a refresh shows its late frames a refresh apart: the middle of their intervals is read, the delay turned once', () => {
  // 48.1 ms swaying 0.6 either way behind 2 ms of script ends on either side of the sixth refresh:
  // late frames six and seven refreshes after the last. Read at the least, each image went six on,
  // late again, then seven: two turns, and ten frames late where five are.
  for (const after of [1, 2])
    assert.deepEqual(
      played(sways, after, (i) => 48.1 + 0.6 * Math.sin(i * 1.7)).schedules,
      ['6 late'],
      `after ${after}`,
    )
})

test('one cost read of a level that sways is read less the sway, and with no margin: 37 ms stepping to 41, each image a refresh later at the same cadence', () => {
  // 41 ms holds every fifth refresh, each image six on. Its first cost read at its high, 41.6, or
  // raised by the margin: every sixth refresh, a sixth of the images lost till the window read the
  // step whole.
  for (const [before, then] of [
    [sways, (i: number) => 41 + 0.6 * Math.cos(i * 1.7)],
    [flat, () => 41],
  ] as const) {
    const { taken } = played(before, 1, then)
    assert.equal(taken[0].schedule, '5 late')
    assert.ok(taken.length === 1 || taken[1].at >= 30, `held ${taken[1]?.at} images`)
  }
})

test('20 ms stepping to 26, its first image read: every fourth refresh at once, where its late frames alone show a cadence the cost does not hold', () => {
  // 26 ms behind 2 ms of script: each frame four refreshes after the last, its work past three —
  // 23 ms of GPU time at least, which every third refresh would hold a refresh later. The cost
  // read says 26: every fourth. Proven against the schedule it left, never the next looser one,
  // which the window, one cost left out, still reads held.
  assert.deepEqual(
    played(
      () => 20,
      1,
      () => 26,
    ).schedules,
    ['4'],
  )
})

test('the costs before a rise are left out where the slowing went past the next looser schedule, and kept where it did not', () => {
  // Past it, the schedule taken holds the step's costs already: nothing else reads them from the
  // rise on, and the two levels read as one spread. Not past it, the window judges as it did.
  for (const [step, past] of [
    [48.1, true],
    [41, false],
  ] as const) {
    const { pace, frame, clock } = onDevice(false)
    while (clock.now < 9000 || clock.images !== clock.sampled + 1) frame(37)
    for (let i = 0; i < 16; i++) frame(step)
    assert.equal(pace.unproven, Infinity, `${step} ms: proven`)
    // The oldest cost kept: one of the step where those before it were left out.
    assert.equal(gpuOf(pace.costs, 0), past ? step : 37, `${step} ms`)
  }
})

test('a pace begun again awaits no proof of a slowing taken before', () => {
  const { pace, frame, clock } = onDevice(false)
  while (clock.now < 9000 || clock.images !== clock.sampled + 2) frame(37)
  for (let i = 0; i < 6; i++) frame(48.1)
  assert.ok(pace.unproven < Infinity, 'a slowing unproven')
  resetPace(pace)
  assert.equal(pace.unproven, Infinity)
})

test('the costs filed from a time on are counted back from the newest', () => {
  const costs = createRing()
  for (const at of [100, 200, 300]) push(costs, at, 10)
  assert.equal(filedFrom(costs, 150), 2)
  assert.equal(filedFrom(costs, 0), 3)
  assert.equal(filedFrom(costs, 400), 0)
})
