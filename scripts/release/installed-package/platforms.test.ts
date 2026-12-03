import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { COMPILER_PLATFORMS } from '../../../packages/sdk-node/src/compiler/platform.mts'
import type { Run } from './contracts.ts'
import { packPlatformPackages } from './platforms.ts'
import { REPOSITORY_ROOT } from '../../git/repository-files.ts'

// Behaviour: the proof packs each compiler package as the release does (`release-packages.ts`),
// with npm: `pnpm pack` drops the execute bit of a file the manifest's `bin` does not name, and
// the installed compiler then cannot run (`COMPILER_EXECUTABLE_NOT_EXECUTABLE`).
test('the proof packs the compiler packages with npm, which keeps their execute bit', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'trillion3d-platforms-'))
  try {
    const binary = join(fixture, 'trillion3d-compiler')
    writeFileSync(binary, '', { mode: 0o755 })
    const packers: string[] = []
    const run: Run = (command, _args, cwd = '') => {
      packers.push(command)
      return JSON.stringify({ filename: join(fixture, `${basename(cwd)}.tgz`) })
    }
    packPlatformPackages({ root: REPOSITORY_ROOT, fixture, run, binary })
    assert.deepEqual(
      packers,
      COMPILER_PLATFORMS.map(() => 'npm'),
    )
  } finally {
    rmSync(fixture, { recursive: true, force: true })
  }
})
