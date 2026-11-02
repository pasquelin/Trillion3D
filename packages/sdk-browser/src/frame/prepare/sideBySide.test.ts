import test from 'node:test'
import assert from 'node:assert/strict'
import { sideBySide } from './sideBySide.ts'

test('the steps start together, and their answers come back in the order of the list', async () => {
  const started: string[] = []
  const late = new Promise<number>((resolve) => setTimeout(() => resolve(1), 5))
  const answers = await sideBySide<[number, string]>([
    () => (started.push('first'), late),
    () => (started.push('second'), 'two'),
  ])
  assert.deepEqual(started, ['first', 'second'])
  assert.deepEqual(answers, [1, 'two'])
})

test('a refusal waits for every step, and the first of the list is said, whichever came first', async () => {
  let finished = false
  const slow = new Promise<void>((resolve) =>
    setTimeout(() => ((finished = true), resolve()), 5),
  ).then(() => {
    throw new Error('first of the list')
  })
  await assert.rejects(
    sideBySide([
      () => slow,
      () => Promise.reject(new Error('came first')),
    ]),
    /first of the list/,
  )
  assert.equal(finished, true)
})

test('a step that throws at once leaves the steps already started waited for', async () => {
  let finished = false
  const running = new Promise<void>((resolve) => setTimeout(() => ((finished = true), resolve()), 5))
  await assert.rejects(
    sideBySide([
      () => running,
      () => {
        throw new Error('closed')
      },
    ]),
    /closed/,
  )
  assert.equal(finished, true)
})
