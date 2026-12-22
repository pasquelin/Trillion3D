// The SDK module's loader (`sdkWasm.ts`) refused by the browser: a memory or a compile it refuses
// is MEMORY_REFUSED and asked again; a compile the page's policy refuses is refused by that name,
// whether a violation is heard or the words name the policy. Each scenario reads a fresh loader.
import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { platform, violation } from '../geometry/cluster/checked.fixture.ts'
import { forgetPolicy } from '../geometry/cluster/policyRefusals.ts'
import { ownMemoryPages, PAGE_BYTES } from './wasmMemory.ts'
import { MODULE, fresh } from './sdkWasmLoader.fixture.ts'

// Each test's page has heard no refusal of its policy: none leaks from the one before.
beforeEach(forgetPolicy)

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
