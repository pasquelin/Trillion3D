// The monotone expiry queue (`expiryQueue.ts`): a reading lists the indices it passed, and those alone, each once; most
// of them at once, it lets every one go and lists none; and it walks what it passes and the bucket it falls in, never
// every index it holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createExpiryQueue } from './expiryQueue.ts'
import { lcgRandom } from './random.ts'

test('a reading lists the indices it passed, and those alone; most of them at once, it lets all go', () => {
  const queue = createExpiryQueue()
  const listed: number[] = []
  const due = { add: (index: number) => listed.push(index) }
  ;[5, 1, 9, 3, 7, 20, 30, 40, 50, 60].forEach((until, index) => queue.hold(index, until))
  queue.hold(2, 2)
  queue.release(4)
  queue.hold(11, Infinity)
  assert.ok(queue.expire(6, due) >= 4)
  assert.deepEqual(
    listed.sort((a, b) => a - b),
    [0, 1, 2, 3],
    'the one moved to 2 among them, the one let go and the one held for ever not',
  )
  listed.length = 0
  assert.equal(queue.expire(6, due), 0, 'a reading that did not move walks nothing')
  assert.deepEqual(listed, [], 'each passed once')
  queue.hold(0, 6)
  assert.ok(queue.expire(7, due) >= 0)
  assert.deepEqual(listed, [0], 'held until the reading itself, passed by the next')
  listed.length = 0
  assert.equal(queue.expire(45, due), -1, 'four of six passed: all let go')
  assert.deepEqual(listed, [])
  queue.hold(3, 50)
  queue.clear(0)
  assert.equal(queue.expire(1000, due), 0, 'cleared: nothing held')
})

test('a reading counts each index it walks once: those it passed, and the others of the bucket it fell in', () => {
  const queue = createExpiryQueue()
  const listed: number[] = []
  // Over 0, the reading 6 falls in the bucket of 5 and 7; 1 lies in one below it, 1000 in one above it.
  queue.hold(0, 5)
  queue.hold(1, 7)
  queue.hold(2, 1000)
  queue.hold(3, 1)
  assert.equal(queue.expire(6, { add: (index) => listed.push(index) }), 3, '1, 5 and 7 walked')
  assert.deepEqual(
    listed.sort((a, b) => a - b),
    [0, 3],
  )
})

test('a reading lists what a scan of every key held lists, its keys up to the most a double counts', () => {
  const random = lcgRandom(11)
  const queue = createExpiryQueue()
  /** The keys held by index, `Infinity` where none: what the queue must answer, read by a plain scan. */
  const held = new Float64Array(300).fill(Infinity)
  const listed = new Set<number>()
  const due = { add: (index: number) => listed.add(index) }
  let now = 0,
    jumps = 0,
    passes = 0
  for (let reading = 0; reading < 4000; reading++) {
    if (random() < 0.002) {
      now = Math.floor(random() * 2 ** 20)
      queue.clear(now)
      held.fill(Infinity)
    } else {
      const scale = 2 ** Math.floor(random() * 52)
      now = Math.min(now + Math.floor(random() * scale) * (random() < 0.3 ? 0 : 1), 2 ** 52)
    }
    let passed = 0,
      kept = 0
    for (const until of held)
      if (until < now) passed++
      else if (until < Infinity) kept++
    listed.clear()
    const walked = queue.expire(now, due)
    if (walked < 0) {
      assert.ok(passed > kept, `reading ${reading}: ${passed} passed, ${kept} kept, all let go`)
      jumps++
      held.fill(Infinity)
      assert.equal(listed.size, 0, 'all let go: none listed')
    } else {
      assert.ok(
        passed <= kept,
        `reading ${reading}: ${passed} passed, ${kept} kept, not all let go`,
      )
      assert.ok(walked >= passed && walked <= passed + kept, `reading ${reading}: ${walked} walked`)
      for (let index = 0; index < held.length; index++) {
        assert.equal(listed.has(index), held[index] < now, `reading ${reading}: index ${index}`)
        if (held[index] < now) held[index] = Infinity
      }
      if (passed > 0) passes++
    }
    for (let k = Math.floor(random() * 40); k > 0; k--) {
      const index = Math.floor(random() * held.length)
      if (random() < 0.2) {
        queue.release(index)
        held[index] = Infinity
      } else {
        const room =
          random() < 0.05 ? Infinity : Math.floor(random() * 2 ** Math.floor(random() * 52))
        queue.hold(index, now + room)
        held[index] = now + room
      }
    }
  }
  assert.ok(jumps > 10 && passes > 300, `${jumps} readings let all go, ${passes} listing`)
})

test('a reading walks what it passes and the bucket it falls in: an index once a bucket at most', () => {
  const random = lcgRandom(3)
  const queue = createExpiryQueue()
  const due = { add: () => {} }
  const count = 20000
  // Keys spread over a long travel, each held again a span on once passed.
  for (let index = 0; index < count; index++) queue.hold(index, Math.floor(random() * 2 ** 30))
  let walked = 0,
    passed = 0,
    readings = 0
  const again = { add: (index: number) => (passed++, again.held.push(index)), held: [] as number[] }
  for (let now = 0; now < 2 ** 30; now += 1 + Math.floor(random() * 2 ** 16)) {
    again.held.length = 0
    const read = queue.expire(now, again)
    assert.ok(read >= 0, 'a step passes few')
    walked += read
    readings++
    for (const index of again.held) queue.hold(index, now + Math.floor(random() * 2 ** 30))
  }
  assert.ok(readings > 10000, `${readings} readings`)
  // Keys of 30 bits: 30 buckets an index may be walked in before it is passed.
  assert.ok(
    walked <= 30 * passed && walked < readings * count * 0.01,
    `${walked} indices walked for ${passed} passed, ${count} held over ${readings} readings`,
  )
  assert.equal(queue.expire(2 ** 40, due), -1, 'every key passed: all let go')
})
