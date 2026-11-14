// A step the page's hooks wrote for is sent apart (`advance.apart`): it takes a tick of its own, so
// the page holds each step's state, waiting for a buffer rather than sharing the tick of the step
// before it; steps sent together share a tick while the page holds both buffers. The worker's own
// code (`physicsWorker.ts`) on the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { resultWords } from '../protocol.ts'
import { body } from '../records.fixture.ts'
import { startedWorker } from '../worker.fixture.ts'

test('steps sent apart take a tick each, waiting for a buffer; sent together, they share one', async () => {
  const { sent, receive, budget } = await startedWorker(() => 0)
  const writer = new CommandWriter()
  writer.gravity([0, -9.81, 0])
  // A crate falling from 10 m: awake through every step sent.
  writer.add(body(1, 2, 10, 0.1))
  receive({ type: 'commands', words: writer.take() })
  /** Each tick sent: its steps, and the page's step it stands at. */
  const ticks = () => sent.flatMap((m) => (m.type === 'results' ? [[m.steps, m.step]] : []))
  const bound = resultWords(budget) * 4
  for (let to = 1; to <= 4; to++) receive({ type: 'advance', to, steps: 1, apart: true })
  // Both buffers went, the third step staged; the fourth waits for the third's tick to go.
  assert.deepEqual(ticks(), [
    [1, 1],
    [1, 2],
  ])
  receive({ type: 'buffer', buffer: new ArrayBuffer(bound) })
  receive({ type: 'buffer', buffer: new ArrayBuffer(bound) })
  assert.deepEqual(ticks().slice(2), [
    [1, 3],
    [1, 4],
  ])
  // The page holds both buffers again: steps sent together share the staged tick.
  for (let to = 5; to <= 8; to++) receive({ type: 'advance', to, steps: 1 })
  receive({ type: 'buffer', buffer: new ArrayBuffer(bound) })
  assert.deepEqual(ticks().slice(4), [[4, 8]])
})
