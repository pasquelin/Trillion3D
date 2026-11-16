// The pace's cadence played through the loop on the grid's display and queue (`paceGrid.fixture.ts`):
// a device time is begun and shown every N refreshes, N the fewest whole refreshes every image fits,
// read high behind the runs before it — never two and three in turn —; a cost that steps down turns
// it once; one slow image moves the phase of those after it by the refreshes it is late, once; a
// cadence whose frames come late though the costs read that it holds is refused, and tried again at
// waits that double.
import test from 'node:test'
import assert from 'node:assert/strict'
import { play } from './paceGrid.fixture.ts'
import { createStage, type Load } from './paceGridStage.fixture.ts'
import { display, type Shot } from './paceGridQueue.fixture.ts'
import { SAMPLE_MS } from './framePaceWindow.ts'

/** The script before each frame's submit, ms: the measured charts'. */
const CPU_MS = 2.2
/** The run, s, and the window judged, ms: the pace settles from every refresh within two of its
 *  two-second windows. */
const END_S = 12,
  FROM_MS = 8000,
  TO_MS = 11500
/** When an event comes — a step, one slow image —, ms. */
const EVENT_MS = 9000

/** −1 to 1, spread evenly over the images: the golden ratio's turns. */
const evenly = (i: number) => 2 * ((i * 0.618034) % 1) - 1
/** A device time spread evenly from `low` to `high` ms, image by image. */
const between = (low: number, high: number): Load => ({
  gpu: (i) => (low + high) / 2 + ((high - low) / 2) * evenly(i),
  lead: () => CPU_MS,
})
const steady = (ms: number): Load => between(ms, ms)

/** `base` but the first image begun at `EVENT_MS` or after, which costs `ms`. */
function slowOnce(base: Load, ms: number): Load {
  const at = { image: -1 }
  const gpu = (i: number, t: number) => {
    if (at.image < 0 && t >= EVENT_MS) at.image = i
    return i === at.image ? ms : base.gpu(i, t)
  }
  return { gpu, lead: base.lead }
}

/** The refreshes between the frames begun in `[from, to)` ms, and between their images shown; the
 *  images never shown. */
function gaps(shots: readonly Shot[], from = FROM_MS, to = TO_MS) {
  const begun = shots.filter((shot) => shot.at >= from && shot.at < to),
    shown = begun.filter((shot) => Number.isFinite(shot.shown))
  return {
    begun: begun.slice(1).map((shot, j) => shot.k - begun[j].k),
    shown: shown.slice(1).map((shot, j) => shot.shown - shown[j].shown),
    unseen: begun.length - shown.length,
  }
}

/** How many times `values` changes from one to the next. */
const changes = (values: readonly number[]) =>
  values.slice(1).filter((value, j) => value !== values[j]).length

/** `[hz, name, load, cadence]`: the refreshes between begins the law holds every image at. 19 to 22
 *  ms at 120 Hz is the measured charts' (2.5 refreshes on average, two and three in turn, late at
 *  every image past 15.7 ms); 12 to 17 ms passes two refreshes now and then, its runs ending within
 *  the refresh later its images are shown at. */
const CADENCES = [
  [120, '19 to 22 ms', between(19, 22), 3],
  [120, '12 to 17 ms', between(12, 17), 2],
  [120, '14 ms', steady(14), 2],
  [120, '26 ms', steady(26), 4],
  [60, '19 to 22 ms', between(19, 22), 2],
  [60, '40 ms', steady(40), 3],
] as const

test('a device time is begun and shown every N refreshes, N the fewest that hold every image read high behind the runs before it: 19 to 22 ms at 120 Hz every third, 14 ms every second, 26 ms every fourth, and at 60 Hz', async () => {
  const stage = await createStage()
  for (const [hz, name, load, cadence] of CADENCES) {
    const { shots } = await play(stage, display(hz, END_S), load),
      { begun, shown, unseen } = gaps(shots),
      at = `${name} at ${hz} Hz`
    assert.deepEqual(new Set(begun), new Set([cadence]), `${at}: begun ${begun.join('')}`)
    assert.deepEqual(new Set(shown), new Set([cadence]), `${at}: shown ${shown.join('')}`)
    assert.equal(unseen, 0, `${at}: every image shown`)
  }
})

test('a device time that steps from 19 to 15 ms at 120 Hz turns from every third refresh to every second once, never back', async () => {
  const load: Load = { gpu: (_, t) => (t < EVENT_MS ? 19 : 15), lead: () => CPU_MS },
    { shots } = await play(await createStage(), display(120, 14), load),
    { begun, shown } = gaps(shots, FROM_MS, 13500)
  for (const [what, values] of [
    ['begun', begun],
    ['shown', shown],
  ] as const) {
    assert.equal(values[0], 3, `${what} every third before: ${values.join('')}`)
    assert.equal(values.at(-1), 2, `${what} every second after: ${values.join('')}`)
    assert.equal(changes(values), 1, `${what} one turn: ${values.join('')}`)
  }
})

/** `[hz, name, base, slow ms, cadence]`: one slow image among steady ones. */
const SLOW = [
  [120, '30 ms among 14', steady(14), 30, 2],
  [120, '30 ms among 19 to 22', between(19, 22), 30, 3],
  [60, '45 ms among 26', steady(26), 45, 2],
] as const

test('one slow image costs one longer interval, longer by the refreshes it is shown late, then the cadence again: 30 ms among 14 ms at 120 Hz, among 19 to 22, and 45 among 26 at 60 Hz', async () => {
  const stage = await createStage()
  for (const [hz, name, base, ms, cadence] of SLOW) {
    const { shots } = await play(stage, display(hz, END_S), slowOnce(base, ms)),
      slow = shots.find((shot) => shot.at >= EVENT_MS)!,
      usual = shots.find((shot) => shot.at >= FROM_MS)!,
      late = slow.shown - slow.k - (usual.shown - usual.k),
      { begun, shown, unseen } = gaps(shots),
      at = `${name} at ${hz} Hz, shown ${late} late`
    assert.ok(late >= 0, `${at}`)
    for (const [what, values] of [
      ['begun', begun],
      ['shown', shown],
    ] as const) {
      const off = values.filter((value) => value !== cadence)
      assert.deepEqual(off, late ? [cadence + late] : [], `${at}: ${what} ${values.join('')}`)
    }
    assert.equal(unseen, 0, `${at}: every image shown`)
  }
})

test('a schedule whose images end past their refresh while its interval holds keeps its cadence, each image a refresh later: 19 to 21 ms timed and 2.5 untimed behind 2.2 ms of script at 120 Hz, never two frames in a row four refreshes apart', async () => {
  // Three refreshes, each image three on, hold the timed costs with the margin; 2.5 ms no timer
  // reads end a third of the images past their refresh — late frames, though 23.75 ms a frame
  // keeps the device within three refreshes. Refused, each image four on holds them at three; tried
  // again, a miss at a time, never two in a row: the costlier third of the images is never two in
  // a row. The next cadence, four refreshes for two seconds, is never taken.
  const load: Load = { ...between(19, 21), untimed: 2.5 },
    { shots } = await play(await createStage(), display(120, END_S), load),
    { begun } = gaps(shots, 3000)
  assert.ok(
    begun.every((by) => by === 3 || by === 4),
    begun.join(''),
  )
  const twice = begun.slice(1).filter((by, j) => by === 4 && begun[j] === 4).length
  assert.equal(twice, 0, begun.join(''))
})

test('a cadence whose frames come late though the costs read that it holds is left for the one that held, and tried again at waits that double: 14.5 ms timed, 4 more untimed, at 120 Hz', async () => {
  // Every second refresh, each image a refresh later, holds 14.5 ms behind 2.2 ms of script; the
  // 4 ms no timer reads make 18.75 ms a frame on the device with its present, past two refreshes:
  // its frames come late, it is refused for every third, and tried again a window on, then two,
  // then four — at 0.1 s, about 4 s and about 8.5 s, the next past the run's 12 s.
  const load: Load = { ...steady(14.5), untimed: 4 },
    { shots } = await play(await createStage(), display(120, END_S), load),
    begun = shots.filter((shot) => shot.at >= 500),
    steps = begun.slice(1).map((shot, j) => ({ at: shot.at, by: shot.k - begun[j].k }))
  // A frame begun after a miss of a refresh at two: three refreshes after the last, never four.
  assert.deepEqual(new Set(steps.map(({ by }) => by)), new Set([2, 3]))
  // The tries at two: frames begun two refreshes after the last, a second apart at most.
  const tries: { start: number; end: number }[] = []
  for (const { at, by } of steps) {
    const last = tries.at(-1)
    if (by !== 2) continue
    if (last && at - last.end < 1000) last.end = at
    else tries.push({ start: at, end: at })
  }
  const said = tries.map(({ start, end }) => `${Math.round(start)}-${Math.round(end)}`).join(' ')
  assert.equal(tries.length, 3, said)
  for (let n = 1; n < tries.length; n++)
    assert.ok(
      tries[n].start - tries[n - 1].end >= SAMPLE_MS * 2 ** (n - 1),
      `try ${n + 1}: ${said}`,
    )
})
