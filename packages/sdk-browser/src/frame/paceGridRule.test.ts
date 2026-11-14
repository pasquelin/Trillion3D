// The pace's rule on a page given fewer ticks than its display has refreshes
// (`paceGridRule.fixture.ts` `onTicks`, `evenOnTicks`), on stand-in laws' windows written image by
// image — frames begun on the page's ticks at gaps in turn, each image shown at the delay its place
// in its run of short gaps gives — on a 60-Hz display that gives the page every other refresh and
// shows it between them, or at those alone; and the rule of a page given every refresh, the same
// with the display's masks as without them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../math/src/sequence/lists.ts'
import { display, shotOf, type Display, type Shot } from './paceGridQueue.fixture.ts'
import { broken, judge, shows, underC } from './paceGridRule.fixture.ts'

/** The stand-ins' GPU cost, ms, on a page given `GIVEN` ticks a second of a display at `HZ`. */
const COST = 40,
  GIVEN = 30,
  HZ = 60
const every = display(HZ, 10),
  between = display(HZ, 10, { cap: { at: 0, every: 2 } }),
  onTicks = display(HZ, 10, { cap: { at: 0, every: 2, onTicks: true } })

/** A stand-in law: its frames begun `gaps` refreshes apart in turn, the image after a gap of the
 *  longest of them the first of its run; image `i`, `run` gaps into its run, shown `delay(run, i)`
 *  refreshes after its frame began; one begun after a short gap held `held` ms; its slot turned
 *  from image `turnAt` on. */
type StandIn = {
  gaps: readonly number[]
  delay: (run: number, i: number) => number
  held?: number
  turnAt?: number
}

/** `law`'s window on `shown`: 120 images from refresh 10. */
function windowOf(shown: Display, law: StandIn) {
  const shots: Shot[] = [],
    long = maxOf(law.gaps)
  for (let i = 0, k = 10, run = 0; i < 120; i++) {
    const after = i >= (law.turnAt ?? Infinity) ? 2 : 1,
      shot = shotOf(k, shown.vsyncs[k], COST, 0, after, 1000 / GIVEN)
    Object.assign(shot, { presents: 1, order: i + 1, shown: k + law.delay(run, i) })
    if (law.held && run > 0) Object.assign(shot, { held: true, heldMs: law.held })
    shots.push(shot)
    const gap = law.gaps[i % law.gaps.length]
    run = gap === long ? 0 : run + 1
    k += gap
  }
  return shots
}

/** What `law` on `shown` breaks of the rule and lists under (c), and its line. */
function verdictOf(shown: Display, law: StandIn) {
  const j = judge(windowOf(shown, law), shown.vsyncs, 0, Infinity, shown)
  return { breaks: broken(j, GIVEN, COST), listed: underC(j, GIVEN, COST), line: shows(j) }
}

/** 40 ms behind no lead as today's law shows it between the ticks: 1.25 ticks, the image after the
 *  long gap and the next a refresh before the two after them, their work queued behind the run. */
const lead0: StandIn = { gaps: [4, 2, 2, 2], delay: (run) => (run < 2 ? 3 : 4) }
/** 40 ms behind 6 ms: runs of three and four short gaps (1.23 ticks), the frames after a short gap
 *  held to the next tick, 27.33 ms past their script; the fourth and fifth of a run a refresh
 *  later. */
const lead6: StandIn = {
  gaps: [4, 2, 2, 2, 4, 2, 2, 2, 2, 4, 2, 2, 2],
  delay: (run) => (run < 3 ? 5 : 6),
  held: 1000 / GIVEN - 6,
}

test('a page given every other refresh, shown between them: two delays a refresh apart that follow the gaps hold, at the rate the cost allows', () => {
  for (const law of [lead0, lead6]) {
    const { breaks, listed, line } = verdictOf(between, law)
    assert.deepEqual([breaks, listed], [[], []], line)
    assert.match(line, /ticks \{1:\d+ 2:\d+\} \(spacing 1\.2\d\)/)
  }
  assert.match(verdictOf(between, lead6).line, /\(0\.82 tick at most\)/)
})

/** `lead0`'s delays, the second image of a run shown a refresh later from the 60th image on. */
const drift = (run: number, i: number) => (run === 0 || (run === 1 && i < 60) ? 3 : 4)

test('a stand-in law of three delays, of two delays apart, of a delay drifting from the gaps or a pace that turns breaks (b)', () => {
  const laws: [string, StandIn][] = [
    ['three delays', { ...lead0, delay: (run) => [3, 3, 4, 5][run] }],
    ['two delays two refreshes apart', { ...lead0, delay: (run) => (run < 2 ? 3 : 5) }],
    ['a delay drifting', { ...lead0, delay: drift }],
    ['a pace that turns', { ...lead0, turnAt: 60 }],
  ]
  for (const [name, law] of laws) {
    const { breaks, line } = verdictOf(between, law)
    assert.deepEqual(breaks, ['b'], `${name}: ${line}`)
  }
})

test('a hold of two ticks breaks (d), one does not', () => {
  assert.deepEqual(verdictOf(between, { ...lead6, held: 1000 / GIVEN }).breaks, [])
  assert.deepEqual(verdictOf(between, { ...lead6, held: 2000 / GIVEN }).breaks, ['d'])
})

test('a stand-in law that shows fewer images is listed under (c), and breaks (d) under its floor', () => {
  const four = verdictOf(onTicks, { gaps: [4, 2, 2], delay: () => 4 }),
    whole = verdictOf(onTicks, { gaps: [4], delay: () => 4 })
  assert.deepEqual(four.breaks, [], four.line)
  assert.equal(four.listed.length, 1, four.line)
  assert.deepEqual(whole.breaks, ['d'], whole.line)
})

test('a page given every other refresh and shown at those alone holds one delay, never two', () => {
  const one = verdictOf(onTicks, { ...lead0, delay: () => 4 }),
    two = verdictOf(onTicks, { ...lead0, delay: (run) => (run < 2 ? 4 : 6) })
  assert.deepEqual(one.breaks, [], one.line)
  assert.deepEqual(two.breaks, ['b'], two.line)
})

test('a page given every refresh is judged with the display’s masks exactly as without them: the same reading, verdict and line', () => {
  const laws: StandIn[] = [
    { gaps: [2, 1, 1, 1], delay: () => 2 },
    { gaps: [2, 1, 1, 1], delay: (run) => (run < 2 ? 2 : 3) },
    { gaps: [2, 1, 1, 1], delay: () => 3, held: 1000 / HZ },
    { gaps: [2], delay: () => 2, turnAt: 60 },
  ]
  for (const law of laws) {
    const shots = windowOf(every, law),
      masked = judge(shots, every.vsyncs, 0, Infinity, every),
      plain = judge(shots, every.vsyncs, 0, Infinity)
    assert.deepStrictEqual(masked, plain)
    assert.equal(shows(masked), shows(plain))
    assert.doesNotMatch(shows(masked), /ticks|tick at most/)
    assert.deepEqual(broken(masked, HZ, COST), broken(plain, HZ, COST))
  }
})
