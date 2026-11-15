import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { formatCheck, rustFormat, rustOf } from './check-staged-format.ts'

/** Why the formatter's tests cannot run here: no `rustfmt` to start (a toolchain installed without
 *  its `rustfmt` component). */
const NO_FORMATTER = spawnSync('rustfmt', ['--version']).error
  ? "no `rustfmt` here: the toolchain's component is not installed"
  : false

/** A crate planted in a folder of its own, its files by path; removed when `t` ends. */
function planted(t: TestContext, files: Record<string, string>) {
  const crate = mkdtempSync(join(tmpdir(), 'staged-format-'))
  t.after(() => rmSync(crate, { recursive: true, force: true }))
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(crate, file, '..'), { recursive: true })
    writeFileSync(join(crate, file), text)
  }
  return crate
}

test("the Rust files the hook reads are the repository's own crates', never a vendored crate's", () => {
  const files = [
    'packages/math/rust/src/lib.rs',
    'packages/asset-compiler-rust/vendor/block_compression/src/lib.rs',
    'packages/math/src/vector.ts',
    'packages/geometry-rust/Cargo.toml',
    'scripts/build.rs',
  ]
  assert.deepEqual(rustOf(files), [
    { file: 'packages/math/rust/src/lib.rs', crate: 'packages/math/rust' },
  ])
})

// A staged Rust file is judged alone: the module its crate's root declares (`mod child;`), another
// hand's and not formatted, is not read with it — the crate's check read it and refused the
// commit —; it is judged on its own when it is the one staged. The crate's edition is the
// formatter's: an `async fn` parses from 2018 on, never in the formatter's default 2015.
test('a staged Rust file is formatted alone, in its crate edition', { skip: NO_FORMATTER }, (t) => {
  const crate = planted(t, {
    'Cargo.toml': '[package]\nname = "planted"\nversion = "0.1.0"\nedition = "2021"\n',
    'src/lib.rs': 'mod child;\n\npub async fn ready() {}\n',
    'src/child.rs': 'fn   apart( ){}\n',
  })
  const root = rustFormat('src/lib.rs', '.', crate)
  assert.equal(root.formatted, root.text)
  const child = rustFormat('src/child.rs', '.', crate)
  assert.equal(child.formatted, 'fn apart() {}\n')
  assert.notEqual(child.formatted, child.text)
})

// A formatter's check ends three ways: clean, at its exit that says a file is not formatted, or
// failed — a file it cannot parse (Prettier's exit 2), a tool that does not start, the Rust
// formatter's refusal of a file —, said as its failure with its words, never as files to format.
test("a formatter's failure is its own, never a file to format", () => {
  const ends = (code: string) => formatCheck(process.execPath, ['-e', code], 1)
  assert.equal(ends(''), true)
  assert.equal(ends('process.exit(1)'), false)
  assert.throws(() => ends('process.exit(2)'), /failed \(2, null\)/)
  assert.throws(() => formatCheck('trillion3d-no-such-formatter', [], 1), /ENOENT/)
})

test(
  "the Rust formatter's refusal of a file it cannot parse is said in its words",
  { skip: NO_FORMATTER },
  (t) => {
    const crate = planted(t, {
      'Cargo.toml': '[package]\nname = "planted"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/lib.rs': 'fn broken( {\n',
    })
    assert.throws(
      () => rustFormat('src/lib.rs', '.', crate),
      /rustfmt failed on src\/lib\.rs[\s\S]*unclosed delimiter/,
    )
  },
)
