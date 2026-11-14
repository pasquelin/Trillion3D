// The grid's judge (`paceGridRule.fixture.ts`) reads a page's schedule in the page's refreshes: where
// the browser gives it every other refresh of the display, two of the display's — its frames begun
// at the ticks it is given, a held frame waiting for the next of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { broken, even, judge, riseReadMs, unreadRise } from './paceGridRule.fixture.ts'
import { display, shotOf } from './paceGridQueue.fixture.ts'

/** Frames begun at every other refresh of 60 Hz, a tick and a tick, then two ticks, apart — 4/3 of
 *  a tick on average —, each image shown five refreshes on, every frame after one tick holding its
 *  submit a tick, as a pace held 1.33 ticks at its delay shows them. */
function givenEveryOther() {
  const { vsyncs } = display(60, 3)
  const shots: ReturnType<typeof shotOf>[] = []
  for (let i = 0, k = 0; k + 5 < vsyncs.length; i++, k += i % 3 === 0 ? 4 : 2) {
    const shot = shotOf(k, vsyncs[k], 40, 0, 2, 1000 / 30)
    Object.assign(shot, { shown: k + 5, presents: 1, order: i, task: k + 4, end: vsyncs[k + 5] })
    if (i % 3 !== 0) Object.assign(shot, { held: true, heldMs: 1000 / 30 })
    shots.push(shot)
  }
  return { shots, vsyncs }
}

test('a page given every other refresh is judged on the ticks it is given: its whole intervals about its spacing, a hold of one of them', () => {
  const { shots, vsyncs } = givenEveryOther()
  const ticks = judge(shots, vsyncs, 0, 2500, 2)
  assert.deepEqual([...ticks.intervals.keys()].sort(), [1, 2], 'a tick and two')
  assert.ok(Math.abs(ticks.spacing - 4 / 3) < 0.05, `${ticks.spacing} ticks`)
  assert.ok(Math.abs(ticks.maxHeld - 1) < 1e-9, `held ${ticks.maxHeld} tick`)
  assert.ok(even(ticks), 'rule (b)')
  assert.deepEqual(broken(ticks, 30, 40), [], 'nothing broken at 30 ticks a second')
  // Read in the display's refreshes, the same images were two intervals apart and held two.
  const refreshes = judge(shots, vsyncs, 0, 2500)
  assert.deepEqual([...refreshes.intervals.keys()].sort(), [2, 4])
  assert.deepEqual(broken(refreshes, 30, 40), ['b', 'd'])
})

/** A frame at every refresh of 60 Hz, each image shown a refresh on, those begun at the refreshes
 *  `late` a refresh later: the changes of delay rule (e) counts, the images a drift begun at 1 s
 *  shows late before its rise can be read excused (`unreadRise`). */
function driftChanges(late: number[]) {
  const { vsyncs } = display(60, 3),
    shots: ReturnType<typeof shotOf>[] = []
  for (let k = 0; k + 2 < vsyncs.length; k++) {
    const shot = shotOf(k, vsyncs[k], 10, 0, 0, 1000 / 60)
    Object.assign(shot, { shown: k + (late.includes(k) ? 2 : 1), presents: 1, order: k })
    shots.push(shot)
  }
  const excused = unreadRise(shots, 1000, 1, 60)
  return judge(
    shots.filter((shot) => !excused.has(shot)),
    vsyncs,
    0,
    2500,
  ).delayChanges
}

test('rule (e) excuses the images a drift shows late before its rise can be read: three within the read time, never a fourth nor one after it', () => {
  // Read from its fourth cost, each filed a refresh after its work: 83 ms at every refresh of 60 Hz.
  assert.ok(Math.abs(riseReadMs(1, 1000 / 60) - 5000 / 60) < 1e-9)
  assert.equal(driftChanges([61, 62, 63]), 0, 'three begun before the rise can be read')
  assert.equal(driftChanges([61, 62, 63, 64]), 2, 'a fourth: none excused')
  assert.equal(driftChanges([61, 70]), 2, 'one begun after the read time counts')
})
