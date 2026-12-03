// The engine a run measures: a commit exported out of git into a folder not made yet, its archive
// left nowhere, its extraction failed or not, the export named by the commit it holds; a run's
// commit exported for it alone, its bench scenes reading the checkout's models, removed when its
// process ends, a failure included; `--dirty` refused with a commit, a word that names neither
// refused by name, a directory a checkout as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import {
  REPOSITORY_ROOT,
  filesUnder,
  isTestModule,
  underFolder,
} from '../../../scripts/git/repository-files.ts'
import { moduleReferences } from '../../../scripts/check/import-facts.ts'
import { git } from '../../../scripts/git/git-paths.ts'
import { benchEngine, commitEngine, engineRoot, exportCommit, sweepExports } from './engineRoot.ts'

/** The commit the tests export, read once: other sessions may commit in this checkout meanwhile. */
const HEAD = git(REPOSITORY_ROOT, 'rev-parse', 'HEAD')

test("a commit's paths are exported into a folder not made yet, the archive written beside it left nowhere", () => {
  const scratch = mkdtempSync(join(tmpdir(), 'engine-export-'))
  try {
    // As a play asks it: under a folder of its own stamp, which nothing has made. One small file.
    const into = join(scratch, 'stamp', 'engine')
    exportCommit(HEAD, ['LICENSE'], into)
    assert.ok(existsSync(join(into, 'LICENSE')))
    assert.ok(!existsSync(`${into}.tar`))
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})

test('an export whose extraction fails leaves no archive behind', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'engine-export-'))
  try {
    // A folder full where the file is extracted: the extraction fails on it.
    const into = join(scratch, 'engine')
    mkdirSync(join(into, 'LICENSE', 'held'), { recursive: true })
    assert.throws(() => exportCommit(HEAD, ['LICENSE'], into))
    assert.ok(!existsSync(`${into}.tar`))
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})

test("a commit's engine is exported with the bench's kit, named by its commit, and read as a checkout", () => {
  const scratch = mkdtempSync(join(tmpdir(), 'engine-export-'))
  try {
    // As a play asks it: under a folder of its own stamp, which nothing has made.
    const into = join(scratch, 'stamp', 'engine')
    const engine = commitEngine(HEAD, into)
    assert.deepEqual([engine.root, engine.commit, engine.dirty], [into, HEAD, []])
    assert.ok(existsSync(join(into, 'packages', 'sdk-browser', 'src', 'index.ts')))
    assert.ok(existsSync(join(into, 'bench', 'kit', 'index.ts')))
    assert.ok(!existsSync(`${into}.tar`))
    // Every file the engine's sources name by a relative path outside its packages — the package's
    // manifest, which the engine reads its version in — is in the export, or the engine fails to load.
    const packages = join(into, 'packages')
    const missing = filesUnder(packages, (_path, name) => name === 'target')
      .filter((path) => /\.m?ts$/.test(path) && !path.endsWith('.d.ts') && !isTestModule(path))
      .flatMap((path) =>
        moduleReferences(path, readFileSync(path, 'utf8')).flatMap(({ specifier }) => {
          if (!specifier?.startsWith('.')) return []
          const target = resolve(dirname(path), specifier)
          if (target.startsWith(packages) || existsSync(target)) return []
          return [`${underFolder(into, path)}: ${specifier}`]
        }),
      )
    assert.deepEqual(missing, [])
    // A play reads the export as a checkout: named by the commit it holds — out of any repository
    // here —, never dirty.
    assert.deepEqual(engineRoot(into, false), engine)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})

/** A process that resolves `--engine <HEAD>` as a run does, says the engine, then runs `tail`. */
function runWith(tail: string) {
  const module = pathToFileURL(join(import.meta.dirname, 'engineRoot.ts')).href
  const code = `import { benchEngine } from ${JSON.stringify(module)}
import { existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
const engine = benchEngine('${HEAD}', { dirty: false, dirtyOk: false })
const models = join(engine.root, 'tests', 'fixtures', 'scenes')
const laws = existsSync(join(engine.root, 'bench', 'dawn', 'laws', 'world.ts'))
const linked = lstatSync(models).isSymbolicLink()
console.log(JSON.stringify({ ...engine, pid: process.pid, linked, laws }))
${tail}`
  const ran = spawnSync(process.execPath, ['--input-type=module', '-e', code], {
    cwd: REPOSITORY_ROOT,
    encoding: 'utf8',
  })
  return { status: ran.status, said: JSON.parse(ran.stdout.split('\n')[0]) }
}

test('a run’s commit is exported for it alone, its scenes reading the checkout’s models, and removed when it ends, a failure included', () => {
  for (const [tail, status] of [
    ['', 0],
    ["throw new Error('a play that fails')", 1],
  ] as const) {
    const { status: ended, said } = runWith(tail)
    assert.equal(ended, status)
    assert.equal(dirname(said.root), join(REPOSITORY_ROOT, '.mesure', 'engine'))
    assert.equal(basename(said.root), `${said.pid}-${HEAD}`, 'a folder of the run’s process')
    assert.deepEqual([said.commit, said.linked, said.laws], [HEAD, true, true])
    assert.ok(!existsSync(said.root), 'removed when its process ended')
    assert.ok(existsSync(join(REPOSITORY_ROOT, 'tests', 'fixtures', 'scenes')), 'the link alone')
  }
})

test('--dirty is refused with a commit, a word naming neither refused by name, a directory a checkout', () => {
  const clean = { dirty: false, dirtyOk: false }
  assert.throws(() => benchEngine('HEAD', { ...clean, dirty: true }), {
    message: /^BENCH_ENGINE: --dirty is a checkout's, not the commit HEAD's$/,
  })
  assert.throws(() => benchEngine('no such engine', clean), {
    message: /^BENCH_ENGINE: --engine no such engine: no checkout nor commit$/,
  })
  // The checkout this test runs in, as it stands: other files may be written in it meanwhile.
  const own = benchEngine(REPOSITORY_ROOT, { ...clean, dirtyOk: true })
  assert.equal(own.root, REPOSITORY_ROOT)
  assert.match(own.commit, /^[0-9a-f]{40}$/)
})

test('the exports of runs that are gone are swept, folders and archives; a live run’s are kept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'engine-sweep-'))
  try {
    for (const name of ['111-HEAD-2', '222-c0ffee', 'notes'])
      mkdirSync(join(dir, name, 'packages'), { recursive: true })
    writeFileSync(join(dir, '111-HEAD-2.tar'), 'half an archive')
    const swept = sweepExports(dir, (pid) => pid === 222)
    assert.deepEqual(swept.sort(), ['111-HEAD-2', '111-HEAD-2.tar'])
    assert.deepEqual(readdirSync(dir).sort(), ['222-c0ffee', 'notes'])
    assert.deepEqual(sweepExports(join(dir, 'none')), [], 'no folder, nothing to sweep')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
