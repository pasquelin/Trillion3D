// The SDK WebAssembly module's loader. `requireSdkWasm` remembers its decision for the whole
// process; each hostile scenario therefore imports a fresh instance of the module (different
// specifier, same file) so it does not inherit the others' cache.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { sha256Hex } from '../geometry/streaming/sha256Hex.ts'
import { QUICK_TRIES } from '../geometry/cluster/readBackoff.ts'
import { shippedBytes } from '../geometry/cluster/shippedBytes.ts'
import { platform, violation, isProbe } from '../geometry/cluster/checked.fixture.ts'
import { forgetPolicy } from '../geometry/cluster/policyRefusals.ts'
import { ownMemoryPages, PAGE_BYTES } from './wasmMemory.ts'

/** A request the network fails. */
const network = () => {
  throw new TypeError('network down')
}
const MODULE = readFileSync(join(import.meta.dirname, 'kernels.wasm'))

// Each test's page has heard no refusal of its policy: none leaks from the one before.
beforeEach(forgetPolicy)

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

test('bytes handed as a view into a larger buffer are read where they lie', async () => {
  const { requireSdkWasm } = await fresh()
  const padded = new Uint8Array(MODULE.length + 8)
  padded.set(MODULE, 8)
  assert.equal(typeof (await requireSdkWasm(padded.subarray(8))).arena_alloc, 'function')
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

test('a module whose file the server failed is read again at the next call', async (t) => {
  let asked = 0
  t.mock.method(Math, 'random', () => 0) // no wait between the quick tries
  t.mock.method(globalThis, 'fetch', async () =>
    ++asked <= QUICK_TRIES ? new Response(null, { status: 503 }) : new Response(MODULE),
  )
  const { requireSdkWasm } = await fresh()
  await assert.rejects(
    requireSdkWasm(),
    (error: EngineError) => error.code === 'RESOURCE_HTTP_ERROR' && error.details.status === 503,
  )
  assert.ok(await requireSdkWasm(), 'the next call reads it again, and instantiates')
  assert.equal(asked, QUICK_TRIES + 1)
})

test('a read the network fails waits for it, no failure kept: the digest and the cut read its bytes once it is back', async (t) => {
  let reads = 0,
    down = true
  t.mock.method(Math, 'random', () => 0) // the connectivity gate's shortest waits
  t.mock.method(globalThis, 'fetch', async (_: string, init: RequestInit = {}) => {
    // Its gate's first probe finds the network down; it is back for the next.
    if (isProbe(init)) return down ? ((down = false), network()) : new Response(null)
    reads++
    return down ? network() : new Response(MODULE)
  })
  const { requireSdkWasm, sdkWasmIdentity } = await fresh()
  // Beside a page's module, over http: a file address no network serves is refused at once.
  const module = requireSdkWasm(() => shippedBytes('http://cdn/kernels.wasm'))
  assert.equal(
    await sdkWasmIdentity(),
    await sha256Hex(MODULE),
    'the digest, once the link is back',
  )
  assert.ok(await module, "the cut's module, of those bytes")
  assert.equal(reads, QUICK_TRIES + 1, 'its tries, then its bytes once its gate opened: read once')
})

test('a body cut on its way before any byte every time is a read that failed, read again at the next call: no module that cannot run here', async (t) => {
  let reads = 0
  const cut = () =>
    new ReadableStream({ start: (body) => body.error(new TypeError('cut on its way')) })
  t.mock.method(Math, 'random', () => 0)
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(++reads <= QUICK_TRIES ? cut() : MODULE),
  )
  const { requireSdkWasm } = await fresh()
  await assert.rejects(requireSdkWasm(), /cut on its way/)
  assert.ok(await requireSdkWasm(), 'the next call reads it again, and instantiates')
})

test('a file the server refuses (a 4xx) stays refused: another request would meet it again', async (t) => {
  let asked = 0
  t.mock.method(globalThis, 'fetch', async () => (asked++, new Response(null, { status: 404 })))
  const { requireSdkWasm, sdkWasmIdentity } = await fresh()
  for (const ask of [requireSdkWasm, requireSdkWasm, sdkWasmIdentity])
    await assert.rejects(ask(), (error: EngineError) => error.details.status === 404)
  assert.equal(asked, 1, 'asked once')
})

test('a file whose address is cut off stays refused: another request would meet it again', async (t) => {
  let asked = 0
  t.mock.method(globalThis, 'fetch', async () => (asked++, network()))
  const { requireSdkWasm, sdkWasmIdentity } = await fresh()
  // An address no network serves: refused at once, by name.
  const source = () => shippedBytes('chrome-extension://kit/kernels.wasm')
  const asks = [() => requireSdkWasm(source), () => requireSdkWasm(source), sdkWasmIdentity]
  for (const ask of asks)
    await assert.rejects(ask(), (error: EngineError) => error.details.cutOff === true)
  assert.equal(asked, 1, 'asked once')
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

test('a compile the browser refuses memory is MEMORY_REFUSED, and the next ask compiles again', async (t) => {
  const original = WebAssembly.compile
  let refusals = 1
  t.mock.method(WebAssembly, 'compile', (...args: Parameters<typeof original>) => {
    if (refusals-- > 0) return Promise.reject(new RangeError('any words'))
    return original(...args)
  })
  const { requireSdkWasm } = await fresh()
  await assert.rejects(
    requireSdkWasm(MODULE),
    (error: EngineError) =>
      error.code === 'MEMORY_REFUSED' &&
      error.details.bytes === MODULE.byteLength &&
      error.message.startsWith(
        'The compile of the SDK module (kernels.wasm): the browser refused its',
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

test('a compile the page policy refuses is refused by that name, its violation heard after the throw', async (t) => {
  const { fire } = platform(t)
  const { requireSdkWasm } = await fresh()
  // The browser throws first, then fires the violation in a task of its own.
  t.mock.method(WebAssembly, 'instantiate', () => {
    setTimeout(() => fire(violation('wasm-eval', 'enforce', 'script-src')), 0)
    throw new WebAssembly.CompileError(
      'WebAssembly.instantiate(): Wasm code generation disallowed by embedder',
    )
  })
  const refused = (error: EngineError) =>
    error.code === 'RESOURCE_BLOCKED_BY_POLICY' &&
    error.details.directive === 'script-src' &&
    /add 'wasm-unsafe-eval' to script-src/.test(error.message)
  await assert.rejects(requireSdkWasm(MODULE), refused)
  // Kept: it would fail again in this page, said at every ask without compiling again.
  const asked = (WebAssembly.instantiate as unknown as { mock: { callCount(): number } }).mock
  await assert.rejects(requireSdkWasm(MODULE), refused)
  assert.equal(asked.callCount(), 1)
})

test('a compile refused in words that name the policy, no violation heard, is refused by that name too', async (t) => {
  const { requireSdkWasm } = await fresh()
  t.mock.method(WebAssembly, 'instantiate', () => {
    throw new WebAssembly.CompileError(
      "WebAssembly.instantiate(): Refused to compile or instantiate WebAssembly module because 'unsafe-eval' is not an allowed source of script in the following Content Security Policy directive: \"default-src 'self' https://unpkg.com\"",
    )
  })
  // The words name the directive the policy wrote: the advice is to add the source there.
  await assert.rejects(requireSdkWasm(MODULE), (error: EngineError) => {
    assert.equal(error.code, 'RESOURCE_BLOCKED_BY_POLICY')
    assert.deepEqual([error.details.blocked, error.details.directive], ['wasm-eval', 'default-src'])
    assert.match(error.message, /add 'wasm-unsafe-eval' to default-src/)
    return true
  })
})

test('an eval of the page’s own the policy refused says nothing of a later compile’s failure', async (t) => {
  const { fire } = platform(t)
  const { requireSdkWasm } = await fresh()
  fire(violation('eval', 'enforce', 'script-src')) // the page's own script, before any compile
  t.mock.method(WebAssembly, 'instantiate', () => {
    throw new WebAssembly.CompileError('simd absent')
  })
  await assert.rejects(requireSdkWasm(MODULE), /SDK_WASM_UNAVAILABLE/)
})

test('an eval refused just after a compile failed is that compile’s refusal: an engine that names no wasm-eval', async (t) => {
  const { fire } = platform(t)
  const { requireSdkWasm } = await fresh()
  t.mock.method(WebAssembly, 'instantiate', () => {
    setTimeout(() => fire(violation('eval', 'enforce', 'script-src')), 0)
    throw new WebAssembly.CompileError('WebAssembly.instantiate(): code generation disallowed')
  })
  await assert.rejects(
    requireSdkWasm(MODULE),
    (error: EngineError) =>
      error.code === 'RESOURCE_BLOCKED_BY_POLICY' && error.details.blocked === 'eval',
  )
})
test('the module is compiled once per thread, however many times it is instantiated', async (t) => {
  const compile = t.mock.method(WebAssembly, 'compile')
  const { requireSdkWasm, sharedSdkWasm } = await fresh()
  await requireSdkWasm(MODULE)
  await sharedSdkWasm(MODULE)
  assert.equal(compile.mock.callCount(), 1)
})
test('a worker handed the compiled module reads no byte, compiles nothing and hashes nothing', async (t) => {
  const { sharedSdkWasm } = await fresh()
  const shared = await sharedSdkWasm(MODULE)
  assert.ok(shared)
  assert.equal(shared.identity, await sha256Hex(MODULE))
  assert.equal(shared.pages, ownMemoryPages(MODULE))
  const worker = await fresh()
  const fetched = t.mock.method(globalThis, 'fetch', network)
  const compile = t.mock.method(WebAssembly, 'compile')
  worker.adoptSdkWasm(shared)
  assert.equal(typeof (await worker.requireSdkWasm()).arena_alloc, 'function')
  assert.equal(await worker.sdkWasmIdentity(), shared.identity)
  assert.equal(fetched.mock.callCount(), 0)
  assert.equal(compile.mock.callCount(), 0)
})
test('a module that cannot run here is handed to no worker', async () => {
  const { sharedSdkWasm } = await fresh()
  assert.equal(await sharedSdkWasm(new Uint8Array([1, 2, 3, 4])), null)
})
