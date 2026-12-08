// A tree of files written under a fresh folder for one test, removed after it.
import type { TestContext } from 'node:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** Writes `files` (repository path → text) under a fresh folder, removed after the test `t`; the folder. */
export function tree(t: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'bench-tree-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}
