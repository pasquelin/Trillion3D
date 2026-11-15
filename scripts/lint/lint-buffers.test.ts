// Each capped buffer of `scripts/lint/lint-buffers.ts`, planted in a module and linted through the
// repository's own configuration: refused in every file, the maths and their oracles included,
// however its options are made, its constructor named or read from the global object; a buffer of
// its bytes, and a read of a buffer's cap, pass. A WebAssembly memory is made at its doors alone,
// a test module's own apart.
import test from 'node:test'
import assert from 'node:assert/strict'
import { findings } from './lintText.fixture.ts'
import { MEMORY_DOORS } from './lint-buffers.ts'

/** One planted module per form, each a declaration the lint has nothing else to say about. */
const CAPPED: Record<string, string> = {
  'resizable buffer': 'export const b = new ArrayBuffer(8, { maxByteLength: 1 << 20 })\n',
  'growable shared buffer':
    'export const b = new SharedArrayBuffer(8, { maxByteLength: 1 << 20 })\n',
  'options made apart':
    'const options = { maxByteLength: 64 }\nexport const b = new ArrayBuffer(8, options)\n',
  'a member assigned':
    'const options: { maxByteLength?: number } = {}\noptions.maxByteLength = 64\n' +
    'export const b = new ArrayBuffer(8, options)\n',
  'a computed key':
    "const KEY = 'maxByteLength'\nexport const b = new SharedArrayBuffer(8, { [KEY]: 64 })\n",
  'read from the global object':
    'export const b = new globalThis.ArrayBuffer(8, { maxByteLength: 1 << 20 })\n',
  "read from a worker's global object":
    'export const b = new self.SharedArrayBuffer(8, { maxByteLength: 64 })\n',
}

test('each capped buffer is refused in a package, the maths, a test, the bench and a tool', async () => {
  for (const [form, code] of Object.entries(CAPPED))
    for (const path of [
      'packages/sdk-browser/src/planted.ts',
      'packages/sdk-core/src/scene/light/shadow/planted.ts',
      'packages/math/src/sequence/planted.ts',
      'packages/sdk-browser/src/planted.test.ts',
      'bench/runner/planted.ts',
      'scripts/planted.ts',
      'tests/gpu/planted.gpu.ts',
    ])
      assert.equal((await findings(code, path)).length, 1, `${form} in ${path}`)
})

test("a buffer of its bytes and a read of a buffer's cap pass", async () => {
  const code = [
    'export const b = new ArrayBuffer(8)',
    'export const g = new globalThis.ArrayBuffer(8)',
    'export const c = (x: { maxByteLength: number }) => x.maxByteLength',
    '',
  ].join('\n')
  for (const path of ['packages/sdk-browser/src/planted.ts', 'packages/math/src/planted.ts'])
    assert.deepEqual(await findings(code, path), [], path)
})

test('a WebAssembly memory is made at its doors alone, a test module its own', async () => {
  const made = 'export const m = new WebAssembly.Memory({ initial: 1, shared: true })\n'
  const aliased = 'const { Memory } = WebAssembly\nexport const m = new Memory({ initial: 1 })\n'
  const rule = 'no-restricted-properties'
  for (const code of [made, aliased])
    for (const path of ['packages/sdk-browser/src/planted.ts', 'packages/sdk-core/src/planted.ts'])
      assert.equal((await findings(code, path, rule)).length, 1, `${code} in ${path}`)
  // Every kind of test module the repository names (`isTestModule`): a test, a fixture, a measure,
  // a GPU proof.
  const own = ['test', 'fixture', 'perf', 'gpu'].map(
    (kind) => `packages/sdk-browser/src/compiler/planted.${kind}.ts`,
  )
  for (const path of [...MEMORY_DOORS, ...own])
    assert.deepEqual(await findings(made, path, rule), [], path)
})
