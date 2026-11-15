// A set's key is written once, in place, into the key its kind asks (`askedKey`): compared with the held set's part by part
// (`heldFor`) and copied as the key of a set made for it (`keyCopy`) — so an ask written again never moves the key of the set
// made before it. Red where the making kept the asked key itself: the next ask would rewrite the held set's key and find it
// held whatever it asks.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { askedKey, ensureSet, heldFor, keyCopy } from './heldTextures.ts'
import type { ResourceAllocator } from './resourceAllocator.ts'

installGpuGlobals()

const device = {
  createBuffer: (descriptor: GPUBufferDescriptor) => ({ ...descriptor, destroy() {} }),
} as unknown as GPUDevice

const allocate = (allocator: ResourceAllocator) => ({
  words: allocator.buffer('words', 64, 'storage'),
})

/** A set of words made for the key `asked`, as a making copies it. */
const madeFor = (asked: readonly unknown[]) =>
  ensureSet(
    undefined,
    device,
    { key: keyCopy(asked), what: 'the words', label: 'Trillion3D test words' },
    allocate,
  ).resources!

test('a set made for an asked key keeps a copy of it, compared part by part with the next asks', () => {
  const asked = askedKey(2)
  asked[0] = 64
  asked[1] = 'grey'
  const made = madeFor(asked)
  assert.notEqual(made.key, asked, 'a copy')
  assert.deepEqual(made.key, [64, 'grey'])
  assert.equal(heldFor(made, asked), true, 'the same parts: held')
  asked[0] = 128
  assert.deepEqual(made.key, [64, 'grey'], 'the next ask leaves the held key')
  assert.equal(heldFor(made, asked), false, 'a part moved: not held')
  asked[0] = 64
  asked[1] = 'word'
  assert.equal(heldFor(made, asked), false)
  assert.equal(heldFor(undefined, asked), false, 'no set held')
})
