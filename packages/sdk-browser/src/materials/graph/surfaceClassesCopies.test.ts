// Whether the classes a session wears read what a copy carries is asked by the path tracer at every
// image of a session that draws copies (`classesReadCopies`): by the classes of that session's last
// census alone — another session's reader, or a class it let go, counts for nothing —, read again
// only once a census was taken or a class made, never at an ask that follows neither. A file of its
// own: the classes are the page's, and the stand-ins of the other tests carry no uses.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SurfaceProgram } from './surfaceProgram.ts'
import { classesReadCopies, graphClassKey, releaseGraphClasses } from './surfaceClasses.ts'

let reads = 0

/** A stand-in for the program of `name`, reading what a copy carries or not, its uses' reads
 *  counted. */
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

test('a session’s classes are read for a copy’s reader once a census was taken, not at every ask', () => {
  const session = {}
  const plain = graphClassKey(program('reads no copy', false), 1)!
  const reader = graphClassKey(program('reads a copy', true), 1)!
  assert.equal(classesReadCopies(session), false, 'no census yet')
  releaseGraphClasses([plain, reader], session)
  reads = 0
  assert.equal(classesReadCopies(session), true)
  const once = reads
  for (let k = 0; k < 4; k++) assert.equal(classesReadCopies(session), true)
  assert.equal(reads, once, 'asked again: no class read')
})

test('a session reads copies by the classes it wears alone, and a reader it lets go narrows it again', () => {
  const plainSession = {},
    copySession = {}
  const plain = graphClassKey(program('two sessions: plain', false), 2)!
  const reader = graphClassKey(program('two sessions: reader', true), 2)!
  releaseGraphClasses([plain], plainSession)
  releaseGraphClasses([plain, reader], copySession)
  assert.equal(classesReadCopies(plainSession), false, 'another session’s reader')
  assert.equal(classesReadCopies(copySession), true)
  releaseGraphClasses([plain], copySession)
  assert.equal(classesReadCopies(copySession), false, 'its reader let go')
})
