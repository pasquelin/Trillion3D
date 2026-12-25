// What a pool's next pass is told (`poolChanges.ts`), with no GPU: a restart, a full update, inputs that moved, taken by the pass that
// encodes them and asked again where its image is dropped — the pass never ran —, never once it is submitted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPoolChanges } from './poolChanges.ts'

type Changes = ReturnType<typeof createPoolChanges>
const still = { moved: false, turned: false }
const nothing = {
  restart: false,
  discard: false,
  budgeted: false,
  forced: false,
  inputs: false,
  settling: false,
}

/** What a pass took. */
const taken = (change: ReturnType<Changes['take']>) => {
  const { restart, discard, budgeted, forced, inputs, settling, moved, turned } = change
  return { restart, discard, budgeted, forced, inputs, settling, moved, turned }
}

// Mutants, each red: `settled` asking nothing again — a restart an image dropped is never told —; the view left as drawn by it.
test('what a dropped image took is asked again of whom it came from; a submitted one keeps it', () => {
  const changes = createPoolChanges()
  const view = { ...still, last: 0 }
  const first = changes.flight()
  const full = { ...nothing, ...still, discard: true }
  assert.deepEqual(taken(changes.take(view)), full, 'the first pass: a full update')
  first.submitted()
  first.settled()
  assert.deepEqual({ ...changes.asked }, nothing, 'submitted: kept')
  changes.asked.restart = view.turned = true
  view.last = 1
  const second = changes.flight()
  const told = { ...nothing, ...still, restart: true, turned: true }
  assert.deepEqual(taken(changes.take(view)), told)
  assert.deepEqual([{ ...changes.asked }, view], [nothing, { ...still, last: 1 }], 'taken')
  second.settled()
  assert.deepEqual({ ...changes.asked }, { ...nothing, restart: true }, 'dropped: asked again')
  assert.deepEqual(view, { moved: false, turned: true, last: 0 }, 'and of the view, not drawn')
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
  assert.deepEqual(taken(changes.take()), { ...nothing, ...still })
  second.submitted()
  second.settled()
  first.settled()
  assert.deepEqual(
    { ...changes.asked },
    { ...nothing, inputs: true },
    'the first, dropped, asks again',
  )
})
