import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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

// A throwaway repository with the tracked hooks active, a bare remote, and a local
// (tool-installed) hook that logs its calls — the situation of every developer checkout.
function makeRepo() {
  const root = mkdtempSync(join(tmpdir(), 'workflow-gates-'))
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

test('pre-commit: only a branch named <issue>-<short-name> takes commits, even before its first commit', () => {
  const work = makeRepo()
  assert.match(commit(work, 'first on develop').stderr, /branch named <issue>-<short-name>/)
  ok(work, 'switch', '-q', '-c', '1abc-not-an-issue')
  assert.equal(commit(work, 'digits then letters').status, 1)
  ok(work, 'switch', '-q', '-c', '12-thing')
  assert.equal(commit(work, 'accepted').status, 0)
  ok(work, 'checkout', '-q', '--detach')
  assert.equal(commit(work, 'detached is allowed').status, 0)
})

test('pre-push: develop and main refuse a push, other branches accept it', () => {
  const work = makeRepo()
  ok(work, 'switch', '-q', '-c', '12-thing')
  commit(work, 'one')
  assert.equal(git(work, 'push', '-q', '-u', 'origin', '12-thing').status, 0)
  assert.match(git(work, 'push', '-q', 'origin', '12-thing:develop').stderr, /no push to 'develop'/)
  assert.match(git(work, 'push', '-q', 'origin', '12-thing:main').stderr, /no push to 'main'/)
})

test('the gates of the checkout hold a commit and a push: format-staged, then check:changed', () => {
  const work = makeRepo()
  ok(work, 'switch', '-q', '-c', '12-thing')
  const gate = (name: string, body: string) => {
    execFileSync('mkdir', ['-p', dirname(join(work, 'scripts', name))])
    writeFileSync(join(work, 'scripts', name), body)
  }
  gate('lint/format-staged.ts', 'process.exit(2)\n')
  assert.match(commit(work, 'unformatted').stderr, /scripts\/lint\/format-staged\.ts failed/)
  gate('lint/format-staged.ts', '')
  assert.equal(commit(work, 'formatted').status, 0)
  // The push is checked against origin/develop, the base the CI's pull request merges into, by
  // every gate but the tests, which stay the CI's.
  gate(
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
  gate('check/check-changed.ts', '')
  assert.equal(git(work, 'push', '-q', 'origin', '12-thing').status, 0)
})

/** A format gate that writes each staged file upper-cased and stages it again, as the hook's runs
 *  `format-staged.ts`, by the index its git commands are handed. */
const UPPER_CASING = `import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
for (const file of git('diff', '--cached', '--name-only', '--diff-filter=ACMR').split('\\n')) {
  if (!file) continue
  writeFileSync(file, readFileSync(file, 'utf8').toUpperCase())
  git('add', '--', file)
}
`

test('pre-commit formats a commit by path in the index git hands it, its files staged before or not', () => {
  const work = makeRepo()
  ok(work, 'switch', '-q', '-c', '12-thing')
  commit(work, 'one')
  mkdirSync(join(work, 'scripts/lint'), { recursive: true })
  writeFileSync(join(work, 'scripts/lint/format-staged.ts'), UPPER_CASING)
  // The tracked files: the formatted ones neither staged older than their commit nor changed.
  const tracked = () => ok(work, 'status', '--short', '--untracked-files=no').stdout
  // Named by path alone: the commit's own index holds it, the real one does not.
  writeFileSync(join(work, 'path.txt'), 'by path\n')
  ok(work, 'add', '-N', '--', 'path.txt')
  ok(work, 'commit', '-q', '-m', 'by path', '--', 'path.txt')
  assert.equal(ok(work, 'show', 'HEAD:path.txt').stdout, 'BY PATH\n')
  assert.equal(tracked(), '', 'the real index holds the commit’s path.txt')
  // Staged before, then named by path: the real index is locked while the commit runs.
  writeFileSync(join(work, 'staged.txt'), 'staged before\n')
  ok(work, 'add', '--', 'staged.txt')
  ok(work, 'commit', '-q', '-m', 'staged before', '--', 'staged.txt')
  assert.equal(ok(work, 'show', 'HEAD:staged.txt').stdout, 'STAGED BEFORE\n')
  assert.equal(tracked(), '', 'and the commit’s staged.txt')
  // A file staged again by hand since a commit whose record its hook left (one that failed past
  // it, or a commit with no pre-commit) keeps its staging: its blob is not the one recorded.
  writeFileSync(join(work, 'path.txt'), 'kept\n')
  ok(work, 'add', '--', 'path.txt')
  writeFileSync(join(work, '.git/trillion3d-restaged'), `${'0'.repeat(40)}\tpath.txt\n`)
  ok(work, 'commit', '-q', '--no-verify', '--allow-empty', '-m', 'none', '--', 'staged.txt')
  assert.equal(ok(work, 'diff', '--cached', '--name-only').stdout, 'path.txt\n')
})

test('the tool-installed hook of the same name still runs behind core.hooksPath', () => {
  const work = makeRepo()
  ok(work, 'switch', '-q', '-c', '12-thing')
  commit(work, 'one')
  assert.equal(execFileSync('cat', [join(work, 'local.log')], { encoding: 'utf8' }), 'ran\n')
})

test('a failing tool-installed hook still stops git, and pre-push hands it the refs on stdin', () => {
  const work = makeRepo()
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
