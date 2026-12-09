// An engine's sources as the compiler's hash reads them (`compiler.ts`), on a repository of the
// test's own, two commits deep, git kept from the folders above it (`GIT_CEILING_DIRECTORIES`): a
// repository's root read as its files stand, its physics engine's commit the one its tree pins; a
// folder inside a repository, or out of any, read in the repository at the engine's commit; with no
// commit, nothing read.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { engineSources } from './compiler.ts'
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
