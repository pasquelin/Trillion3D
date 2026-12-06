// The engine's reference store: what makes a reference drawn from uncommitted changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git } from '../../../scripts/git/git-paths.ts'
import { uncommittedChanges } from './referenceStore.ts'

test('a record rewritten by the same run leaves the tree clean, any other change does not', () => {
  const root = mkdtempSync(join(tmpdir(), 'reference-tree-'))
  const records = join(root, 'records')
  mkdirSync(join(records, 'sponza'), { recursive: true })
  writeFileSync(join(records, 'sponza', 'reference.json'), '{}\n')
  writeFileSync(join(root, 'engine.ts'), 'export {}\n')
  git(root, 'init', '-q')
  git(root, 'add', '.')
  git(root, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'trees')
  assert.equal(uncommittedChanges(root, records), false)
  writeFileSync(join(records, 'sponza', 'reference.json'), '{"scene":"sponza"}\n')
  assert.equal(uncommittedChanges(root, records), false, 'a record just drawn')
  writeFileSync(join(root, 'engine.ts'), 'export const changed = 1\n')
  assert.equal(uncommittedChanges(root, records), true, 'the engine changed')
})
