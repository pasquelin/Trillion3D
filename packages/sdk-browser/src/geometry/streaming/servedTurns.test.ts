import test from 'node:test'
import assert from 'node:assert/strict'
import { createFrameBudget } from '../integration/frameBudget.ts'
import { createServedTurns } from './servedTurns.ts'

/** `turns` reads chained one after another, as a streamer chains them — each `cost` ms of work on a
 *  clock the work itself moves —, against a `budget`: the ms each task spent. */
async function chained(turns: number, cost: number, budget: number) {
  let clock = 0,
    tasks = 0
  const nextTask = () =>
    new Promise<void>((done) =>
      setImmediate(() => {
        tasks++
        done()
      }),
    )
  const turn = createServedTurns(createFrameBudget(budget, { now: () => clock }), nextTask)
  const spent = new Map<number, number>()
  for (let read = 0; read < turns; read++) {
    await turn()
    spent.set(tasks, (spent.get(tasks) ?? 0) + cost)
    clock += cost
  }
  return [...spent.values()]
}

test('reads already in memory are served a slice of the main thread at a time', async () => {
  const slices = await chained(20, 1, 2)
  assert.deepEqual(slices, Array(10).fill(2), 'two reads of 1 ms in each 2 ms slice')
})

test('a read longer than the slice still passes, alone in its task', async () => {
  assert.deepEqual(await chained(4, 10, 2), [10, 10, 10, 10])
})

test('cheap reads fill one slice and leave the task to the next', async () => {
  const slices = await chained(100, 0.25, 2)
  assert.ok(
    slices.every((ms) => ms <= 2),
    `${slices}`,
  )
  assert.equal(slices.length, 13)
})
