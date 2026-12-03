// A holder hears the writes of the one record it hears, as they are made: a write of any other
// record tells it nothing, and once it stops hearing nothing of the record is kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWriteJournals } from './writeJournals.ts'
import { collectUntil } from './collect.fixture.ts'

test('a hearer is told the writes of its record alone, until it stops', () => {
  const journals = createWriteJournals<object>()
  const heard: string[] = []
  const [one, other] = [{}, {}]
  const stop = journals.hear(one, () => heard.push('one'))
  journals.written(other)
  assert.deepEqual(heard, [], 'another record’s write tells it nothing')
  journals.written(one)
  journals.written(one)
  assert.deepEqual(heard, ['one', 'one'])
  const journal = journals.open()
  stop()
  journals.written(one)
  assert.deepEqual(heard, ['one', 'one'], 'stopped: told no more')
  assert.ok(journal.has(one), 'the journals still hold the write')
})

test('two hearers of one record are each told; one stopping leaves the other', () => {
  const journals = createWriteJournals<object>()
  const record = {}
  let first = 0,
    second = 0
  const stopFirst = journals.hear(record, () => first++)
  journals.hear(record, () => second++)
  journals.written(record)
  stopFirst()
  journals.written(record)
  assert.deepEqual([first, second], [1, 2])
})

test('a journal whose holder went unclosed is let go, the others filled on; a closed one is not', async () => {
  const journals = createWriteJournals<object>()
  const kept = journals.open(),
    closed = journals.open()
  let dropped: WeakRef<Set<object>> | undefined
  ;(() => {
    const journal = journals.open()
    dropped = new WeakRef(journal)
    journals.written({})
  })()
  journals.close(closed)
  assert.ok(await collectUntil(() => dropped!.deref() === undefined), 'its journal collected')
  const record = {}
  journals.written(record)
  assert.ok(kept.has(record), 'an open journal filled on')
  assert.ok(!closed.has(record), 'a closed one told nothing since its close')
})
