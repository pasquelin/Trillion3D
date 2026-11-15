// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { askedKey, ensureSet, heldAnswer, heldFor, type HeldSet } from './heldTextures.ts'
import type { ResourceAllocator } from './resourceAllocator.ts'

// A set of resources asked at every image and found held — by its key, or as fitting what is asked — is answered by the
// record held for it, its key compared part by part in place, nothing made: where each call compared the key through a
// closure, answered a new record, and made the context of the closures that make the set, which read the call's arguments.
// So is an ask written in place into the key its kind asks and compared with the held set's (`askedKey`, `heldFor`).

installGpuGlobals()

const device = {
  createBuffer: (descriptor: GPUBufferDescriptor) => ({ ...descriptor, destroy() {} }),
} as unknown as GPUDevice

const allocate = (allocator: ResourceAllocator) => ({
  words: allocator.buffer('words', 64, 'storage'),
})
type Words = ReturnType<typeof allocate> & HeldSet

/** The set's ask, and one for another key that the held set fits all the same. */
const ask = { key: [64, 'grey'], what: 'the words', label: 'Trillion3D test words' }
const fitting = {
  ...ask,
  key: [32, 'grey'],
  fits: (held: Words) => (held.key[0] as number) >= 32 && held.key[1] === 'grey',
}

test('a set found held, by its key or as fitting what is asked, is answered allocating nothing', () => {
  const made = ensureSet(undefined, device, ask, allocate).resources
  assert.ok(made, 'the set is made')
  const answer = ensureSet(made, device, ask, allocate)
  assert.equal(answer.resources, made, 'the held set')
  assert.equal(ensureSet(made, device, fitting, allocate), answer, 'fitting, the same answer')
  let other = 0
  const byKey = grown(() => {
    if (ensureSet(made, device, ask, allocate) !== answer) other++
  }, [ensureSet])
  const byFit = grown(() => {
    if (ensureSet(made, device, fitting, allocate) !== answer) other++
  }, [ensureSet])
  assert.equal(other, 0, 'the same answer at every call')
  assert.ok(byKey < SAMPLES, `${byKey} bytes over ${SAMPLES} calls, found by its key`)
  assert.ok(byFit < SAMPLES, `${byFit} bytes over ${SAMPLES} calls, found fitting`)
})

test('an ask written in place into its kind’s key and compared with the held set’s allocates nothing', () => {
  const made = ensureSet(undefined, device, ask, allocate).resources!
  const asked = askedKey(2)
  let other = 0
  const bytes = grown(() => {
    asked[0] = 64
    asked[1] = 'grey'
    if (!heldFor(made, asked) || heldAnswer(made).resources !== made) other++
  }, [heldFor, heldAnswer])
  assert.equal(other, 0, 'held at every ask')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} asks`)
})
