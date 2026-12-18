// A group's waiting placements stand in the order a Set of them would: the walk of the quiet ones
// stops at the first that is not, and a merge takes its placements in that order (`stepping.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Joined } from './cells.ts'
import { Waiting } from './waiting.ts'
import { sameNodes } from '../../../scene/host/world/sameNodes.fixture.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'

const record = () => ({ before: null, after: null }) as unknown as Joined

/** More than any list of these tests holds. */
const LONGEST = 64

/** The records from the first on, and from the last back: the links agree both ways. */
function order(list: Waiting) {
  const forward: Joined[] = [],
    back: Joined[] = []
  // Bounded: links gone wrong close a cycle, which must fail here and not walk for ever.
  for (let at = list.first; at && forward.length < LONGEST; at = at.after) forward.push(at)
  for (let at = list.last; at && back.length < LONGEST; at = at.before) back.unshift(at)
  assert.ok(forward.length < LONGEST && back.length < LONGEST, 'the links end')
  sameNodes(back, forward, 'the links back')
  assert.equal(list.size, forward.length)
  return forward
}

test('one that moves goes to the back, the others keeping their order', () => {
  const [a, b, c] = [record(), record(), record()]
  const list = new Waiting()
  for (const joined of [a, b, c]) list.push(joined)
  list.toBack(a)
  sameNodes(order(list), [b, c, a])
  list.toBack(a)
  sameNodes(order(list), [b, c, a], 'the last stays')
  list.toBack(c)
  sameNodes(order(list), [b, a, c])
})

test('one alone goes to the back and leaves an empty list', () => {
  const a = record()
  const list = new Waiting()
  list.push(a)
  list.toBack(a)
  sameNodes(order(list), [a])
  list.remove(a)
  sameNodes(order(list), [])
  assert.equal(list.first, null)
  assert.equal(list.last, null)
})

test('one that leaves keeps no neighbour, and those put before the others stand first', () => {
  const [a, b, c] = [record(), record(), record()]
  const list = new Waiting()
  list.push(a)
  list.push(b)
  list.remove(a)
  assert.equal(a.after, null)
  list.unshift(c)
  list.unshift(a)
  sameNodes(order(list), [a, c, b])
})

test('one put before the others of an empty list is its first and its last', () => {
  const [a, b] = [record(), record()]
  const list = new Waiting()
  list.unshift(a)
  list.push(b)
  sameNodes(order(list), [a, b])
})

test('seeded moves answer as a Set deleted from and added to does', () => {
  const random = lcgRandom(11)
  const records = Array.from({ length: 9 }, record),
    list = new Waiting()
  let truth = new Set<Joined>()
  for (let step = 0; step < 5000; step++) {
    const r = random(),
      joined = records[Math.floor(random() * records.length)]
    if (!truth.has(joined)) {
      if (r < 0.5) {
        list.push(joined)
        truth.add(joined)
      } else {
        list.unshift(joined)
        truth = new Set([joined, ...truth])
      }
    } else if (r < 0.6) {
      list.toBack(joined)
      truth.delete(joined)
      truth.add(joined)
    } else {
      list.remove(joined)
      truth.delete(joined)
    }
    sameNodes(order(list), [...truth])
  }
})

test('removing what does not wait changes nothing; one that does not wait goes to the back', () => {
  const [a, b, loose] = [record(), record(), record()]
  const waiting = new Waiting()
  waiting.push(a)
  waiting.push(b)
  waiting.remove(loose)
  assert.equal(waiting.size, 2)
  assert.ok(waiting.first === a && waiting.last === b)
  waiting.toBack(loose)
  assert.ok(waiting.last === loose)
  assert.equal(waiting.size, 3)
  waiting.toBack(loose)
  assert.equal(waiting.size, 3, 'the last stays where it is')
})
