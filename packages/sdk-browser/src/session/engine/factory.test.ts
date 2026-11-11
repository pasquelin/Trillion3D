import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../host/families.ts'
import { loadEngine } from './factory.ts'
// The renderer arrives once the SDK module has (`../host/families.ts`): Node is handed its bytes.
import '../../wasm/sdkWasm.fixture.ts'

test('the session loads the renderer family the engine draws with', async () => {
  assert.equal(families.webgpu.arrived, false)
  await loadEngine()
  assert.equal(families.webgpu.arrived, true)
})
