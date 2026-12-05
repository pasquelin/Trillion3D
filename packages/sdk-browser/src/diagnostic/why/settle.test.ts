// An image drawn for its slot (`drawnOwed`) is counted once settled (`settleImage`): under the
// verdict it went on with, its term with it, or as not drawn, its term never — even once its row
// is written over in the ring; an image noted while no reader was open is counted by none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { settleImage } from './image.ts'
import { createWhyRecord, WHY_WORD } from './record.ts'
import { openWhy } from './window.ts'
import { rowAt } from '../rowRing.ts'
import { EVERY_IMAGE_TERMS, NOT_DRAWN, VERDICT, VIEW_ROLE } from './names.ts'

/** A record with a reader open, its ring past `filed` rows, and the run that holds it. */
function opened(filed: number) {
  const why = createWhyRecord()
  const reader = openWhy(why)
  why.ring.filed = filed
  return { run: { gate: { why } } as unknown as Parameters<typeof settleImage>[0], reader }
}

/** A term's index: the reason it drew an image by. */
const CLOUDS = EVERY_IMAGE_TERMS.indexOf('clouds')

test('an image shown at its slot counts its verdict and its term, its row written over or not', () => {
  const { run, reader } = opened(1 << 20)
  settleImage(run, { filed: 0, role: VIEW_ROLE.main, because: CLOUDS }, VERDICT.noiseFinal, -1)
  const counts = reader.read()?.counts.main
  assert.deepEqual(counts?.verdicts, { noiseFinal: 1 })
  assert.deepEqual(counts?.terms, { clouds: 1 })
})

test('an image dropped before its slot counts as not drawn, by no term', () => {
  const { run, reader } = opened(1)
  const drawn = { filed: 0, role: VIEW_ROLE.main, because: CLOUDS }
  settleImage(run, drawn, VERDICT.notDrawn, NOT_DRAWN.owedDropped)
  const counts = reader.read()?.counts.main
  assert.deepEqual(counts?.verdicts, { notDrawn: 1 })
  assert.deepEqual(counts?.terms, {})
})

test('an image noted while no reader was open is counted by none', () => {
  const { run, reader } = opened(1)
  settleImage(run, { filed: -1, role: VIEW_ROLE.main, because: CLOUDS }, VERDICT.drawn, -1)
  assert.equal(reader.read()?.counts.main, undefined)
})

// Each reader counts the images its windows hold (#1618): an owed image filed before a reader
// opened is not counted for that one once it settles, and is for a reader open since before it;
// its row is rewritten to its settled verdict whichever readers opened since.
test('an image filed before a reader opened is counted for the readers that held it alone, its row rewritten', () => {
  const why = createWhyRecord()
  const before = openWhy(why)
  why.ring.filed = 5
  const at = rowAt(why.ring, 3)
  why.ring.rows![at + WHY_WORD.verdict] = VERDICT.drawnOwed
  // A reader opened after the image's row, filed at 3, was filed.
  const reader = openWhy(why)
  const run = { gate: { why } } as unknown as Parameters<typeof settleImage>[0]
  settleImage(run, { filed: 3, role: VIEW_ROLE.main, because: CLOUDS }, VERDICT.drawn, -1)
  assert.equal(why.ring.rows![at + WHY_WORD.verdict], VERDICT.drawn, 'its row rewritten')
  assert.equal(reader.read()?.counts.main, undefined, 'nothing gained in its window')
  settleImage(run, { filed: 5, role: VIEW_ROLE.main, because: CLOUDS }, VERDICT.drawn, -1)
  why.ring.filed = 6
  assert.deepEqual(reader.read()?.counts.main?.verdicts, { drawn: 1 }, 'one filed since: counted')
  assert.deepEqual(before.read()?.counts.main?.verdicts, { drawn: 2 }, 'the first: both')
})

// A reader whose window cannot open — its rows not made — is left in no record: it counts nothing.
test('a reader whose window fails to open leaves no reader behind', () => {
  const why = createWhyRecord()
  ;(why.ring as unknown as { make: () => Int32Array }).make = () => {
    throw new Error('no rows')
  }
  assert.throws(() => openWhy(why), /no rows/)
  assert.equal(why.readers.length, 0)
})
