// The math batches' module keeps no failure of its own (`mathBatchModule`): a memory the browser
// refused the module is asked again at the next ask, whoever asks. Its own process, apart from
// `batchState.test.ts`: the module is instantiated once a process, and a fresh import of this
// module would still share the one loader below it (`requireSdkWasm`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { mathBatchModule } from './batchState.ts'

const MODULE = readFileSync(join(import.meta.dirname, '../../wasm/kernels.wasm'))

test('a memory refused once is asked again: the second call instantiates the module', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(MODULE))
  const original = WebAssembly.instantiate
  let refusals = 1
  const instantiate = t.mock.method(
    WebAssembly,
    'instantiate',
    (...args: Parameters<typeof original>) =>
      refusals-- > 0 ? Promise.reject(new RangeError('any words')) : original(...args),
  )
  await assert.rejects(mathBatchModule(), { code: 'MEMORY_REFUSED' })
  const wasm = await mathBatchModule()
  assert.equal(typeof wasm.math_contract, 'function', 'the second call instantiates it')
  assert.equal(instantiate.mock.callCount(), 2)
})
