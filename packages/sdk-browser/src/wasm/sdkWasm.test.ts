// The SDK WebAssembly module's loader. `requireSdkWasm` remembers its decision for the whole
// process; each hostile scenario therefore imports a fresh instance of the module (different
// specifier, same file) so it does not inherit the others' cache.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { sha256Hex } from '../geometry/streaming/sha256Hex.ts'
import { ownMemoryPages, PAGE_BYTES } from '../compiler/wasmLimits.ts'

const MODULE = readFileSync(join(import.meta.dirname, 'kernels.wasm'))

type WasmModule = typeof import('./sdkWasm.ts')
let counter = 0
/** A fresh loader instance: its remembered `pending` has not decided anything yet. */
function fresh(): Promise<WasmModule> {
  return import(`./sdkWasm.ts?fresh=${counter++}`) as Promise<WasmModule>
}

test('valid bytes instantiate the module and its kernels', async () => {
  const { requireSdkWasm } = await fresh()
  const wasm = await requireSdkWasm(MODULE)
  assert.equal(typeof wasm.arena_alloc, 'function')
})

test('bytes that are not a valid WebAssembly module are refused by name', async () => {
  const { requireSdkWasm } = await fresh()
  await assert.rejects(requireSdkWasm(new Uint8Array([1, 2, 3, 4])), /SDK_WASM_UNAVAILABLE/)
})

test('a simulated engine without SIMD — instantiation that throws — is refused by name', async () => {
  const { requireSdkWasm } = await fresh()
  const original = WebAssembly.instantiate
  // Simulates an engine that refuses to compile the module (SIMD missing, for example).
  WebAssembly.instantiate = () => {
    throw new WebAssembly.CompileError('simd absent')
  }
  try {
    await assert.rejects(requireSdkWasm(MODULE), /SDK_WASM_UNAVAILABLE/)
  } finally {
    WebAssembly.instantiate = original
  }
})

test('with no WebAssembly at all, the module is refused by name', async () => {
  const { requireSdkWasm } = await fresh()
  const original = globalThis.WebAssembly
  // @ts-expect-error: simulates a platform without WebAssembly.
  delete globalThis.WebAssembly
  try {
    await assert.rejects(requireSdkWasm(MODULE), /SDK_WASM_UNAVAILABLE/)
  } finally {
    globalThis.WebAssembly = original
  }
})

test('a module the server refuses once is asked again, as every engine file is', async (t) => {
  let asked = 0
  t.mock.method(globalThis, 'fetch', async () =>
    ++asked === 1 ? new Response(null, { status: 503 }) : new Response(MODULE),
  )
  const { requireSdkWasm } = await fresh()
  assert.ok(await requireSdkWasm(), 'the second answer instantiates')
  assert.equal(asked, 2)
})

test("the module's digest is taken of its bytes, never by instantiating it", async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(MODULE))
  const instantiate = t.mock.method(WebAssembly, 'instantiate')
  const { requireSdkWasm, sdkWasmIdentity } = await fresh()
  const named = await sdkWasmIdentity()
  assert.equal(named, await sha256Hex(MODULE))
  assert.equal(instantiate.mock.callCount(), 0, 'a worker answering from the cut store holds none')
  await requireSdkWasm()
  assert.equal(instantiate.mock.callCount(), 1)
  assert.equal(await sdkWasmIdentity(), named, 'the bytes it was instantiated from')
})

test('a memory the browser refuses is MEMORY_REFUSED, and the next ask instantiates again', async (t) => {
  const original = WebAssembly.instantiate
  let refusals = 1
  // Refused with words no browser says: the door decides by where it asked, never by words.
  t.mock.method(WebAssembly, 'instantiate', (...args: Parameters<typeof original>) => {
    if (refusals-- > 0) return Promise.reject(new RangeError('any words'))
    return original(...args)
  })
  const { requireSdkWasm } = await fresh()
  const bytes = ownMemoryPages(MODULE) * PAGE_BYTES
  assert.ok(bytes > 0, 'the module defines its memory')
  await assert.rejects(
    requireSdkWasm(MODULE),
    (error: EngineError) =>
      error.code === 'MEMORY_REFUSED' &&
      error.details.bytes === bytes &&
      error.message.startsWith(
        `The memory of the SDK module (kernels.wasm): the browser refused its ${bytes} bytes;`,
      ),
  )
  assert.equal(typeof (await requireSdkWasm(MODULE)).arena_alloc, 'function')
})

test('a module that cannot run here is no refusal of memory', async (t) => {
  t.mock.method(WebAssembly, 'instantiate', () =>
    Promise.reject(new WebAssembly.CompileError('not a module')),
  )
  const { requireSdkWasm } = await fresh()
  await assert.rejects(requireSdkWasm(MODULE), /SDK_WASM_UNAVAILABLE/)
})
