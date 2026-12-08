// A lock file's place for the machine's lock tests (`heavy-lock.test.ts`, `machine-lock.test.ts`).
import type { TestContext } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The path of the lock file `name` in a throwaway folder removed when test `t` ends. */
export function lockPath(t: TestContext, name: string) {
  const root = mkdtempSync(join(tmpdir(), 'trillion3d-lock-'))
  t.after(() => rmSync(root, { recursive: true }))
  return join(root, name)
}
