// The engine's reference store: what makes a reference drawn from uncommitted changes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { git } from '../../../scripts/git/git-paths.ts'
import {
  REFERENCES_DIR,
  REFERENCE_IMAGES_DIR,
  REFERENCE_SCENES,
  imageSettings,
  referenceRun,
  settingsMismatch,
  uncommittedChanges,
  type ReferenceRecord,
} from './referenceStore.ts'
import { readOptions } from '../harness/options.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

test('a record rewritten by the same run leaves the tree clean, any other change does not', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'reference-tree-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const records = join(root, 'records')
  mkdirSync(join(records, 'sponza'), { recursive: true })
  writeFileSync(join(records, 'sponza', 'reference.json'), '{}\n')
  writeFileSync(join(root, 'engine.ts'), 'export {}\n')
  git(root, 'init', '-q')
  git(root, 'add', '.')
  git(
    root,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'trees',
  )
  assert.equal(uncommittedChanges(root, records), false)
  writeFileSync(join(records, 'sponza', 'reference.json'), '{"scene":"sponza"}\n')
  assert.equal(uncommittedChanges(root, records), false, 'a record just drawn')
  writeFileSync(join(root, 'engine.ts'), 'export const changed = 1\n')
  assert.equal(uncommittedChanges(root, records), true, 'the engine changed')
})

test('--references writes the records and the images in the folder it names', () => {
  const asked = referenceRun(['--scene', 'sponza', '--references', '/tmp/refs', '--visible'])
  assert.deepEqual(asked, {
    scenes: ['sponza'],
    rest: ['--visible'],
    dir: resolve('/tmp/refs'),
    images: resolve('/tmp/refs'),
  })
  const fallback = referenceRun([])
  assert.deepEqual(fallback.scenes, REFERENCE_SCENES)
  assert.equal(fallback.dir, REFERENCES_DIR)
  assert.equal(fallback.images, REFERENCE_IMAGES_DIR)
})

test('--references and --scene without a value are refused by name, the flag after them kept', () => {
  for (const name of ['references', 'scene']) {
    const refused = new RegExp(`--${name} needs a value`)
    assert.throws(() => referenceRun([`--${name}`]), refused, 'no value')
    assert.throws(() => referenceRun([`--${name}=`]), refused, 'an empty value')
    assert.throws(() => referenceRun([`--${name}`, '']), refused, 'an empty value')
    assert.throws(() => referenceRun([`--${name}`, '--visible']), refused, 'a flag after it')
  }
  assert.deepEqual(referenceRun(['--references=/tmp/refs', '--visible']).rest, ['--visible'])
})

test('a record drawn before a switch existed is comparable with the switch off, never on', () => {
  const settings = readOptions(['--translucent-shadows', 'off'], REPOSITORY_ROOT).settings
  const { translucentShadows: _, ...older } = imageSettings(settings)
  const record = { settings: older } as unknown as ReferenceRecord
  assert.deepEqual(settingsMismatch(record, settings), [])
  const traced = readOptions(['--translucent-shadows', 'on'], REPOSITORY_ROOT).settings
  assert.deepEqual(settingsMismatch(record, traced), ['translucentShadows'])
})
