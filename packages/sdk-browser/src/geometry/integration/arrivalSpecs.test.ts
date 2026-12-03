// A request's specs are built once and read again (`createArrivalSpecs`) until the requests'
// lists are made again (`revision`): the page ranks a compaction renumbered, each is built anew.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createArrivalSpecs } from './arrivalSpecs.ts'

test("a request's specs are built again once the lists are made again", () => {
  const recs = [{ streamOffset: 0, triangles: 2 }]
  let rank = 9,
    revision = 0
  const specsOf = createArrivalSpecs(
    new Map([['b', recs]]),
    () => rank,
    () => revision,
  )
  const first = specsOf('b')!
  assert.deepEqual([...first], [0, 2, 9])
  rank = 4
  assert.equal(specsOf('b'), first, 'read again while the lists stand')
  revision++
  assert.deepEqual([...specsOf('b')!], [0, 2, 4], 'built anew at the ranks renumbered')
})
