import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { matchesGlob, posix } from 'node:path'
import { VALIDATE_GROUPS } from '../check/validate-steps.ts'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

/** The scripts `entry` loads, itself included, by the paths its files import. */
function loaded(entry: string, found = new Set<string>()): Set<string> {
  if (found.has(entry) || !entry.startsWith('scripts/')) return found
  found.add(entry)
  for (const [, path = ''] of read(entry).matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g))
    loaded(posix.join(posix.dirname(entry), path), found)
  return found
}

// Behaviour: a run whose key is cached skips the native parts, so the key changes with whatever
// decides what they build and run: the workflow, the commands and every script these load.
test('the native cache is keyed on every script that decides what the native parts run', () => {
  const [, hashed = ''] =
    /hashFiles\((.*)\) \}\}/.exec(read('.github/actions/native-cache/action.yml')) ?? []
  const globs = [...hashed.matchAll(/'([^']+)'/g)].map(([, glob = '']) => glob)
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
  const steps = (['native-lint', 'native-build', 'native'] as const).flatMap((group) => [
    ...VALIDATE_GROUPS[group],
  ])
  const entries = ['validate', ...steps].flatMap((step) => {
    const files = scripts[step]?.match(/scripts\/\S+\.ts/g) ?? []
    assert.ok(files.length, `${step} runs a script`)
    return files
  })
  const deciding = new Set(['package.json', '.github/workflows/quality.yml'])
  for (const entry of entries) for (const file of loaded(entry)) deciding.add(file)
  assert.ok(deciding.has('scripts/native/test-share.ts'), 'the imports are followed')
  const missing = [...deciding].filter((file) => !globs.some((glob) => matchesGlob(file, glob)))
  assert.deepEqual(missing, [])
})

// Behaviour: a red part leaves nothing for the runs that follow. The one step that saves the
// compiler sits in a job that needs every part of `native` and carries no condition of its own.
test('the compiler is saved by a job alone that waits for every native part', () => {
  const workflow = read('.github/workflows/quality.yml')
  const save = /^ {2}native-save:\n((?: {4}.*\n|\n)*)/m.exec(workflow)?.[1] ?? ''
  assert.match(save, /^ {4}needs: native$/m)
  assert.doesNotMatch(save, /^ {4}if:/m)
  assert.match(save, /uses: actions\/cache\/save@/)
  assert.equal(workflow.match(/uses: actions\/cache\/save@/g)?.length, 1)
})
