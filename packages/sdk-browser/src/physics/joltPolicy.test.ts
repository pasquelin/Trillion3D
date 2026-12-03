// The physics module compiled on a page whose policy refuses WebAssembly (#1623): refused by
// `RESOURCE_BLOCKED_BY_POLICY`, naming the source to add, as the SDK module is — never a bare
// `CompileError`. Any other compile failure is said as it came.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import type { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { forgetPolicy } from '../geometry/cluster/policyRefusals.ts'
import { openJolt } from './joltModule.ts'

const bytes = () => readFile(new URL('./joltPhysics.wasm', import.meta.url))

test('a compile of the physics module the page policy refuses is refused by that name', async (t) => {
  forgetPolicy()
  t.mock.method(WebAssembly, 'compile', () =>
    Promise.reject(
      new WebAssembly.CompileError(
        'WebAssembly.compile(): Refused to compile or instantiate WebAssembly module because \'unsafe-eval\' is not an allowed source of script in the following Content Security Policy directive: "script-src https://unpkg.com"',
      ),
    ),
  )
  await assert.rejects(openJolt(await bytes(), 64 << 20, null), (error: EngineError) => {
    assert.equal(error.code, 'RESOURCE_BLOCKED_BY_POLICY')
    assert.match(error.message, /physics module.*add 'wasm-unsafe-eval' to script-src/)
    return true
  })
})

test('a compile of the physics module failing for another cause is said as it came', async (t) => {
  forgetPolicy()
  t.mock.method(WebAssembly, 'compile', () =>
    Promise.reject(new WebAssembly.CompileError('not a module')),
  )
  await assert.rejects(openJolt(await bytes(), 64 << 20, null), /not a module/)
})
