// Values a record names by a key, held weakly (`weakValues.ts`): a value nothing holds is let go and
// its key names nothing after; a key set again, or deleted, never loses the value it names now to
// the collection of the one it named before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from './collect.fixture.ts'
import { weakValues } from './weakValues.ts'

/** Lets the finalizers the last collection queued run. */
const finalized = () => new Promise((resolve) => setTimeout(resolve, 10))

test('a value nothing holds is let go, its key naming none', async () => {
  const values = weakValues<string, object>()
  const made = (() => {
    const value = {}
    values.set('a', value)
    assert.equal(values.get('a'), value, 'named while held')
    return new WeakRef(value)
  })()
  assert.ok(await collectUntil(() => !made.deref(), 20, 5), 'let go')
  assert.equal(values.get('a'), undefined)
})

test('a key set again, or deleted then set, names its new value whatever becomes of the old one', async () => {
  const values = weakValues<string, object>()
  const [kept, again] = [{}, {}]
  const old = (() => {
    const [first, second] = [{}, {}]
    values.set('a', first)
    values.set('a', kept)
    values.set('b', second)
    values.delete('b')
    values.set('b', again)
    return [new WeakRef(first), new WeakRef(second)]
  })()
  assert.ok(await collectUntil(() => old.every((ref) => !ref.deref()), 20, 5), 'the old let go')
  await finalized()
  assert.equal(values.get('a'), kept, 'set again: its new value')
  assert.equal(values.get('b'), again, 'deleted then set: its new value')
})

test('a value two keys name, one of them deleted, takes the other entry with it once collected', async () => {
  const values = weakValues<string, object>()
  const made = (() => {
    const value = {}
    values.set('a', value)
    values.set('b', value)
    values.delete('a')
    return new WeakRef(value)
  })()
  assert.ok(await collectUntil(() => !made.deref(), 20, 5), 'let go')
  await finalized()
  assert.equal(values.delete('b'), false, 'no entry left behind')
})
