// A failed page task is raised where it was asked as the failure contract says
// (`PageTaskFailed.refusal`, `workCode.ts`): a named refusal by its code — a cut the browser refuses
// the SDK module's memory for is `MEMORY_REFUSED` —, never its bare words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { cutPagesOffThread } from './workCode.ts'
import { packDrawn } from '../runtime/runtimePack.ts'

const MODULE = readFileSync(join(import.meta.dirname, '../../wasm/kernels.wasm'))

test('a cut refused by name is raised by that name on the thread that asked', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(MODULE))
  t.mock.method(WebAssembly, 'instantiate', () => {
    throw new RangeError(
      'WebAssembly.instantiate(): Out of memory: Cannot allocate Wasm memory for new instance',
    )
  })
  const drawn = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    uvs: null,
    colors: null,
    indices: new Uint32Array([0, 1, 2]),
  }
  await assert.rejects(
    cutPagesOffThread('cut', packDrawn(drawn, false, false)),
    (error: EngineError) => error.code === 'MEMORY_REFUSED' && /reload/.test(error.message),
  )
})
