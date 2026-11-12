// The world's quiet window wakes what it steps once a wait passed, one timer at a time at the earliest
// deadline asked: a later ask leaves it, an earlier one brings it forward. Its waits read the world's
// clock when it has one, else the wall clock.
import test from 'node:test'
import assert from 'node:assert/strict'
import { QUIET_MS, later, quietNow, type QuietTimer } from './quietWindow.ts'

/** A timer on a world's clock the test moves with the mocked timers; `woken` the times it woke. */
function timerOn(t: test.TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const clock = new Float64Array(1)
  const woken: number[] = []
  const held: QuietTimer = {
    timer: undefined,
    timerAt: 0,
    parts: { clock },
    wake: () => void woken.push(clock[0]),
  }
  const advance = (ms: number) => {
    for (let k = 0; k < ms; k++) {
      clock[0]++
      t.mock.timers.tick(1)
    }
  }
  return { held, woken, advance }
}

test('the earliest wake asked stands: a later ask leaves it, an earlier one brings it forward', (t) => {
  const { held, woken, advance } = timerOn(t)
  later(held, 100)
  later(held)
  advance(2 * QUIET_MS)
  assert.deepEqual(woken, [100], 'a later ask leaves the earlier wake')
  later(held)
  advance(10)
  later(held, 40)
  advance(2 * QUIET_MS)
  assert.deepEqual(woken, [100, 2 * QUIET_MS + 50], 'an earlier ask brings it forward, once')
})

test("the time a world's waits read: its clock when it has one, in place, else the wall clock", (t) => {
  t.mock.method(performance, 'now', () => 1234)
  const clock = Float64Array.of(7)
  assert.equal(quietNow({ parts: { clock } }), 7)
  clock[0] = 9
  assert.equal(quietNow({ parts: { clock } }), 9, 'its slot as it stands')
  assert.equal(quietNow({ parts: {} }), 1234)
})
