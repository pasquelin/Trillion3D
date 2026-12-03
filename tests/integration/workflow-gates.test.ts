import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { REPOSITORY_ROOT } from '../../scripts/git/repository-files.ts'

const env = {
  ...process.env,
  GIT_AUTHOR_NAME: 'gate',
  GIT_AUTHOR_EMAIL: 'gate@test',
  GIT_COMMITTER_NAME: 'gate',
  GIT_COMMITTER_EMAIL: 'gate@test',
}
const git = (cwd: string, ...args: string[]) =>
  spawnSync('git', args, { cwd, env, encoding: 'utf8' })
const ok = (cwd: string, ...args: string[]) => {
  const r = git(cwd, ...args)
  assert.equal(r.status, 0, r.stderr)
  return r
}

const localHook = (work: string, name: string, body: string) =>
  writeFileSync(join(work, '.git/hooks', name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })

/** A gate the hooks run, `scripts/<name>` of `work`, written as `body`. */
const gate = (work: string, name: string, body: string) => {
  mkdirSync(dirname(join(work, 'scripts', name)), { recursive: true })
  writeFileSync(join(work, 'scripts', name), body)
}

// A throwaway repository with the tracked hooks active, a bare remote, and a local
// (tool-installed) hook that logs its calls — the situation of every developer checkout; removed,
// remote and all, when the test `t` ends.
function makeRepo(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'workflow-gates-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const remote = join(root, 'remote.git')
  const work = join(root, 'work')
  execFileSync('git', ['init', '-q', '--bare', remote])
  execFileSync('git', ['init', '-q', '-b', 'develop', work])
  cpSync(join(REPOSITORY_ROOT, '.githooks/'), join(work, '.githooks'), {
    recursive: true,
    verbatimSymlinks: true,
  })
  cpSync(join(REPOSITORY_ROOT, 'scripts/git/hooks/'), join(work, 'scripts/git/hooks'), {
    recursive: true,
  })
  // The hooks run git and the gates through the scripts' own helpers.
  for (const helper of ['git/git-paths.ts', 'check/run.ts']) {
    mkdirSync(dirname(join(work, 'scripts', helper)), { recursive: true })
    cpSync(join(REPOSITORY_ROOT, 'scripts', helper), join(work, 'scripts', helper))
  }
  ok(work, 'config', 'core.hooksPath', '.githooks')
  ok(work, 'remote', 'add', 'origin', remote)
  localHook(work, 'post-commit', 'echo ran >> "$(git rev-parse --show-toplevel)/local.log"')
  return work
}

const commit = (cwd: string, message: string) => {
  const name = `${Date.now()}-${Math.random()}.txt`
  writeFileSync(join(cwd, name), message)
  ok(cwd, 'add', name)
  return git(cwd, 'commit', '-q', '-m', message)
}

// Mutant: the repositories left behind, red on the folder that outlives its test.
test('a throwaway repository is removed, remote and all, when its test ends', async (t) => {
  let work = ''
  await t.test('one repository', (inner) => {
    work = makeRepo(inner)
    assert.ok(existsSync(work))
  })
  assert.equal(existsSync(dirname(work)), false)
})

test('pre-commit: only a branch named <issue>-<short-name> takes commits, even before its first commit', (t) => {
  const work = makeRepo(t)
  assert.match(commit(work, 'first on develop').stderr, /branch named <issue>-<short-name>/)
  ok(work, 'switch', '-q', '-c', '1abc-not-an-issue')
  assert.equal(commit(work, 'digits then letters').status, 1)
  ok(work, 'switch', '-q', '-c', '12-thing')
  assert.equal(commit(work, 'accepted').status, 0)
  ok(work, 'checkout', '-q', '--detach')
  assert.equal(commit(work, 'detached is allowed').status, 0)
})

test('pre-push: develop and main refuse a push, other branches accept it', (t) => {
  const work = makeRepo(t)
  ok(work, 'switch', '-q', '-c', '12-thing')
  commit(work, 'one')
  assert.equal(git(work, 'push', '-q', '-u', 'origin', '12-thing').status, 0)
  assert.match(git(work, 'push', '-q', 'origin', '12-thing:develop').stderr, /no push to 'develop'/)
  assert.match(git(work, 'push', '-q', 'origin', '12-thing:main').stderr, /no push to 'main'/)
})

test('the gates of the checkout hold a commit and a push: check-staged-format, then check:changed', (t) => {
  const work = makeRepo(t)
  ok(work, 'switch', '-q', '-c', '12-thing')
  gate(work, 'lint/check-staged-format.ts', 'process.exit(2)\n')
  assert.match(commit(work, 'unformatted').stderr, /scripts\/lint\/check-staged-format\.ts failed/)
  gate(work, 'lint/check-staged-format.ts', '')
  assert.equal(commit(work, 'formatted').status, 0)
  // The push is checked against origin/develop, the base the CI's pull request merges into, by
  // every gate but the tests, which stay the CI's.
  gate(
    work,
    'check/check-changed.ts',
    "import { writeFileSync } from 'node:fs'\n" +
      "writeFileSync('base.log', [process.env.TRILLION3D_BASE_REF, ...process.argv.slice(2)].join(' '))\n" +
      'process.exit(1)\n',
  )
  assert.match(
    git(work, 'push', '-q', 'origin', '12-thing').stderr,
    /check\/check-changed\.ts failed/,
  )
  assert.equal(readFileSync(join(work, 'base.log'), 'utf8'), 'origin/develop --push')
  gate(work, 'check/check-changed.ts', '')
  assert.equal(git(work, 'push', '-q', 'origin', '12-thing').status, 0)
})

/** A format check as the hook's runs `check-staged-format.ts`, by the index its git commands are
 *  handed: a staged file not upper-cased is refused with the command that formats it; it writes
 *  nothing. */
const UPPER_CASE_CHECK = `import { execFileSync } from 'node:child_process'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const lower = (file) => {
  const held = git('show', ':' + file)
  return held !== held.toUpperCase()
}
const unformatted = git('diff', '--cached', '--name-only', '--diff-filter=ACMR')
  .split('\\n')
  .filter((file) => file && lower(file))
if (unformatted.length) {
  console.error('run: upper ' + unformatted.join(' '))
  process.exit(1)
}
`

test('pre-commit refuses a commit by path that holds an unformatted file, writes nothing, takes a formatted one', (t) => {
  const work = makeRepo(t)
  ok(work, 'switch', '-q', '-c', '12-thing')
  gate(work, 'lint/check-staged-format.ts', UPPER_CASE_CHECK)
  const tracked = () => ok(work, 'status', '--short', '--untracked-files=no').stdout
  // Named by path alone: the commit's own index holds it, the real one does not; the check reads
  // the commit's.
  writeFileSync(join(work, 'path.txt'), 'by path\n')
  ok(work, 'add', '-N', '--', 'path.txt')
  const refused = git(work, 'commit', '-q', '-m', 'by path', '--', 'path.txt')
  assert.notEqual(refused.status, 0)
  assert.match(refused.stderr, /run: upper path\.txt/, 'the command to run')
  assert.equal(readFileSync(join(work, 'path.txt'), 'utf8'), 'by path\n', 'nothing written')
  writeFileSync(join(work, 'path.txt'), 'BY PATH\n')
  ok(work, 'commit', '-q', '-m', 'by path', '--', 'path.txt')
  assert.equal(ok(work, 'show', 'HEAD:path.txt').stdout, 'BY PATH\n')
  assert.equal(tracked(), '', 'nothing left staged older than the commit, nothing changed')
  // Staged before, then named by path: the real index is locked while the commit runs.
  writeFileSync(join(work, 'staged.txt'), 'STAGED BEFORE\n')
  ok(work, 'add', '--', 'staged.txt')
  ok(work, 'commit', '-q', '-m', 'staged before', '--', 'staged.txt')
  assert.equal(tracked(), '', 'and the commit’s staged.txt')
})

test('the tool-installed hook of the same name still runs behind core.hooksPath', (t) => {
  const work = makeRepo(t)
  ok(work, 'switch', '-q', '-c', '12-thing')
  commit(work, 'one')
  assert.equal(execFileSync('cat', [join(work, 'local.log')], { encoding: 'utf8' }), 'ran\n')
})

test('a failing tool-installed hook still stops git, and pre-push hands it the refs on stdin', (t) => {
  const work = makeRepo(t)
  ok(work, 'switch', '-q', '-c', '12-thing')
  // No shebang: sh runs it, as it ran it behind the former shell hooks.
  writeFileSync(join(work, '.git/hooks/pre-commit'), 'exit 3\n', { mode: 0o755 })
  assert.equal(commit(work, 'refused locally').status, 1)
  localHook(work, 'pre-commit', 'exit 0')
  commit(work, 'one')
  localHook(work, 'pre-push', 'cat > "$(git rev-parse --show-toplevel)/refs.log"; exit 4')
  assert.notEqual(git(work, 'push', '-q', 'origin', '12-thing').status, 0)
  const refs = readFileSync(join(work, 'refs.log'), 'utf8')
  assert.match(refs, /^refs\/heads\/12-thing [0-9a-f]{40} refs\/heads\/12-thing 0{40}\n$/)
})

test('the tracked hooks hold no shell logic: each is a one-line shim onto scripts/git/hooks', () => {
  const hooks = join(REPOSITORY_ROOT, '.githooks/')
  for (const name of readdirSync(hooks)) {
    const lines = readFileSync(join(hooks, name), 'utf8').trimEnd().split('\n')
    assert.equal(lines[0], '#!/bin/sh', name)
    assert.equal(lines.length, 2, `${name} is more than a shim`)
    const script = /^exec node (scripts\/git\/hooks\/[a-z-]+\.ts) .*"\$@"$/.exec(lines[1] ?? '')
    assert.ok(script?.[1], `${name} does not run a scripts/git/hooks script`)
    assert.ok(existsSync(join(REPOSITORY_ROOT, script[1])), `${script[1]} is missing`)
  }
})
