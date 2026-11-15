// A list of values held weakly (`weakList.ts`): a walk meets the living alone, and what a value
// collected leaves is let go as values are added, never piling up between two walks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { createWeakList } from './weakList.ts'

test('a collected value’s reference goes as others are added, before any walk', async () => {
  const list = createWeakList<object>()
  // The first value and its reference, neither held past this line but through `seen`.
  const seen = (() => {
    const value = {}
    return { value: new WeakRef(value), ref: new WeakRef(list.add(value)) }
  })()
  assert.ok(await collectUntil(() => seen.value.deref() === undefined), 'the value collected')
  const living = [{}, {}]
  for (const value of living) list.add(value)
  assert.ok(await collectUntil(() => seen.ref.deref() === undefined), 'its reference let go')
  const met: object[] = []
  list.each((value) => void met.push(value))
  assert.deepEqual(met.length, 2, 'the walk meets the living alone')
})
