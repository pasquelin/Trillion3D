// A reverb's tail is drawn off the frame: a slice of about a millisecond a task, kept by its
// settings' values for every world of the page, the tails kept bounded.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { yieldToEventLoop } from '../../frame/scheduling.ts'
import { FakeContext, asContext } from './fakeAudio.fixture.ts'
import { tailOf } from './reverbTail.ts'

test('a long tail is drawn across many tasks, the frame given back each millisecond', async () => {
  const tail = tailOf(asContext(new FakeContext()), { decayTime: 6.25 })
  let turns = 0
  for (; !tail.buffer; turns++) await yieldToEventLoop()
  assert.ok(turns > 4, `drawn across ${turns} tasks`)
  assert.equal(tail.buffer.length, 6.25 * 48000)
})

test('equal settings share one tail; those kept are bounded, the one asked longest ago let go first', () => {
  const context = asContext(new FakeContext())
  const ask = (k: number) => tailOf(context, { decayTime: 0.1 + k / 100 })
  const [first, second] = [ask(0), ask(1)]
  assert.ok(ask(0) === first, 'equal values, one tail')
  assert.ok(tailOf(asContext(new FakeContext()), { decayTime: 0.1 }) === first, 'another world’s')
  for (let k = 2; k < 9; k++) ask(k)
  assert.ok(ask(0) === first, 'kept: asked again lately')
  assert.ok(ask(1) !== second, 'let go: the one asked longest ago')
})
