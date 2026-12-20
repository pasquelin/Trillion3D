// The trees the physics worker builds for the GPU debris: a shape read once for all its placements, the
// bound of a turn, what a question replaces or drops, then the worker's own messages around a step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { body } from '../records.fixture.ts'
import { startedWorker } from '../worker.fixture.ts'
import { createTileTrees, type TreeAnswer, type TreeAsk } from './tileTrees.ts'

/** Question `ask` of slot `index` for the shape `handle`, `x` metres along. */
const asking = (index: number, ask: number, handle: number, x = 0): TreeAsk => ({
  ...{ type: 'tileTree', index, ask, handle, position: [x, 0, 0], rotation: [0, 0, 0, 1] },
  ...{ scale: [1, 1, 1], friction: 0.5, restitution: 0.25 },
})

/** `count` triangles side by side on the ground. */
const strip = (count: number) =>
  Float32Array.from({ length: 9 * count }, (_, k) =>
    k % 9 === 5 || k % 9 === 6 ? (Math.floor(k / 9) % 64) + 1 : k % 3 ? 0 : Math.floor(k / 9) % 64,
  )

/** Trees whose shapes have the triangles `sizes` says, by handle, their turns run by hand. */
function trees(sizes: Record<number, number>) {
  const reads: number[] = [],
    told: TreeAnswer[] = [],
    failed: unknown[] = [],
    turns: (() => void)[] = []
  const of = createTileTrees(
    (handle) => {
      reads.push(handle)
      if (!(handle in sizes)) throw new Error('no such shape')
      return strip(sizes[handle])
    },
    (answer) => told.push(answer),
    (error) => failed.push(error),
    (turn) => turns.push(turn),
  )
  return { ...of, reads, told, failed, turns, asks: () => told.map(({ ask }) => ask) }
}

test('a shape is read once for its placements, each tree built where its placement stands', () => {
  const { ask, forget, reads, told, turns } = trees({ 7: 2 })
  ask(asking(1, 1, 7, 10), false)
  ask(asking(2, 2, 7, -10), false)
  assert.deepEqual([reads, turns.length], [[], 1], 'nothing is built in the message')
  turns[0]()
  assert.deepEqual(reads, [7])
  const [one, two] = told.map(({ tree }) => tree!)
  assert.equal(one.centre[0] - two.centre[0], 20)
  assert.deepEqual(one.triangles, two.triangles)
  assert.equal(one.triangles[3], 0.5)
  forget(7)
  ask(asking(1, 3, 7), false)
  turns[1]()
  assert.deepEqual(reads, [7, 7])
})

test('a turn builds 4096 triangles at most, and the next goes on', () => {
  const { ask, turns, asks } = trees({ 1: 3000, 2: 1096, 3: 1 })
  // The shape of each slot, in order: their questions are numbered from 1.
  ;[1, 2, 3, 1, 1].forEach((handle, slot) => ask(asking(slot, slot + 1, handle), false))
  const built: number[][] = []
  for (let n = 0; n < turns.length; n++) {
    turns[n]()
    built.push(asks().slice(built.flat().length))
  }
  assert.deepEqual(built, [[1, 2], [3, 4], [5]])
})

test('a question replaces its slot’s last, and a shape forgotten is asked no more', () => {
  const { ask, forget, stop, ran, turns, asks, failed, told } = trees({ 1: 1, 2: 0 })
  ask(asking(1, 1, 1), true)
  ask(asking(1, 2, 1), true)
  assert.equal(turns.length, 0, 'behind commands not run yet')
  ran()
  turns[0]()
  assert.deepEqual(asks(), [2])
  ask(asking(2, 3, 1), true)
  forget(1)
  ran()
  assert.equal(turns.length, 1)
  ask(asking(2, 4, 2), false)
  turns[1]()
  assert.deepEqual(told[1], { type: 'tileTree', index: 2, ask: 4, triangles: 0, tree: undefined })
  ask(asking(3, 5, 99), false)
  turns[2]()
  assert.match(String(failed[0]), /no such shape/)
  stop()
  ask(asking(4, 6, 2), false)
  turns[3]()
  assert.deepEqual(asks(), [2, 4, 6])
})

test('the worker answers behind the commands sent before the question, which wait for a step', async () => {
  const { sent, receive } = await startedWorker(() => 0)
  const turn = () => new Promise((done) => setTimeout(done, 5))
  const told = () => sent.filter((m) => m.type === 'tileTree').map(({ ask }) => ask)
  const writer = new CommandWriter()
  writer.add(body(0, 0, 0, 0.5))
  receive({ type: 'commands', words: writer.take() })
  receive(asking(0, 1, 7))
  await turn()
  assert.deepEqual(told(), [])
  receive({ type: 'advance', to: 1, steps: 1 })
  await turn()
  assert.deepEqual(told(), [1])
  receive(asking(0, 2, 7))
  assert.deepEqual(told(), [1], 'after the messages already come')
  await turn()
  assert.deepEqual(told(), [1, 2])
})
