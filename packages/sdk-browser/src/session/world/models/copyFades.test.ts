// The fade groups of the copies of models' instances, the reference's `InstancingFadeOutParams` of a
// primitive: one group a pair of distances, shared and counted, freed by its last holder; none
// without an end (the reference's fade of 0, wholly visible); the table the decode reads, one word a
// group, the start and one over the run at the view's scale (`CalcInstancingFadeOutParams`), 1 for an
// end at or before the start, and the same table while nothing moved; past the last group, none, the
// page told once by name. The groups are the engine's,
// which the other tests of a process take too: these take distances no other test takes, and read
// the indices they are given, never an index of their own guess.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fromHalf } from '../../../../../math/src/float/half.ts'
import { collectUntil } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { PLACEMENT_FADE_GROUPS } from '../../../geometry/dag/info/placementInfoLayout.ts'
import { fadeGroupOf, fadeTable, forgetFadeGroup } from './copyFades.ts'
import type { ModelInstances } from './modelInstances.ts'

/** An object of a model's instances fading from `start` to `end` metres. */
const copiesFading = (start: number, end: number) =>
  ({ instanceStartCullDistance: start, maxDrawDistance: end }) as ModelInstances

/** Group `group`'s fade in `table`: its start and its scale. */
const fadeOf = (table: Uint32Array, group: number) => [
  fromHalf(table[group] & 0xffff),
  fromHalf(table[group] >>> 16),
]

/** A session's runtime, which keeps its table. */
const session = {}

test('one group a pair of distances, shared, freed by its last holder; none without an end', () => {
  const a = copiesFading(41, 61),
    b = copiesFading(41, 61),
    c = copiesFading(11, 31)
  const group = fadeGroupOf(a)
  assert.ok(group > 0)
  assert.equal(fadeGroupOf(b), group, 'the same distances, the same group')
  assert.equal(fadeGroupOf(a), group, 'asked again, held')
  const other = fadeGroupOf(c)
  assert.notEqual(other, group)
  assert.equal(fadeGroupOf(copiesFading(41, 0)), 0, 'no end: no fade, as the reference’s')
  forgetFadeGroup(a)
  assert.equal(fadeGroupOf(copiesFading(5.5, 6.5)) === group, false, 'still held by the other')
  forgetFadeGroup(b)
  const freed = fadeGroupOf(copiesFading(71, 91))
  assert.equal(freed, group, 'its index taken again once its last holder let it go')
  // An object whose distances move takes the new pair's group and lets its own go: its index,
  // freed, is the new one's.
  const moving = copiesFading(1.5, 2.5)
  const index = fadeGroupOf(moving)
  assert.ok(
    Math.abs(fadeOf(fadeTable(1, session), index)[1] - 1) < 1e-3,
    'one over the metre it runs',
  )
  Object.assign(moving, { maxDrawDistance: 3.5 })
  assert.equal(fadeGroupOf(moving), index)
  assert.ok(
    Math.abs(fadeOf(fadeTable(1, session), index)[1] - 0.5) < 1e-3,
    'one over the two it runs now',
  )
})

test('the table holds each group’s start and scale at the view’s scale; the same table while nothing moved', () => {
  const group = fadeGroupOf(copiesFading(21, 31)),
    sharp = fadeGroupOf(copiesFading(51, 51))
  const table = fadeTable(1, session)
  assert.equal(fadeOf(table, group)[0], 21)
  assert.ok(Math.abs(fadeOf(table, group)[1] - 0.1) < 1e-4, 'one over the 10 m it runs')
  assert.deepEqual(fadeOf(table, sharp), [51, 1], 'an end at its start drops at once')
  assert.equal(table[0], 0, 'group 0: none')
  assert.equal(fadeTable(1, session), table, 'the same while nothing moved')
  // At twice the view distance, the fade starts at 42 m and runs 20 m.
  const twice = fadeTable(2, session)
  assert.notEqual(twice, table)
  assert.equal(fadeOf(twice, group)[0], 42)
  assert.ok(Math.abs(fadeOf(twice, group)[1] - 0.05) < 1e-4)
})

test('past the last group, a new pair draws no fade and the page is told once, by name', (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const taken: ModelInstances[] = []
  let group = 1
  // Pairs no other test takes, until the groups are all taken: one more, past them, has none.
  for (let k = 0; group > 0 && k <= PLACEMENT_FADE_GROUPS; k++) {
    taken.push(copiesFading(100_000 + k, 200_000 + k))
    group = fadeGroupOf(taken.at(-1)!)
  }
  assert.equal(group, 0, 'a pair past the groups: no fade')
  assert.equal(fadeGroupOf(copiesFading(300_001, 300_002)), 0)
  const told = warned.mock.calls.map((call) => String(call.arguments[0]))
  assert.equal(told.length, 1, 'told once')
  assert.match(told[0]!, /FADE_GROUPS_FULL/)
  for (const copies of taken) forgetFadeGroup(copies)
})

test('two sessions at two scales each keep their table: neither is made again at each frame', () => {
  const group = fadeGroupOf(copiesFading(12, 22))
  const near = {},
    far = {}
  const half = fadeTable(0.5, near),
    whole = fadeTable(1, far)
  // A frame of each, in turn: each is given the table it had.
  assert.equal(fadeTable(0.5, near), half)
  assert.equal(fadeTable(1, far), whole)
  assert.equal(fadeTable(0.5, near), half)
  assert.equal(fadeOf(half, group)[0], 6)
  assert.equal(fadeOf(whole, group)[0], 12)
})

test("a model the page lets go of, never destroyed — a closed world's —, lets its group go with it", async () => {
  const group = (() => fadeGroupOf(copiesFading(123, 457)))()
  assert.ok(group > 0)
  assert.ok(
    await collectUntil(() => fadeTable(1, {})[group] === 0, 20, 5),
    'its index free for the next pair',
  )
})
