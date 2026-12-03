// The committed `kernels.wasm` is the build of the committed Rust sources' layouts: each word it
// answers (`moduleContract`) — its compute contract, its run-time cut's answer version, the words
// of the request block it reads, its page format — is the constant of the sources it is built from
// (`pnpm run build:wasm`), and the one the loader was written for. A Rust commit that moves one
// without the module built again is red here, before a page plays a stale module: one that misread
// every mesh cut at run time and drew none of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { rustConstant } from './shared-rules/rust.ts'
import { moduleContract } from '../../packages/sdk-browser/src/geometry/decode/batchState.ts'
import type { SdkWasm } from '../../packages/sdk-browser/src/wasm/sdkWasm.ts'

/** Each word's constant in the Rust sources the module is built from. */
const SOURCES = {
  'computation contract': ['packages/page-codec-wasm/src/wasm/math.rs', 'CONTRACT'],
  'cut answer version': ['packages/geometry-rust/src/wasm.rs', 'CUT_VERSION'],
  'request words': ['packages/page-codec-wasm/src/wasm/encode.rs', 'REQUEST_WORDS'],
  'page format version': ['packages/page-codec-wasm/src/lib.rs', 'VERSION'],
} as const

test('the committed kernels.wasm answers the layouts of the committed Rust sources', async () => {
  const path = join(REPOSITORY_ROOT, 'packages/sdk-browser/src/wasm/kernels.wasm')
  const { instance } = await WebAssembly.instantiate(readFileSync(path), {})
  const exports = instance.exports as unknown as Partial<SdkWasm>
  for (const [name, found, expected] of moduleContract(exports)) {
    const [file, constant] = SOURCES[name]
    const written = rustConstant(file, constant, new Map())
    assert.equal(found, written, `${name}: kernels.wasm answers ${found}, ${file} says ${written}`)
    assert.equal(
      expected,
      written,
      `${name}: the loader reads ${expected}, ${file} says ${written}`,
    )
  }
})
