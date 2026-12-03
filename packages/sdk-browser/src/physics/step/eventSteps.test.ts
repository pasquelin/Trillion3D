// Each contact event reaches the page with the fixed step whose run found it
// (`tickResults.gather`), whatever the steps a tick holds: the worker's own code
// (`physicsWorker.ts`) run on the committed module, against the same steps taken straight on it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { EVENT_WORDS, FLAG } from '../../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { startModule } from '../module.fixture.ts'
import { eventStepsAt, resultWords } from '../protocol.ts'
import { body } from '../records.fixture.ts'
import { startedWorker } from '../worker.fixture.ts'

test('each event reaches the page with the step that found it, in order, four steps a tick', async () => {
  const limits = { contactEvents: 8 }
  const { sent, receive, budget } = await startedWorker(() => 0, limits)
  const writer = new CommandWriter()
  writer.gravity([0, -9.81, 0])
  writer.add(body(0, 0, -50, 50))
  // Crates landing on the floor one after the other, each telling its events.
  for (let i = 1; i < 4; i++) writer.add(body(i, 2, 0.6 + 0.5 * i, 0.1, FLAG.events))
  const scene = writer.take(),
    copy = scene.slice()
  // The same steps straight on the module: the step of each event, in order.
  const jolt = await startModule({ bodies: 8, ...limits })
  const expected: number[] = []
  for (let step = 1; step <= 60; step++) {
    jolt.step(step === 1 ? scene : null, PHYSICS_STEP)
    for (let e = jolt.events().length / EVENT_WORDS; e > 0; e--) expected.push(step)
  }
  assert.ok(new Set(expected).size > 1, `events at several steps: ${expected}`)
  // Frames of four steps; each tick's buffer read and handed back, as the page does.
  const bound = resultWords(budget) * 4
  let read = 0
  const found: number[] = []
  receive({ type: 'commands', words: copy })
  for (let to = 4; to <= 60; to += 4) {
    receive({ type: 'advance', to, steps: 4 })
    for (; read < sent.length; read++) {
      const m = sent[read]
      if (m.type !== 'results') continue
      for (const step of new Uint32Array(m.buffer, eventStepsAt(budget) * 4, m.events))
        found.push(step)
      receive({ type: 'buffer', buffer: new ArrayBuffer(bound) })
    }
  }
  assert.deepEqual(found, expected)
})
