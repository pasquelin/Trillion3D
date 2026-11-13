// What the bench's own code reads of the engine is found by its imports, every one reached; under
// another commit, the run names what its tree holds otherwise and its own changes, and a ghost run
// whose mask reads a module the commit holds otherwise is refused by name.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { instrumentLines, readsOf } from './instrumentReads.ts'

/** A tree of `files` (repository path → text). */
function tree(t: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'instrument-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, dirname(path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

test('every engine and kit module the instrument reaches is found, through the engine’s own imports', (t) => {
  const root = tree(t, {
    'bench/dawn/truth/mask.ts': [
      "import { a } from '../../../packages/x/a.ts'",
      "import type { T } from '../../../packages/x/types.ts'",
      "import {\n  k,\n} from '../../kit/answers.ts'",
      "const late = () => import('../../../packages/x/late.ts')",
    ].join('\n'),
    'packages/x/a.ts': "export * from './b.ts'",
    'packages/x/b.ts': 'export const b = 1',
    'packages/x/types.ts': "import { c } from './c.ts'",
    'packages/x/c.ts': '',
    'packages/x/late.ts': '',
    'bench/kit/answers.ts': '',
  })
  assert.deepEqual(readsOf(['bench/dawn/truth/mask.ts'], root), [
    'bench/kit/answers.ts',
    'packages/x/a.ts',
    'packages/x/b.ts',
    'packages/x/late.ts',
  ])
})

test('under another commit, the run names what its tree holds otherwise; a ghost mask that moved is refused', () => {
  const reads = { all: ['packages/a.ts', 'packages/jitter.ts'], mask: ['packages/jitter.ts'] }
  const asked: string[][] = []
  const git = (_root: string, ...args: string[]) => (
    asked.push(args),
    args[0] === 'diff' ? 'packages/jitter.ts\n' : ''
  )
  const engine = { root: '/elsewhere', commit: 'c0ffee00112233', subject: 's', dirty: [] }
  const [line] = instrumentLines(engine, false, { root: '/bench', git, given: reads })
  assert.match(line, /2 engine and kit modules read from the bench's tree \/bench, 1 of them not c0ffee0011's .*: packages\/jitter\.ts$/)
  assert.deepEqual(asked[0], ['diff', '--name-only', engine.commit, '--', ...reads.all])
  assert.throws(() => instrumentLines(engine, true, { root: '/bench', git, given: reads }), {
    message: /^BENCH_INSTRUMENT_MOVED: the ghost mask is made by packages\/jitter\.ts/,
  })
  const same = { ...engine, root: '/bench' }
  assert.deepEqual(instrumentLines(same, true, { root: '/bench', git, given: reads }), [], 'its own tree')
})
