// A reader's group whose identity is forgotten — unnamed for two rounds of its turns (`ROUNDS_HELD`)
// — is let go with it (`boundGroups`), where the reader kept it, and what it names, until a new
// identity took its slot.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { boundGroups } from './boundGroups.ts'

const device = {} as GPUDevice,
  pipeline = {} as GPUComputePipeline

test('a group whose identity is forgotten is let go before its slot serves again', async () => {
  let first: WeakRef<object> | undefined
  const read = boundGroups<object, undefined, undefined>(2, (_device, _pipeline, a) => {
    const group = { a }
    first ??= new WeakRef(group)
    return group as unknown as GPUBindGroup
  })
  read(device, pipeline, {}, undefined, undefined) // slot 0, its resource named by nothing else
  const other = {}
  // Slot 1, named round after round: the first identity, unnamed past two rounds, is forgotten.
  for (let at = 0; at < 6; at++) read(device, pipeline, other, undefined, undefined)
  assert.ok(await collectUntil(() => first!.deref() === undefined), 'the forgotten group let go')
})
