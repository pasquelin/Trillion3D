// The live entries of a bind group, read each frame by the group's identity (`entriesIdentity`),
// keep V8's fast properties and read their owners at each read: classes, their getters on their
// prototypes, where an object literal holding a getter was a dictionary.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bufferEntry, liveBuffer, liveResources, resourceEntry } from './liveEntries.ts'
import { entriesIdentity } from './entriesIdentity.ts'
import { dictionaries } from '../../../../../tests/kit/assert/fastProperties.ts'

test('a live buffer, entry and resources keep fast properties, each made twice', () => {
  for (let made = 0; made < 2; made++) {
    const owner = { buffer: {} as GPUBuffer, view: {} as GPUTextureView }
    const resources = liveResources<{ buffer: GPUBuffer; view: GPUTextureView }>({
      buffer: () => owner.buffer,
      view: () => owner.view,
    })
    assert.deepEqual(
      dictionaries({
        binding: liveBuffer(() => owner.buffer),
        entry: resourceEntry(0, () => owner.view),
        buffered: bufferEntry(1, () => owner.buffer),
        resources,
      }),
      [],
      `made ${made}`,
    )
  }
})

test('each live read follows its owner, a buffer binding still read as one', () => {
  const owner = { buffer: { id: 1 } as unknown as GPUBuffer, offset: 0, view: { id: 2 } as never }
  const entries = [
    bufferEntry(
      0,
      () => owner.buffer,
      () => owner.offset,
      () => 64,
    ),
    resourceEntry(1, () => owner.view),
  ]
  const resources = liveResources<{ view: GPUTextureView }>({ view: () => owner.view })
  const read = () => {
    const out: unknown[] = []
    entriesIdentity(entries, out)
    return out
  }
  assert.deepEqual(read(), [0, owner.buffer, 0, 64, 1, owner.view])
  owner.buffer = { id: 3 } as unknown as GPUBuffer
  owner.offset = 256
  owner.view = { id: 4 } as never
  assert.deepEqual(read(), [0, owner.buffer, 256, 64, 1, owner.view])
  assert.equal(resources.view, owner.view)
  assert.ok('buffer' in entries[0].resource, 'a binding answers `in` as a dictionary does')
})
