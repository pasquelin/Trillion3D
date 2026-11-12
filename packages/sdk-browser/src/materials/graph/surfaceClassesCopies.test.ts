// Whether a class of graph reads what a copy carries is asked by the path tracer at every image of a
// session that draws copies (`classesReadCopies`): the classes are read again only once one of them
// was made, never at an ask that follows none. A file of its own: the classes are the page's, and
// the stand-ins of the other tests carry no uses.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SurfaceProgram } from './surfaceProgram.ts'
import { classesReadCopies, graphClassKey } from './surfaceClasses.ts'

let reads = 0

/** A stand-in for the program of `name`, reading what a copy carries or not, its uses' reads counted. */
const program = (name: string, instance: boolean) =>
  ({
    compiled: {
      key: name,
      get uses() {
        reads++
        return { instance }
      },
    },
  }) as unknown as SurfaceProgram

test('the classes are read for a copy’s reader once one was made, not at every ask', () => {
  assert.equal(classesReadCopies(), false, 'no class')
  graphClassKey(program('reads no copy', false), 1)
  assert.equal(classesReadCopies(), false)
  graphClassKey(program('reads a copy', true), 1)
  reads = 0
  assert.equal(classesReadCopies(), true)
  const once = reads
  for (let k = 0; k < 4; k++) assert.equal(classesReadCopies(), true)
  assert.equal(reads, once, 'asked again: no class read')
})
