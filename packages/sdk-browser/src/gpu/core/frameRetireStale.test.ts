import assert from 'node:assert/strict'
import test from 'node:test'
import {
  commitSubmitted,
  destroyRetired,
  dropSubmitted,
  isSettledEncoder,
  staleOpenEncoder,
} from './frameRetire.ts'
import { opened } from './frameRetire.fixture.ts'

test('an encoder left open across many submits is reported stale once, never destroyed; a settled one is not', () => {
  const device = {} as GPUDevice
  const leaked = opened(device)
  assert.equal(staleOpenEncoder(device), false)
  for (let submit = 0; submit < 241; submit++) {
    const sent = opened(device)
    commitSubmitted(sent)
    destroyRetired(device, sent)
  }
  assert.equal(staleOpenEncoder(device), true)
  assert.equal(staleOpenEncoder(device), false)
  assert.equal(isSettledEncoder(leaked), false)
  dropSubmitted(leaked)
  assert.equal(staleOpenEncoder(device), false)
})

test('every encoder left open past the threshold is reported, the oldest first, each once', () => {
  const device = {} as GPUDevice
  const first = opened(device)
  const second = opened(device)
  for (let submit = 0; submit < 241; submit++) {
    const sent = opened(device)
    commitSubmitted(sent)
    destroyRetired(device, sent)
  }
  assert.equal(staleOpenEncoder(device), true)
  assert.equal(staleOpenEncoder(device), true)
  assert.equal(staleOpenEncoder(device), false)
  dropSubmitted(first)
  dropSubmitted(second)
})

test('the encoder just submitted is never reported stale, though no resource waits on the retire list', () => {
  const device = {} as GPUDevice
  const sent = opened(device)
  for (let submit = 0; submit < 241; submit++) {
    const other = opened(device)
    destroyRetired(device, other)
  }
  // Nothing was retired: the early return of the walk must still have taken the encoder out of the open set.
  destroyRetired(device, sent)
  assert.equal(staleOpenEncoder(device), false)
})
