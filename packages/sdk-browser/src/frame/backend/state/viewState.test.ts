// The states a stage keeps by view (`./viewState.ts`) and the values it publishes (`./viewPublished.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { viewPublished } from './viewPublished.ts'
import { disposeViewStates, viewState, viewStateBytes } from './viewState.ts'

test('a view state is released with its view and with no other', () => {
  const disposed: object[] = []
  const states = viewState<{ id: number }>((state) => disposed.push(state))
  const a: { viewKey?: object } = {},
    b: { viewKey?: object } = {}
  const mine = { id: 1 },
    theirs = { id: 2 }
  states.set(a, mine)
  states.set(b, theirs)
  assert.equal(states.get(a), mine)
  disposeViewStates(a)
  assert.deepEqual(disposed, [mine])
  assert.equal(states.get(a), undefined)
  assert.equal(states.get(b), theirs)
  states.release(b)
  assert.deepEqual(disposed, [mine, theirs])
  disposeViewStates(b)
  assert.equal(disposed.length, 2)
})

test("a published value is the view's own and goes with undefined", () => {
  const published = viewPublished<{ id: number }>()
  const a: { viewKey?: object } = {},
    b: { viewKey?: object } = {}
  const value = { id: 1 }
  published.publish(a, value)
  assert.equal(published.of(a), value)
  assert.equal(published.of(b), undefined)
  published.publish(a, undefined)
  assert.equal(published.of(a), undefined)
})

test("a view's bytes count the states of the stages that hold some, and give no view a key", () => {
  const counted = viewState<{ bytes: number }>(
    () => {},
    (state) => state.bytes,
  )
  // A stage that holds no target counts nothing.
  const uncounted = viewState<{ bytes: number }>(() => {})
  const a: { viewKey?: object } = {},
    b: { viewKey?: object } = {}
  assert.equal(viewStateBytes(a), 0)
  assert.equal(a.viewKey, undefined, 'read without a key made')
  counted.set(a, { bytes: 4096 })
  uncounted.set(a, { bytes: 1 << 20 })
  counted.set(b, { bytes: 64 })
  assert.equal(viewStateBytes(a), 4096)
  assert.equal(viewStateBytes(b), 64)
  counted.release(a)
  assert.equal(viewStateBytes(a), 0, 'released, none held')
  disposeViewStates(b)
})
