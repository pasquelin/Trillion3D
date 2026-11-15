// A module whose compute contract is not the loader's is refused by name, wherever its kernels run:
// one of contract 1 — the module before the retained ranks' kernel (#1580) — runs no batch and
// marks no retained rank. A memory the browser refused the module is asked again at the next ask,
// whoever asks. Its own process: the module is instantiated once a process.
import test from 'node:test'
import assert from 'node:assert/strict'
import { requireSdkWasm } from '../../wasm/sdkWasm.ts'
import { WASM_ARENA_CONTRACT } from '../../wasm/wasmArena.ts'
import { CUT_VERSION } from '../../wasm/cutAbi.ts'
import { createHostRankDelta } from '../streaming/hostRanks.ts'
import { mathBatchModule } from './batchState.ts'

/** The bytes of a module that answers `contract` to `math_contract` and holds a page encoder, as
 *  the loader asks: two functions, written out in WebAssembly's binary format. */
function moduleOfContract(contract: number) {
  const name = (text: string) => [text.length, ...new TextEncoder().encode(text)]
  const section = (id: number, bytes: number[]) => [id, bytes.length, ...bytes]
  const I32 = 0x7f,
    FUNCTION = 0x60,
    CONST = 0x41,
    END = 0x0b
  return new Uint8Array([
    ...[0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00],
    // Two types: () -> i32 and (i32, i32) -> i32.
    ...section(1, [2, FUNCTION, 0, 1, I32, FUNCTION, 2, I32, I32, 1, I32]),
    ...section(3, [2, 0, 1]),
    ...section(7, [2, ...name('math_contract'), 0, 0, ...name('encode_page'), 0, 1]),
    // `contract`, and 0: one byte each while under 64.
    ...section(10, [2, 4, 0, CONST, contract, END, 4, 0, CONST, 0, END]),
  ])
}

// Run first: it instantiates the module of contract 1 the next test reads, from the page's file.
test('a memory refused once is asked again: the second call instantiates the module', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(moduleOfContract(1)))
  const original = WebAssembly.instantiate
  let refusals = 1
  const instantiate = t.mock.method(
    WebAssembly,
    'instantiate',
    (...args: Parameters<typeof original>) =>
      refusals-- > 0 ? Promise.reject(new RangeError('any words')) : original(...args),
  )
  await assert.rejects(mathBatchModule(), { code: 'MEMORY_REFUSED' })
  await assert.rejects(mathBatchModule(), /SDK_WASM_CONTRACT: computation contract 1/)
  assert.equal(instantiate.mock.callCount(), 2, 'instantiated, its contract read')
})

test('a module of contract 1 is refused by name: no batch, no retained rank', async () => {
  assert.equal(WASM_ARENA_CONTRACT, 2)
  await requireSdkWasm(moduleOfContract(1))
  await assert.rejects(
    mathBatchModule(),
    /SDK_WASM_CONTRACT: computation contract 1; this loader expects 2/,
  )
  assert.throws(() => createHostRankDelta(1, ['a'], [{ requestIndex: 0 }]), /SDK_WASM_CONTRACT/)
  // A module that says no run-time cut layout — one built before its answer said one — is refused
  // in the same words, each layout it misses named: never a cut misread mesh by mesh.
  const layouts = [`cut answer version 0; this loader expects ${CUT_VERSION}`, 'request words 0']
  await Promise.all(layouts.map((named) => assert.rejects(mathBatchModule(), new RegExp(named))))
})
