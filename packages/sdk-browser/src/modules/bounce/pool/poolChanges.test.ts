// What a pool's next pass is told (`poolChanges.ts`), with no GPU: a restart, a full update, inputs that moved, taken by the pass that
// encodes them and asked again where its image is dropped — the pass never ran —, never once it is submitted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPoolChanges } from './poolChanges.ts'

// Mutant: `dropped` doing nothing, red: a restart an image dropped is never told.
test('what a dropped image took is asked again; a submitted one keeps it', () => {
  const changes = createPoolChanges()
  assert.deepEqual(
    { ...changes.take() },
    { restart: false, discard: true, inputs: false },
    'the first pass: a full update',
  )
  changes.submitted()
  changes.asked.restart = changes.asked.inputs = true
  assert.deepEqual({ ...changes.take() }, { restart: true, discard: false, inputs: true })
  assert.deepEqual({ ...changes.asked }, { restart: false, discard: false, inputs: false }, 'taken')
  changes.dropped()
  assert.deepEqual(
    { ...changes.asked },
    { restart: true, discard: false, inputs: true },
    'dropped: asked again',
  )
  changes.take()
  changes.submitted()
  changes.dropped()
  assert.deepEqual(
    { ...changes.asked },
    { restart: false, discard: false, inputs: false },
    'submitted: kept',
  )
})
