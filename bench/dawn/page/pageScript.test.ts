// A page's script runs as a browser runs it: followed alone to its end while it moves, to its error
// where it throws; one that stands is left running for its frames (`../runs/finishScript.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { startScript, untilStands } from './pageScript.ts'

/** Nothing the page asked moves: `untilStands` reads the script alone. */
const still = { activity: () => 0, settle: async () => {} }

test('a script that ends with no frame is followed to its end; one that throws, to its error', async () => {
  const start = performance.now()
  const ends = startScript(() => sleep(20))
  await untilStands(ends, { ...still, standMs: 1000 })
  assert.equal(ends.state, 'ended')
  assert.ok(performance.now() - start < 500, 'its end, not a stand, ended the wait')
  const throws = startScript(async () => {
    throw new Error('page broke')
  })
  await untilStands(throws, { ...still, standMs: 1000 })
  assert.equal(throws.state, 'failed')
  assert.equal((throws.error as Error).message, 'page broke')
})

test('a script whose answers still move is waited for; one that stands is left running', async () => {
  let moved = 0
  const moving = setInterval(() => moved++, 5)
  setTimeout(() => clearInterval(moving), 60)
  const start = performance.now()
  const waits = startScript(() => new Promise(() => {}))
  await untilStands(waits, { activity: () => moved, settle: async () => {}, standMs: 40 })
  const waited = performance.now() - start
  assert.ok(waited >= 90, `stood ${waited} ms after it began: the stand counts from the last move`)
  assert.equal(waits.state, 'running')
})
