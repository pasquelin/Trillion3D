// The pre-exposure's change between two images (`exposureChange`): the one factor every history kept under the image before's
// pre-exposure is brought to this image's by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { exposureChange } from './pre.ts'

test('a history written under the image before’s pre-exposure is brought to this one’s by their ratio, nothing where either is none', () => {
  assert.equal(exposureChange(2, 1), 2, 'twice as bright: the history doubles')
  assert.equal(exposureChange(1e-4, 1e-3), 1e-4 / 1e-3, 'ten times darker: a tenth')
  assert.equal(exposureChange(0.25, 0.25), 1, 'the same exposure: the history as it is')
  assert.equal(exposureChange(1, 0), 1, 'no image before: nothing to bring')
  assert.equal(exposureChange(0, 1), 1, 'no pre-exposure now: nothing to bring')
})
