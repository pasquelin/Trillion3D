import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { repositoryFiles } from '../git/repository-files.ts'
import { changedTypeErrors, excludes, parseProject, readsDist, tsProjects } from './ts-projects.ts'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { inTscProcess, type Answer } from './tsc-process.fixture.ts'
import { plantedTree } from '../build/plantedPackage.fixture.ts'

const refuse = () => assert.fail('no owner reads dist/: nothing to build')
const project = (name: string) => parseProject(resolve(REPOSITORY_ROOT, name))

test('a changed TypeScript file no project type-checks is an error, not a skip', () => {
  assert.deepEqual(changedTypeErrors(REPOSITORY_ROOT, [], [], refuse), [])
  assert.match(
    changedTypeErrors(REPOSITORY_ROOT, [], ['tests/gpu/renders/pair.gpu.ts'], refuse).join(),
    /pair\.gpu\.ts: no tsconfig project type-checks it/,
  )
  const tools = project('tsconfig.tools.json')
  assert.ok(excludes(tools, resolve(REPOSITORY_ROOT, 'tests/fixtures/public/publicTypesOnly.ts')))
  assert.ok(excludes(tools, resolve(REPOSITORY_ROOT, 'tests/fixtures/public/publicNode.mts')))
  assert.ok(!excludes(tools, resolve(REPOSITORY_ROOT, 'tests/gpu/renders/pair.gpu.ts')))
  const build = project('tsconfig.json')
  assert.ok(
    !excludes(build, resolve(REPOSITORY_ROOT, 'bench/runner/x.test.ts')),
    'outside its include',
  )
  const fixture = resolve(REPOSITORY_ROOT, 'packages/sdk-browser/src/x.fixture.ts')
  assert.ok(!excludes(build, fixture), 'an emitting project excludes from its output only')
})

test('the tools read trillion3d from dist/, so their check builds first', () => {
  assert.ok(readsDist(project('tsconfig.tools.json')))
  assert.ok(!readsDist(project('tsconfig.core.json')), 'the SDK sources need no build')
})

test('the projects are the tracked tsconfig files', () => {
  const projects = tsProjects(repositoryFiles(REPOSITORY_ROOT) ?? [])
  assert.ok(projects.includes('tsconfig.tools.json'), projects.join())
  assert.ok(projects.includes('tsconfig.browser.json'), projects.join())
  // The browser SDK's tests are checked by projects of two dotted parts: missed, every changed
  // test of the engine went unchecked by `check:changed`.
  assert.ok(projects.includes('tsconfig.tests.browser.json'), projects.join())
  assert.ok(projects.includes('tsconfig.tests.browser-systems.json'), projects.join())
  assert.deepEqual(
    tsProjects([
      'a/tsconfig.json',
      'tsconfig.core.json',
      'tsconfig.tests.browser-systems.json',
      'x.json',
      'tsconfig.json.bak',
    ]),
    ['a/tsconfig.json', 'tsconfig.core.json', 'tsconfig.tests.browser-systems.json'],
  )
})

/** A folder holding `files` (name to text) and a `tsconfig.<name>.json` for each of `projects`
 *  (name to the files it lists), removed after the test `t`: its real path, as `tsc` prints it. */
function workspace(
  t: TestContext,
  files: Record<string, string>,
  projects: Record<string, string[]>,
): string {
  const options = {
    strict: true,
    types: [],
    noEmit: true,
    module: 'nodenext',
    allowImportingTsExtensions: true,
  }
  const configs = Object.entries(projects).map(
    ([name, listed]) =>
      [
        `tsconfig.${name}.json`,
        JSON.stringify({ compilerOptions: options, files: listed }),
      ] as const,
  )
  return plantedTree(t, 'ts-projects-', { ...files, ...Object.fromEntries(configs) })
}

/** What `changedTypeErrors` answers on the projects of `root` for `sources`, in a process of its
 *  own (`inTscProcess`): with the programs built there and each `tsc` started. */
function gate(root: string, sources: string[], answer?: Answer) {
  const projects = readdirSync(root).filter((file) => file.startsWith('tsconfig.'))
  const { result, programs, tsc } = inTscProcess(
    `import { changedTypeErrors } from '${import.meta.resolve('./ts-projects.ts')}'
globalThis.result = changedTypeErrors(${JSON.stringify(root)}, ${JSON.stringify(projects)}, ${JSON.stringify(sources)}, () => {})`,
    answer,
  )
  return { errors: result as string[], programs, tsc }
}

/** A project `a` listing `a.ts`, which imports `x.ts` no project lists; `b` lists `b.ts` alone. */
const reachedOnly = (x: string): [Record<string, string>, Record<string, string[]>] => [
  {
    'a.ts': "import { x } from './x.ts'\nexport const a = x\n",
    'b.ts': 'export const b = 1\n',
    'x.ts': x,
  },
  { a: ['a.ts'], b: ['b.ts'] },
]

test('a file no project lists, reached by an import, is checked by the project that reaches it, a syntax error included', (t) => {
  const clean = workspace(t, ...reachedOnly('export const x = 1\n'))
  assert.deepEqual(gate(clean, ['x.ts']).errors, [])
  const mistyped = gate(workspace(t, ...reachedOnly("export const x: number = 'text'\n")), ['x.ts'])
  assert.equal(mistyped.errors.length, 1, mistyped.errors.join('\n'))
  assert.match(mistyped.errors[0]!, /^x\.ts\(1,14\): error TS2322: /)
  const { errors } = gate(workspace(t, ...reachedOnly('export const broken = (\n')), ['x.ts'])
  assert.ok(errors.length > 0, 'a syntax error is said')
  for (const error of errors) assert.match(error, /^x\.ts\(\d+,\d+\): error TS\d+: /)
})

test('a project that lists a changed file is read and checked by one tsc; only the others are listed apart', (t) => {
  const root = workspace(t, ...reachedOnly('export const x = 1\n'))
  assert.deepEqual(gate(root, ['a.ts', 'x.ts']).tsc, [
    ['tsconfig.b.json', '--listFilesOnly'],
    ['tsconfig.a.json', '--noEmit', '--listFiles'],
  ])
  assert.deepEqual(gate(root, ['x.ts']).tsc, [
    ['tsconfig.a.json', '--listFilesOnly'],
    ['tsconfig.b.json', '--listFilesOnly'],
    ['tsconfig.a.json', '--noEmit', '--listFiles'],
  ])
})

// A browser proof handed `page.evaluate` a `string[]` where its callback takes a
// `[string, string]`; `check:changed` let it through, and CI's `check:tools-types` refused it.
const proof = (names: string) => `type Page = {
  evaluate<A>(callback: (argument: A) => string, argument: A): Promise<string>
}
export async function pair(page: Page, names: ${names}): Promise<string> {
  return page.evaluate(([a, b]: [string, string]) => a + b, names)
}
`

test('the changed-files gate refuses a type error in a changed GPU proof, its message whole', (t) => {
  const pair = (names: string) =>
    gate(workspace(t, { 'pair.ts': proof(names) }, { tools: ['pair.ts'] }), ['pair.ts']).errors
  const errors = pair('string[]')
  assert.equal(errors.length, 1, errors.join('\n---\n'))
  assert.match(
    errors[0]!,
    /^pair\.ts\(5,\d+\): error TS2345: .*'string\[\]'.*'\[string, string\]'.*\n\s+\S/s,
  )
  assert.deepEqual(pair('[string, string]'), [], 'the same proof, typed right, passes')
})

test('no program is built in the gate’s process: tsc builds each project’s, in its own', (t) => {
  const files = { 'a.ts': 'export const a = 1\n', 'b.ts': "export const b: number = 'text'\n" }
  const root = workspace(t, files, { a: ['a.ts'], b: ['b.ts'] })
  const { errors, programs } = gate(root, ['a.ts', 'b.ts'])
  assert.equal(programs, 0, 'programs built in the gate’s process')
  assert.equal(errors.length, 1, errors.join('\n'))
  assert.match(errors[0]!, /^b\.ts\(1,14\): error TS2322: /)
})

test('a tsc that ends without naming an error is a fault, never a clean project', (t) => {
  const silent = { status: 1, stdout: '', stderr: 'tsc.js: cannot find module' }
  const root = workspace(t, ...reachedOnly('export const x = 1\n'))
  const listed = gate(root, ['a.ts'], silent).errors.join('\n')
  assert.match(listed, /tsconfig\.a\.json: tsc --noEmit --listFiles ended with status 1 /)
  assert.match(listed, /cannot find module/)
  const reached = gate(root, ['x.ts'], silent).errors.join('\n')
  assert.match(reached, /tsconfig\.a\.json: tsc --listFilesOnly ended with status 1 /)
  assert.match(reached, /tsconfig\.b\.json: tsc --listFilesOnly ended with status 1 /)
  assert.match(
    gate(root, ['a.ts'], { status: 7, stdout: '', stderr: 'crashed' }).errors.join('\n'),
    /tsconfig\.a\.json: tsc --noEmit --listFiles ended with status 7 [\s\S]*crashed/,
  )
})

test('the two projects of the browser SDK’s tests hold every one of them, each once', () => {
  // `tsconfig.tests.browser-systems.json` includes thirteen folders, `tsconfig.tests.browser.json`
  // excludes the same thirteen: a folder written on one side alone drops its tests or checks them
  // twice.
  const tests = (repositoryFiles(REPOSITORY_ROOT) ?? [])
    .filter((file) => /^packages\/sdk-browser\/.*\.test\.ts$/.test(file))
    .map((file) => resolve(REPOSITORY_ROOT, file))
  const [rest, systems] = [
    'tsconfig.tests.browser.json',
    'tsconfig.tests.browser-systems.json',
  ].map((name) => new Set(project(name).fileNames))
  assert.deepEqual(
    tests.filter((file) => !rest!.has(file) && !systems!.has(file)),
    [],
    'tests no project checks',
  )
  assert.deepEqual(
    tests.filter((file) => rest!.has(file) && systems!.has(file)),
    [],
    'tests both projects check',
  )
  assert.equal(rest!.size + systems!.size, tests.length, 'files of theirs that are no test')
})

/** A `tsc` killed out of memory: no status, the signal that ended it. */
const killed = {
  status: null,
  signal: 'SIGABRT',
  stdout: '',
  stderr: 'FATAL ERROR: JavaScript heap out of memory',
} as const

test('a tsc killed by a signal throws naming it, with what it printed', () => {
  const { result } = inTscProcess(
    `import { tsc } from '${import.meta.resolve('./ts-projects.ts')}'
try { tsc(${JSON.stringify(REPOSITORY_ROOT)}, ${JSON.stringify(resolve(REPOSITORY_ROOT, 'tsconfig.core.json'))}, ['--noEmit']) }
catch (error) { globalThis.result = error.message }`,
    killed,
  )
  assert.match(String(result), /^tsconfig\.core\.json: tsc --noEmit failed \(SIGABRT\)/)
  assert.match(String(result), /heap out of memory/)
})

test('a tsc that lists no file says why: its own words on its output, not only its errors', (t) => {
  // `tsc` writes its diagnostics on its output: an `include` that matches nothing is said there.
  const empty = {
    status: 1,
    stdout: "error TS18003: No inputs were found in config file 'tsconfig.b.json'.\n",
    stderr: '',
  }
  assert.match(
    gate(workspace(t, ...reachedOnly('export const x = 1\n')), ['x.ts'], empty).errors.join('\n'),
    /tsconfig\.b\.json: tsc --listFilesOnly ended with status 1 [^\n]*\n?.*No inputs were found/,
  )
})
