// An engine's sources as the compiler's hash reads them (`compiler.ts`), on a repository of the
// test's own, two commits deep, git kept from the folders above it (`GIT_CEILING_DIRECTORIES`): a
// repository's root read as its files stand, its physics engine's commit the one its tree pins; a
// folder inside a repository, or out of any, read in the repository at the engine's commit; with no
// commit, nothing read. A compiler module that does not answer a flag it is asked is not served, by
// that flag.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { createHash } from 'node:crypto'
import { compilerOf, engineSources, nativeCompilerOf } from './compiler.ts'
import { git as gitIn } from '../../../scripts/git/git-paths.ts'

const FILE = 'packages/asset-compiler-rust/src/lib.rs'
const JOLT_PATH = 'packages/physics-jolt-wasm/JoltPhysics'
const JOLT = '0123456789abcdef0123456789abcdef01234567'

/** A repository of two commits under a folder of the test's own, its first and second commits and
 *  their `FILE`s, then the file changed past the second; and a folder beside it, out of any. */
function repository(t: TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'site-play-compiler-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const ceiling = process.env.GIT_CEILING_DIRECTORIES
  process.env.GIT_CEILING_DIRECTORIES = root
  t.after(() => {
    if (ceiling === undefined) delete process.env.GIT_CEILING_DIRECTORIES
    else process.env.GIT_CEILING_DIRECTORIES = ceiling
  })
  const repo = join(root, 'engine')
  const git = (...args: string[]) =>
    gitIn(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args)
  mkdirSync(join(repo, 'packages/asset-compiler-rust/src'), { recursive: true })
  git('init', '-q')
  const commit = (text: string) => {
    writeFileSync(join(repo, FILE), text)
    git('add', FILE)
    git('commit', '-q', '-m', text)
    return git('rev-parse', 'HEAD')
  }
  const first = commit('first')
  git('update-index', '--add', '--cacheinfo', `160000,${JOLT},${JOLT_PATH}`)
  const second = commit('second')
  writeFileSync(join(repo, FILE), 'changed')
  const outside = join(root, 'export')
  mkdirSync(outside)
  return { repo, first, second, outside }
}

const text = (blob: Buffer | null | undefined) => blob?.toString('utf8') ?? null

test('a repository’s own root is read as its files stand, its physics engine the commit it pins', (t) => {
  const { repo, first } = repository(t)
  const sources = engineSources(repo, first, repo)
  assert.equal(sources.where, repo)
  assert.deepEqual(sources.read([FILE, 'none.rs']).map(text), ['changed', null])
  assert.equal(sources.jolt, JOLT)
})

test('the physics library, a submodule, is read in its repository at the pinned commit', (t) => {
  const { repo, first, outside } = repository(t)
  const library = join(repo, 'packages/physics-jolt-wasm')
  const user = ['-c', 'user.name=t', '-c', 'user.email=t@t']
  mkdirSync(join(library, 'cook'), { recursive: true })
  gitIn(library, 'init', '-q')
  writeFileSync(join(library, 'cook/cook.cpp'), 'pinned')
  gitIn(library, 'add', 'cook/cook.cpp')
  gitIn(library, 'update-index', '--add', '--cacheinfo', `160000,${JOLT},JoltPhysics`)
  gitIn(library, ...user, 'commit', '-q', '-m', 'library')
  const pin = gitIn(library, 'rev-parse', 'HEAD')
  gitIn(repo, 'update-index', '--force-remove', JOLT_PATH)
  gitIn(repo, 'update-index', '--add', '--cacheinfo', `160000,${pin},packages/physics-jolt-wasm`)
  gitIn(repo, ...user, 'commit', '-q', '-m', 'third')
  const third = gitIn(repo, 'rev-parse', 'HEAD')
  writeFileSync(join(library, 'cook/cook.cpp'), 'edited')
  const cook = 'packages/physics-jolt-wasm/cook/cook.cpp'
  const exported = engineSources(outside, third, repo)
  assert.deepEqual(exported.read([cook, FILE, 'none.rs']).map(text), ['pinned', 'second', null])
  assert.equal(exported.jolt, JOLT)
  assert.equal(
    engineSources(repo, third, repo).jolt,
    JOLT,
    'Jolt not checked out: the pin of the pin',
  )
  assert.deepEqual(engineSources(outside, first, repo).read([cook]), [null])
  rmSync(library, { recursive: true })
  const missing = engineSources(outside, third, repo)
  assert.deepEqual(missing.read([cook, FILE]).map(text), [null, 'second'])
  assert.equal(missing.jolt, null, 'no library to read its pin in')
})

test('a folder that is no repository’s root is read in the repository at the engine’s commit', (t) => {
  const { repo, first, second, outside } = repository(t)
  const exported = engineSources(outside, first, repo)
  assert.deepEqual(exported.read([FILE, 'none.rs', FILE]).map(text), ['first', null, 'first'])
  const folder = 'packages/asset-compiler-rust'
  assert.deepEqual(
    exported.read([folder, FILE]).map(text),
    [null, 'first'],
    'a folder is no file, and what git says of it is passed over',
  )
  assert.deepEqual(
    exported.read(['a missing file.rs', FILE]).map(text),
    [null, 'first'],
    'a path git lacks is none, spaces in its name or not',
  )
  assert.equal(exported.jolt, null, 'the first commit pins no physics engine')
  const inside = join(repo, 'packages')
  const within = engineSources(inside, second, repo)
  assert.equal(within.where, `${repo} at ${second}`, 'never the repository above it, as it stands')
  assert.deepEqual(within.read([FILE]).map(text), ['second'])
  assert.equal(within.jolt, JOLT)
})

test('a folder git cannot read, with no commit, reads nothing and says so', (t) => {
  const { outside } = repository(t)
  const sources = engineSources(outside, null)
  assert.match(sources.where, /which git cannot read/)
  assert.deepEqual(sources.read([FILE]), [null])
  assert.equal(sources.jolt, null)
})

/**
 * A compiler module older than `--build-inputs`: `--version` writes its implementation hash, any
 * other flag ends it with exit code 2, writing nothing. From this source, through
 * `wat2wasm --enable-threads`:
 *
 * (module
 *   (import "env" "memory" (memory $memory 1 1 shared))
 *   (import "wasi_snapshot_preview1" "args_get" (func $args (param i32 i32) (result i32)))
 *   (import "wasi_snapshot_preview1" "fd_write" (func $write (param i32 i32 i32 i32) (result i32)))
 *   (import "wasi_snapshot_preview1" "proc_exit" (func $exit (param i32)))
 *   (export "memory" (memory $memory))
 *   (data (i32.const 1024) "{\"implementationHash\":\"d94e46e045077f65fb5a59420a2a266c280bb75718aaf0e88f7fdbea7cc3939d\"}\n")
 *   (func (export "_start")
 *     (drop (call $args (i32.const 0) (i32.const 256)))
 *     (if (i32.ne (i32.load8_u offset=2 (i32.load (i32.const 4))) (i32.const 118))
 *       (then (call $exit (i32.const 2))))
 *     (i32.store (i32.const 64) (i32.const 1024)) (i32.store (i32.const 68) (i32.const 90))
 *     (drop (call $write (i32.const 1) (i32.const 64) (i32.const 1) (i32.const 72)))))
 */
const WITHOUT_INPUTS = Buffer.from(
  'AGFzbQEAAAABFgRgAn9/AX9gBH9/f38Bf2ABfwBgAAACdwQDZW52Bm1lbW9yeQIDAQEWd2FzaV9zbmFwc2hvdF9wcmV2aWV3' +
    'MQhhcmdzX2dldAAAFndhc2lfc25hcHNob3RfcHJldmlldzEIZmRfd3JpdGUAARZ3YXNpX3NuYXBzaG90X3ByZXZpZXcxCXBy' +
    'b2NfZXhpdAACAwIBAwcTAgZtZW1vcnkCAAZfc3RhcnQAAwo+ATwAQQBBgAIQABpBBCgCAC0AAkH2AEcEQEECEAILQcAAQYAI' +
    'NgIAQcQAQdoANgIAQQFBwABBAUHIABABGgsLYQEAQYAIC1p7ImltcGxlbWVudGF0aW9uSGFzaCI6ImQ5NGU0NmUwNDUwNzdm' +
    'NjVmYjVhNTk0MjBhMmEyNjZjMjgwYmI3NTcxOGFhZjBlODhmN2ZkYmVhN2NjMzkzOWQifQo=',
  'base64',
)

test('a compiler module that does not answer a flag is not served, by that flag and its exit code', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'site-play-compiler-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'old.wasm')
  writeFileSync(file, WITHOUT_INPUTS)
  const sources = {
    where: dir,
    read: (paths: readonly string[]) => paths.map(() => null),
    jolt: JOLT,
  }
  const answer = await compilerOf('old.wasm', [{ from: 'an old build', file }], sources)
  assert.ok('withheld' in answer, 'never served')
  assert.match(
    answer.withheld,
    /an old build's: it cannot be read as a compiler \(it does not answer --build-inputs \(exit 2\)\)/,
  )
})

test('a native compiler slow to answer, as a new program on a busy machine is, is served', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'site-play-compiler-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const input = 'src/lib.rs'
  const hash = createHash('sha256')
    .update(input)
    .update(Buffer.of(0))
    .update('slow')
    .update(JOLT)
    .digest('hex')
  const file = join(dir, 'slow-compiler')
  writeFileSync(
    file,
    '#!/bin/sh\n' +
      `case "$1" in --version) sleep 6; echo '{"implementationHash":"${hash}"}' ;;\n` +
      `--build-inputs) echo '${input}' ;;\nesac\n`,
  )
  chmodSync(file, 0o755)
  const sources = {
    where: dir,
    read: (paths: readonly string[]) =>
      paths.map((path) =>
        path === posix.join('packages/asset-compiler-rust', input) ? Buffer.from('slow') : null,
      ),
    jolt: JOLT,
  }
  const answer = await nativeCompilerOf('slow', [{ from: 'a new build', file }], sources)
  assert.ok(!('withheld' in answer), 'withheld' in answer ? answer.withheld : '')
  assert.equal(answer.hash, hash)
})
