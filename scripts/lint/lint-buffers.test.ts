// Each capped buffer of `scripts/lint/lint-buffers.ts`, planted in a module and linted through the
// repository's own configuration: refused in every file, the maths and their oracles included; a
// buffer of its bytes, and a read of a buffer's cap, pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { findings } from './lintText.fixture.ts'

/** One planted module per form, each a declaration the lint has nothing else to say about. */
const CAPPED: Record<string, string> = {
  'resizable buffer': 'export const b = new ArrayBuffer(8, { maxByteLength: 1 << 20 })\n',
  'growable shared buffer':
    'export const b = new SharedArrayBuffer(8, { maxByteLength: 1 << 20 })\n',
  'options made apart': 'const maxByteLength = 64\nexport const o = { maxByteLength }\n',
  'quoted option': "export const o = { 'maxByteLength': 64 }\n",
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
    'export const c = (x: { maxByteLength: number }) => x.maxByteLength',
    '',
  ].join('\n')
  for (const path of ['packages/sdk-browser/src/planted.ts', 'packages/math/src/planted.ts'])
    assert.deepEqual(await findings(code, path), [], path)
})
