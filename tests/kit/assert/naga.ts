import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Asserts each program, by its name, is valid WGSL to naga; the test skipped where naga is not
 *  installed. */
export function assertNagaValid(t: TestContext, programs: Record<string, string>) {
  if (spawnSync('naga', ['--version']).error) return t.skip('naga is not installed')
  const dir = mkdtempSync(join(tmpdir(), 'naga-'))
  try {
    for (const [name, text] of Object.entries(programs)) {
      const file = join(dir, `${name}.wgsl`)
      writeFileSync(file, text)
      const run = spawnSync('naga', [file], { encoding: 'utf8' })
      assert.equal(run.status, 0, `${name}: ${run.stderr}`)
    }
  } finally {
    rmSync(dir, { recursive: true })
  }
}
