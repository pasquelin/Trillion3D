// Scene queries asked every frame, as an arm camera asks its sweep: they read the last step and
// leave every step to the frame that owes it (`physicsWorker.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../sdk-core/src/physics/commands.ts'
import { HIT_AT } from '../../../sdk-core/src/physics/layout.ts'
import { rayDown } from './module.fixture.ts'
import { resultWords, type PhysicsResults } from './protocol.ts'
import { body } from './records.fixture.ts'
import { startedWorker } from './worker.fixture.ts'

test('a query every frame leaves each frame its step and reads the last step', async () => {
  const { sent, receive, budget } = await startedWorker(() => 0)
  const bound = resultWords(budget) * 4
  const ticks: PhysicsResults[] = [],
    answers: number[] = []
  let asked = 0
  const writer = new CommandWriter()
  writer.gravity([0, -9.81, 0])
  // The floor, its top at y = 0, and a static block over it that the page moves 1 m a frame.
  writer.add(body(0, 0, -50, 50))
  writer.add(body(1, 0, 5, 0.5))
  receive({ type: 'commands', words: writer.take() })
  receive({ type: 'advance', to: 1, steps: 1 })
  /** The page's frame `n`: the move written, then a query — the order a query asked between the
   *  move and the frame's flush gives at worst —, then the frame's one step; each tick's buffer
   *  handed back, as the page does. */
  const frame = (n: number) => {
    writer.teleport(1, [n, 5, 0], [0, 0, 0, 1])
    receive({ type: 'commands', words: writer.take() })
    for (const x of [n - 1, n]) receive({ type: 'cast', id: ++asked, query: rayDown(x) })
    receive({ type: 'advance', to: n + 1, steps: 1 })
    for (const m of sent.splice(0))
      if (m.type === 'cast') answers.push(m.hits[HIT_AT.body])
      else if (m.type === 'results') {
        ticks.push(m)
        receive({ type: 'buffer', buffer: new ArrayBuffer(bound) })
      }
  }
  for (let n = 1; n <= 30; n++) frame(n)
  assert.deepEqual(
    ticks.map((m) => m.steps),
    Array.from({ length: 31 }, () => 1),
    'one step a frame: a query neither stands in for a step nor takes one away',
  )
  // The block where the last step left it, not where the move that waits for the next puts it.
  assert.deepEqual(answers, Array.from({ length: 30 }, () => [1, 0]).flat())
})
