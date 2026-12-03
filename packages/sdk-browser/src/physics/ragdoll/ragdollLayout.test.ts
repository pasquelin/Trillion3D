import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PHYSICS_LAYOUT_DIGEST, sameLayout } from '../../../../sdk-core/src/physics/layoutDigest.ts'
import { openJolt } from '../joltModule.ts'

/** The committed single-threaded module's bytes. */
const bytes = () => readFile(new URL('../joltPhysics.wasm', import.meta.url))

/** The digest the module answered before the ragdolls' layout (layout 23): what a module built
 *  from that layout still answers. */
const BEFORE_RAGDOLLS = 2067516509

test('the committed module answers the layouts the page writes, the ragdolls included', async () => {
  const { exports } = await openJolt(await bytes(), 64 << 20, null)
  const answered = (exports.jolt_layout_digest as () => number)()
  assert.ok(sameLayout(answered), `${answered >>> 0} for the page's ${PHYSICS_LAYOUT_DIGEST}`)
})

test('a module’s digest is read as the unsigned word it is: past 2³¹ it comes back signed', () => {
  // A layout whose digest is past 2³¹ (the one before the ignore sets'): the module's `uint32_t`
  // comes back negative, and is that digest all the same.
  const past = 3010308446
  assert.ok(past > 2 ** 31 && (past | 0) < 0)
  assert.equal(sameLayout(past | 0, past), true)
  assert.equal(sameLayout(past | 0, past - 1), false)
  assert.equal(sameLayout(-1, past), false)
})

test('a module built from another word layout is refused by name before it steps', async (t) => {
  const instantiate = WebAssembly.instantiate
  // The module answers the layout it was built from, here the one before the ragdolls'.
  t.mock.method(
    WebAssembly,
    'instantiate',
    async (module: WebAssembly.Module, imports: WebAssembly.Imports) => {
      const { exports } = (await instantiate(module, imports)) as WebAssembly.Instance
      return { exports: { ...exports, jolt_layout_digest: () => BEFORE_RAGDOLLS } }
    },
  )
  const refused = (error: Error & { code: string }) => {
    assert.equal(error.code, 'PHYSICS_FAILED')
    const named = `another word layout (${BEFORE_RAGDOLLS}, the page's ${PHYSICS_LAYOUT_DIGEST})`
    assert.ok(error.message.includes(named), error.message)
    return true
  }
  await assert.rejects(openJolt(await bytes(), 64 << 20, null), refused)
})
