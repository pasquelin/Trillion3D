// The store's raw sun (`scripts/lint/lint-lights.ts`), planted in a module and linted through the
// repository's own configuration: refused in the browser engine's runtime sources, read as a member
// or taken apart, the doors of a WebAssembly memory included; read in its home and in a test module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { assertFound, findings } from './lintText.fixture.ts'
import { MEMORY_DOORS } from './lint-buffers.ts'
import { SUN_HOME } from './lint-lights.ts'

const RULE = 'no-restricted-properties'
const MEMBER =
  'export const sun = (store: { forwardDirectionalSlot: number }) => store.forwardDirectionalSlot\n'
const APART =
  'export const sun = (store: { forwardDirectionalSlot: number }) => {\n' +
  '  const { forwardDirectionalSlot } = store\n  return forwardDirectionalSlot\n}\n'

test('the raw sun is refused in the browser engine, read as a member or taken apart', async () => {
  const paths = ['packages/sdk-browser/src/modules/fog/planted.ts', ...MEMORY_DOORS]
  await assertFound({ member: MEMBER, apart: APART }, paths, true, RULE)
})

test('the raw sun is read in its home and in a test module', async () => {
  const paths = [SUN_HOME, 'packages/sdk-browser/src/modules/fog/planted.test.ts']
  await assertFound({ member: MEMBER }, paths, false, RULE)
})

test('the home of the raw sun still refuses a WebAssembly memory', async () => {
  const made = 'export const m = new WebAssembly.Memory({ initial: 1 })\n'
  assert.equal((await findings(made, SUN_HOME, RULE)).length, 1)
})
