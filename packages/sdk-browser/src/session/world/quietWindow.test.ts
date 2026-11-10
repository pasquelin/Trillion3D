// The world's quiet window asks one frame at a time, at the earliest deadline asked: a later ask
// leaves it, an earlier one brings it forward; cleared, it asks none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { QUIET_MS, createQuietTimer, quietNow } from './quietWindow.ts'

/** A timer on a clock the test moves with the mocked timers; `woken` the times it asked a frame. */
function timerOn(t: test.TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let clock = 0
  const woken: number[] = []
  const timer = createQuietTimer(
    () => clock,
    () => void woken.push(clock),
  )
  const advance = (ms: number) => {
    for (let k = 0; k < ms; k++) {
      clock++
      t.mock.timers.tick(1)
    }
  }
  return { timer, woken, advance }
}

test('the earliest frame asked stands: a later ask leaves it, an earlier one brings it forward', (t) => {
  const { timer, woken, advance } = timerOn(t)
  timer.later(100)
  timer.later()
  advance(2 * QUIET_MS)
  assert.deepEqual(woken, [100], 'a later ask leaves the earlier frame')
  timer.later()
  advance(10)
  timer.later(40)
  advance(2 * QUIET_MS)
  assert.deepEqual(woken, [100, 2 * QUIET_MS + 50], 'an earlier ask brings it forward, once')
})

test('a timer cleared asks no frame', (t) => {
  const { timer, woken, advance } = timerOn(t)
  timer.later()
  timer.clear()
  advance(2 * QUIET_MS)
  assert.deepEqual(woken, [])
})

test("the time a world's waits read: its clock when it has one, else the wall clock", (t) => {
  t.mock.method(performance, 'now', () => 1234)
  assert.equal(
    quietNow(() => 7),
    7,
  )
  assert.equal(quietNow(undefined), 1234)
})
