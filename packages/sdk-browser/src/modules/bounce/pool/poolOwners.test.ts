// Whom a pool's open series keeps awake (`poolOwners.ts`), with no GPU: every view for what the world changed, a view alone for its own move.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSeriesOwners } from './poolOwners.ts'

const MAIN = {},
  PLACED = {}

/** Owners over statistics of ten probes, their first image drawn by the main view; `read` reads a pass that traced `queued`. */
function owned() {
  const stats = { reads: 0, queued: 0, live: 10 }
  const owners = createSeriesOwners(stats)
  owners.viewDrawn(MAIN, false, true)
  const read = (queued: number) => {
    stats.queued = queued
    stats.reads++
  }
  return { stats, owners, read, waiting: () => [owners.waits(MAIN), owners.waits(PLACED)] }
}

// Mutant: every view waiting (`waits` always true), red: a held view drawn for the move of another.
test('a view that moved waits alone; what the world changed, every view waits for; a closed series forgets both', () => {
  const { owners, waiting } = owned()
  assert.deepEqual(waiting(), [true, false])
  owners.viewDrawn(PLACED, true, true)
  assert.deepEqual(waiting(), [true, true], 'the other moved too')
  owners.viewDrawn(PLACED, false, false)
  assert.deepEqual(waiting(), [false, true], 'closed, then opened by what this image reads')
  owners.worldChanged()
  assert.deepEqual(waiting(), [true, true])
  owners.viewDrawn(MAIN, true, false)
  assert.deepEqual(waiting(), [true, true], 'still open')
})

// Mutants: the world's change never ended under a camera in flight, red: the view beside it is drawn for the whole flight; ended with no view
// moving, or on the passes encoded before it, red: held before its light is made.
test('under a camera in flight, the world’s change ends for the others once every probe was traced twice since', () => {
  const { owners, read, waiting } = owned()
  owners.worldChanged()
  read(20)
  owners.viewDrawn(MAIN, true, true)
  assert.deepEqual(waiting(), [true, true], 'a pass encoded before the change says nothing of it')
  owners.encoded(2)
  read(10)
  owners.viewDrawn(MAIN, true, true)
  assert.deepEqual(waiting(), [true, true], 'traced once')
  read(10)
  owners.viewDrawn(MAIN, true, true)
  assert.deepEqual(waiting(), [true, false], 'traced twice')
  owners.worldChanged()
  owners.encoded(4)
  for (let k = 0; k < 9; k++) {
    read(10)
    owners.viewDrawn(MAIN, true, false)
  }
  assert.deepEqual(waiting(), [true, true], 'no view moves: the series itself closes')
})
