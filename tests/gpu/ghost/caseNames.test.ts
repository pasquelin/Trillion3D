import test from 'node:test'
import assert from 'node:assert/strict'
import { askedCases, caseNames } from './caseNames.ts'

const CASES = [
  { name: 'both', speed: 'normal', cadence: 12 },
  { name: 'both', speed: 'normal', cadence: 120 },
  { name: 'camera', speed: 'slow', cadence: 12 },
]
const asked = (word: string | undefined) =>
  askedCases(CASES, caseNames(word), 'page').map((each) => CASES.indexOf(each))

// Mutants, each red: a name matched by its letters, `12` asking `120`; a name of no case let pass.
test('a run plays the cases it names, whole or by their first words, each where it names none', () => {
  assert.deepEqual(asked(undefined), [0, 1, 2])
  assert.deepEqual(asked(' , '), [0, 1, 2])
  assert.deepEqual(asked('both-normal-12'), [0])
  assert.deepEqual(asked('camera, both-normal'), [0, 1, 2])
  assert.throws(
    () => asked('both,camera-fast'),
    /TRILLION3D_GHOST_CASES=camera-fast names no case of the regime page, which plays both-normal-12/,
  )
})
