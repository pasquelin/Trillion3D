// The inputs a session's images hand the sampled lighting are its own, a record a layer
// (`sampledInputsOf`): each layer's contract key is its own object, written again at its own asks,
// so a layer's passes and what they keep of its key never read another layer's or session's.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { sampledInputsOf } from './frame.ts'

// Fails where one key of the module serves every session and both layers: the front layer's ask
// rewrites the key the surfaces' inputs still name.
test('each layer of each session writes its own key', () => {
  const one = sampledInputsOf({} as WebgpuPagesRuntime),
    other = sampledInputsOf({} as WebgpuPagesRuntime)
  const keys = [one.surface.key, one.front.key, other.surface.key, other.front.key]
  assert.ok(keys.every(Boolean), 'each made with its record')
  assert.equal(new Set(keys).size, keys.length, 'none shared')
})
