import test from 'node:test'
import assert from 'node:assert/strict'
import { families } from '../host/families.ts'
import { loadEngineCode } from './factory.ts'
// The engine's code is the SDK module beside the renderer: Node is handed the module's bytes.
import '../../wasm/sdkWasm.fixture.ts'

test('the session loads the renderer family the engine draws with', async () => {
  assert.equal(families.webgpu.arrived, false)
  await loadEngineCode(undefined)
  assert.equal(families.webgpu.arrived, true)
})
