// `checkInstructionSet` rejects any module that does not carry `simd128`, or that carries a
// "relaxed" feature — the only WebAssembly instruction family with non-guaranteed rounding, which would break
// bit-for-bit equality of `packages/page-codec-wasm/src/wasm/math.rs` kernels. Each case is a minimal dummy
// WebAssembly module (header + custom `target_features` section), without going through
// `cargo build`: importing this script never triggers it (`main()` only runs via CLI).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { checkInstructionSet, withoutNames } from './build-wasm.ts'
import { plantedTree } from './plantedPackage.fixture.ts'

/** An unsigned integer in LEB128, as required by WebAssembly binary format lengths. */
function leb128(n: number): number[] {
  const bytes: number[] = []
  do {
    let byte = n & 0x7f
    n >>>= 7
    if (n) byte |= 0x80
    bytes.push(byte)
  } while (n)
  return bytes
}

/**
 * A minimal valid WebAssembly module — header only — carrying a single custom section
 * `target_features` whose content is the given text: exactly what `checkInstructionSet` reads,
 * without depending on a real capability encoding.
 */
function fakeModule(features: string, ...others: [string, string][]): Buffer {
  const header = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]
  return Buffer.from([...header, ...[['target_features', features], ...others].flatMap(custom)])
}

/** A custom section `name` holding `text`. */
function custom([name, text]: string[]): number[] {
  const label = Buffer.from(name, 'utf8')
  const body = [...leb128(label.length), ...label, ...Buffer.from(text, 'latin1')]
  return [0x00, ...leb128(body.length), ...body]
}

/** The path of `bytes` written as the module `name` in a directory of its own, removed after the
 *  test `t`. */
const plantedModule = (t: TestContext, name: string, bytes: Uint8Array) =>
  join(plantedTree(t, 'trillion3d-build-wasm-', { [name]: bytes }), name)

/** The check of a module declaring `features`, written in a directory of its own. */
const checked = (t: TestContext, features: string) =>
  checkInstructionSet(plantedModule(t, 'fake.wasm', fakeModule(features)))

test('a module with simd128 and without relaxed feature is accepted', (t) => {
  assert.doesNotThrow(() => checked(t, '+simd128'))
})

test('a module without simd128 is rejected', (t) => {
  assert.throws(() => checked(t, '+multivalue'), /simd128 missing/)
})

test('a module carrying relaxed-simd is rejected even with simd128', (t) => {
  assert.throws(() => checked(t, '+simd128+relaxed-simd'), /"relaxed" capability present/)
})

test('a module without the section is read from its code, by the same rule', (t) => {
  // A module without a `target_features` section, as emscripten leaves it: its code is read.
  const header = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
  const path = plantedModule(t, 'bare.wasm', header)
  assert.throws(() => checkInstructionSet(path), /"target_features" section missing/)
  assert.doesNotThrow(() => checkInstructionSet(path, () => 'f32x4.add\nf64.mul'))
  assert.throws(() => checkInstructionSet(path, () => 'f64.mul'), /simd128 missing/)
  assert.throws(
    () => checkInstructionSet(path, () => 'f32x4.add\nf32x4.relaxed_madd'),
    /"relaxed" capability present/,
  )
})

test('importing the script does not run compilation', () => {
  // If `main()` ran on import, this test would fail long before reaching here: `cargo`
  // is not guaranteed to be installed on the machine running `pnpm test`.
  assert.equal(typeof checkInstructionSet, 'function')
})

test('the shipped module leaves out the function names and keeps every other section', () => {
  const names = 'x'.repeat(300)
  const shipped = withoutNames(fakeModule('+simd128', ['name', names], ['producers', 'rustc']))
  const sections = (bytes: Uint8Array, name: string) =>
    WebAssembly.Module.customSections(new WebAssembly.Module(new Uint8Array(bytes)), name).length
  assert.equal(sections(shipped, 'name'), 0)
  assert.equal(sections(shipped, 'target_features'), 1)
  assert.equal(sections(shipped, 'producers'), 1)
  assert.deepEqual(shipped, fakeModule('+simd128', ['producers', 'rustc']))
})
