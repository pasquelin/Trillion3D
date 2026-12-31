// The CI builds `kernels.wasm` again on a change of anything it is built of (`.github/workflows/kernels.yml`): the
// WebAssembly crate and each crate it links, the cargo configuration, the script and the module itself.
// Mutants, each red: a linked crate missing from the workflow's paths; the build or the comparison taken out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { WASM_CRATE } from '../native/native-crates.ts'

const read = (path: string) => readFileSync(join(REPOSITORY_ROOT, path), 'utf8')

/** `crate` and the crates its manifest links by a path, theirs with them. */
function linkedCrates(crate: string, found = new Set<string>()): Set<string> {
  if (found.has(crate)) return found
  found.add(crate)
  for (const [, path] of read(join(crate, 'Cargo.toml')).matchAll(/\bpath = "(\.\.\/[^"]+)"/g))
    linkedCrates(join(crate, path), found)
  return found
}

test('the kernels workflow builds the module again where a change reaches what it is built of, and compares it', () => {
  const workflow = read('.github/workflows/kernels.yml')
  const paths = new Set([...workflow.matchAll(/^ {6}- (\S+)$/gm)].map(([, path]) => path))
  const crates = linkedCrates(WASM_CRATE.path)
  assert.ok(crates.size > 1, 'the crates it links are found')
  for (const crate of crates) assert.ok(paths.has(`${crate}/**`), crate)
  for (const file of ['.cargo/**', 'scripts/build/build-wasm.ts']) assert.ok(paths.has(file), file)
  const module = 'packages/sdk-browser/src/wasm/kernels.wasm'
  assert.ok(paths.has(module))
  assert.match(workflow, /run: node scripts\/build\/build-wasm\.ts\n/)
  assert.ok(workflow.includes(`run: git diff --exit-code --stat -- ${module}\n`))
})
