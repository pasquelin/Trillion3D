// What a pool's next pass is told (`poolChanges.ts`), with no GPU: a restart, a full update, inputs that moved, taken by the pass that
// encodes them and asked again where its image is dropped — the pass never ran —, never once it is submitted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPoolChanges } from './poolChanges.ts'

const nothing = { restart: false, discard: false, inputs: false, turned: false }

// Mutant: `settled` asking nothing again, red: a restart an image dropped is never told.
test('what a dropped image took is asked again; a submitted one keeps it', () => {
  const changes = createPoolChanges()
  const first = changes.flight()
  assert.deepEqual(
    { ...changes.take() },
    { ...nothing, discard: true },
    'the first pass: a full update',
  )
  first.submitted()
  first.settled()
  assert.deepEqual({ ...changes.asked }, nothing, 'submitted: kept')
  changes.asked.restart = changes.asked.turned = true
  const second = changes.flight()
  assert.deepEqual({ ...changes.take() }, { ...nothing, restart: true, turned: true })
  assert.deepEqual({ ...changes.asked }, nothing, 'taken')
  second.settled()
  assert.deepEqual(
    { ...changes.asked },
    { ...nothing, restart: true, turned: true },
    'dropped: asked again',
  )
})

// Mutant: one record for every encoder, red: the second pass writes over what the first took, and its drop asks nothing again.
test('two images encoded before the first settles: each keeps what it took', () => {
  const changes = createPoolChanges()
  changes.flight().settled()
  changes.asked.discard = false
  changes.asked.inputs = true
  const first = changes.flight()
  changes.take()
  const second = changes.flight()
  assert.deepEqual({ ...changes.take() }, nothing)
  second.submitted()
  second.settled()
  first.settled()
  assert.deepEqual(
    { ...changes.asked },
    { ...nothing, inputs: true },
    'the first, dropped, asks again',
  )
})
