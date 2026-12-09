import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crateFrom, currentCompilerExecutable } from './executable.mts'
import { COMPILER_PLATFORMS } from './platform.mts'
import { repositoryRoot } from './repository.mts'
import { plantedTree } from '../../../../scripts/build/plantedPackage.fixture.ts'

const ROOT = repositoryRoot(import.meta.url)

/** The crate folder of an installed package, removed after the test `t`: it carries no
 *  `Cargo.toml`. */
const installed = (t: TestContext) =>
  join(plantedTree(t, 'trillion3d-installed-', {}), 'packages/asset-compiler-rust')

// Behaviour: the crate is looked for from the repository root, so this module and its build under
// `dist/` find the same crate; a path that climbs only to `packages/` sends the build to `dist/`,
// which holds none, and a checkout is taken for an installed package.
test('the source module and its build under dist/ find the crate at the repository root', () => {
  const crate = fileURLToPath(new URL('packages/asset-compiler-rust/', ROOT))
  assert.ok(existsSync(join(crate, 'Cargo.toml')))
  for (const file of [
    'packages/sdk-node/src/compiler/executable.mts',
    'dist/sdk-node/src/compiler/executable.mjs',
  ])
    assert.equal(crateFrom(new URL(file, ROOT).href), crate, file)
})

// Behaviour: an installed package with no compiler program tells the user what to do — reinstall,
// or name a program with `TRILLION3D_COMPILER_BIN` — and names no path of this repository.
test('a missing compiler in an installed package gives the actions and no repository path', (t) => {
  const crate = installed(t)
  assert.throws(
    () =>
      currentCompilerExecutable(
        undefined,
        {},
        { crate, platform: 'linux', arch: 'x64', installed: null },
      ),
    (error: Error) =>
      /^T3D-E\d{3} COMPILER_EXECUTABLE_MISSING: /.test(error.message) &&
      error.message.includes('Reinstall') &&
      error.message.includes('TRILLION3D_COMPILER_BIN') &&
      !error.message.includes('packages/') &&
      !error.message.includes('build:native') &&
      !error.message.includes('COMPILER_STALE'),
  )
})

// Behaviour: a machine the compiler is not built for is named, with the supported list.
test('an unsupported platform is told the supported list', (t) => {
  const crate = installed(t)
  assert.throws(
    () => currentCompilerExecutable(undefined, {}, { crate, platform: 'aix', arch: 'ppc64' }),
    (error: Error) =>
      error.message.includes('COMPILER_PLATFORM_UNSUPPORTED') &&
      error.message.includes('aix-ppc64') &&
      COMPILER_PLATFORMS.every((machine) => error.message.includes(machine)) &&
      !error.message.includes('packages/'),
  )
})
