// What the bench's own code reads of the engine is found by its imports, every one reached; under
// another commit, the run names what its tree holds otherwise and its own changes, and a ghost run
// whose mask reads a module the commit holds otherwise is refused by name.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { differingFrom, instrumentLines, readsOf } from './instrumentReads.ts'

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

test("under another commit, the run names what its tree holds otherwise; a mask its references' commit holds otherwise is refused, whichever engine plays", () => {
  const reads = { all: ['packages/a.ts', 'packages/jitter.ts'], mask: ['packages/jitter.ts'] }
  // The tree's blobs, and each commit's: `old` holds another jitter.
  const tree: Record<string, string> = { 'packages/a.ts': 'a1', 'packages/jitter.ts': 'j2' }
  const commits: Record<string, Record<string, string>> = {
    c0ffee00112233: { 'packages/a.ts': 'a1', 'packages/jitter.ts': 'j1' },
    old: { 'packages/a.ts': 'a1', 'packages/jitter.ts': 'j1' },
    now: { 'packages/a.ts': 'a1', 'packages/jitter.ts': 'j2' },
  }
  const git = (_root: string, command: string, ...args: string[]) => {
    const paths = args.slice(args.indexOf('--') + 1)
    if (command === 'hash-object') return paths.map((path) => tree[path]).join('\n')
    const held = commits[args[1]]
    return paths
      .filter((path) => held[path])
      .map((path) => `100644 blob ${held[path]}\t${path}`)
      .join('\n')
  }
  const engine = { root: '/elsewhere', commit: 'c0ffee00112233', subject: 's', dirty: [] }
  const [line] = instrumentLines(engine, null, { root: '/bench', git, given: reads })
  assert.match(
    line,
    /2 engine and kit modules read from the bench's tree \/bench, 1 of them not c0ffee0011's .*: packages\/jitter\.ts$/,
  )
  assert.throws(() => instrumentLines(engine, 'old', { root: '/bench', git, given: reads }), {
    message:
      /^BENCH_INSTRUMENT_MOVED: the ghost mask is made by packages\/jitter\.ts of the bench's tree, which the references' commit old/,
  })
  assert.equal(
    instrumentLines(engine, 'now', { root: '/bench', git, given: reads }).length,
    1,
    'references of the tree’s own mask',
  )
  const same = { ...engine, root: '/bench' }
  assert.deepEqual(
    instrumentLines(same, null, { root: '/bench', git, given: reads }),
    [],
    'its own tree',
  )
  assert.throws(
    () => instrumentLines(same, 'old', { root: '/bench', git, given: reads }),
    /BENCH_INSTRUMENT_MOVED/,
    'its own tree, older references',
  )
  assert.throws(
    () => instrumentLines(engine, 'old', { root: '/bench', git: () => null, given: reads }),
    /cannot be compared/,
  )
})

test('a file the commit and the tree share reads as the same through an index that lacks it', (t) => {
  // The temporary repository alone: a git directory the run was given never reaches it.
  const given = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'].map((name) => [
    name,
    process.env[name],
  ])
  for (const [name] of given) delete process.env[name!]
  t.after(() => {
    for (const [name, value] of given) if (value !== undefined) process.env[name!] = value
  })
  const root = tree(t, { 'packages/x/a.ts': 'export const a = 1\n', 'packages/x/b.ts': 'b\n' })
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  git('init', '-q')
  git('add', '.')
  git('-c', 'user.name=b', '-c', 'user.email=b@b', 'commit', '-qm', 'c')
  const commit = git('rev-parse', 'HEAD').trim()
  git('rm', '-q', '--cached', 'packages/x/a.ts') // the index lacks it; the tree and the commit hold it
  writeFileSync(join(root, 'packages/x/b.ts'), 'b, edited\n')
  assert.deepEqual(differingFrom(root, commit, ['packages/x/a.ts', 'packages/x/b.ts']), [
    'packages/x/b.ts',
  ])
})
