import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { repositoryFiles } from '../git/repository-files.ts'
import { changedTypeErrors, excludes, parseProject, readsDist, tsProjects } from './ts-projects.ts'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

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
 *  (name to the files it lists), at its real path, as `tsc` prints it. */
function workspace(files: Record<string, string>, projects: Record<string, string[]>): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ts-projects-')))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text)
  const options = {
    strict: true,
    types: [],
    noEmit: true,
    module: 'nodenext',
    allowImportingTsExtensions: true,
  }
  for (const [name, listed] of Object.entries(projects))
    writeFileSync(
      join(root, `tsconfig.${name}.json`),
      JSON.stringify({ compilerOptions: options, files: listed }),
    )
  return root
}

/** What a `tsc` answers instead of running: its status and what it printed. */
type Answer = { status: number | null; stdout: string; stderr: string }

/** What `changedTypeErrors` answers on the projects of `root` for `sources`, run in a process of
 *  its own that counts the programs TypeScript builds there (`programs`) and records each `tsc` it
 *  starts: its project's file name and the arguments after `--pretty false` (`tsc`). Given
 *  `answer`, every `tsc` answers it instead of running. */
function gate(root: string, sources: string[], answer?: Answer) {
  const projects = readdirSync(root).filter((file) => file.startsWith('tsconfig.'))
  const typescript = `import ts from '${import.meta.resolve('typescript')}'
export default { ...ts, createProgram: (...options) => {
  globalThis.programs++
  return ts.createProgram(...options) } }`
  const childProcess = `import * as child from 'child_process'
export * from 'child_process'
export const spawnSync = (command, args, options) => {
  if (!args?.[0]?.endsWith('tsc.js')) return child.spawnSync(command, args, options)
  globalThis.tsc.push([args[2].split('/').pop(), ...args.slice(5)])
  return ${JSON.stringify(answer ?? null)} ?? child.spawnSync(command, args, options) }`
  const url = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
  const hooks = `import { registerHooks } from 'node:module'
globalThis.programs = 0
globalThis.tsc = []
const replaced = { typescript: ${JSON.stringify(url(typescript))}, 'node:child_process': ${JSON.stringify(url(childProcess))} }
registerHooks({ resolve: (specifier, context, next) => replaced[specifier]
  ? { url: replaced[specifier], shortCircuit: true }
  : next(specifier, context) })`
  const run = `import { changedTypeErrors } from '${import.meta.resolve('./ts-projects.ts')}'
const errors = changedTypeErrors(${JSON.stringify(root)}, ${JSON.stringify(projects)}, ${JSON.stringify(sources)}, () => {})
console.log(JSON.stringify({ errors, programs: globalThis.programs, tsc: globalThis.tsc }))`
  const child = spawnSync(
    process.execPath,
    ['--import', url(hooks), '--input-type=module', '-e', run],
    { encoding: 'utf8' },
  )
  assert.equal(child.status, 0, child.stderr)
  return JSON.parse(child.stdout.trim().split('\n').at(-1)!) as {
    errors: string[]
    programs: number
    tsc: string[][]
  }
}

/** `body` on a `workspace`, removed after. */
function inWorkspace(
  files: Record<string, string>,
  projects: Record<string, string[]>,
  body: (root: string) => void,
) {
  const root = workspace(files, projects)
  try {
    body(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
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

test('a file no project lists, reached by an import, is checked by the project that reaches it, a syntax error included', () => {
  inWorkspace(...reachedOnly('export const x = 1\n'), (root) =>
    assert.deepEqual(gate(root, ['x.ts']).errors, []),
  )
  inWorkspace(...reachedOnly("export const x: number = 'text'\n"), (root) => {
    const { errors } = gate(root, ['x.ts'])
    assert.equal(errors.length, 1, errors.join('\n'))
    assert.match(errors[0]!, /^x\.ts\(1,14\): error TS2322: /)
  })
  inWorkspace(...reachedOnly('export const broken = (\n'), (root) => {
    const { errors } = gate(root, ['x.ts'])
    assert.ok(errors.length > 0, 'a syntax error is said')
    for (const error of errors) assert.match(error, /^x\.ts\(\d+,\d+\): error TS\d+: /)
  })
})

test('a project that lists a changed file is read and checked by one tsc; only the others are listed apart', () => {
  inWorkspace(...reachedOnly('export const x = 1\n'), (root) => {
    const { tsc } = gate(root, ['a.ts', 'x.ts'])
    assert.deepEqual(tsc, [
      ['tsconfig.b.json', '--listFilesOnly'],
      ['tsconfig.a.json', '--noEmit', '--listFiles'],
    ])
  })
  inWorkspace(...reachedOnly('export const x = 1\n'), (root) =>
    assert.deepEqual(gate(root, ['x.ts']).tsc, [
      ['tsconfig.a.json', '--listFilesOnly'],
      ['tsconfig.b.json', '--listFilesOnly'],
      ['tsconfig.a.json', '--noEmit', '--listFiles'],
    ]),
  )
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

test('the changed-files gate refuses a type error in a changed GPU proof, its message whole', () => {
  inWorkspace({ 'pair.ts': proof('string[]') }, { tools: ['pair.ts'] }, (root) => {
    const { errors } = gate(root, ['pair.ts'])
    assert.equal(errors.length, 1, errors.join('\n---\n'))
    assert.match(
      errors[0]!,
      /^pair\.ts\(5,\d+\): error TS2345: .*'string\[\]'.*'\[string, string\]'.*\n\s+\S/s,
    )
  })
  inWorkspace({ 'pair.ts': proof('[string, string]') }, { tools: ['pair.ts'] }, (root) =>
    assert.deepEqual(gate(root, ['pair.ts']).errors, [], 'the same proof, typed right, passes'),
  )
})

test('no program is built in the gate’s process: tsc builds each project’s, in its own', () => {
  const files = { 'a.ts': 'export const a = 1\n', 'b.ts': "export const b: number = 'text'\n" }
  inWorkspace(files, { a: ['a.ts'], b: ['b.ts'] }, (root) => {
    const { errors, programs } = gate(root, ['a.ts', 'b.ts'])
    assert.equal(programs, 0, 'programs built in the gate’s process')
    assert.equal(errors.length, 1, errors.join('\n'))
    assert.match(errors[0]!, /^b\.ts\(1,14\): error TS2322: /)
  })
})

test('a tsc that ends without naming an error is a fault, never a clean project', () => {
  const silent = { status: 1, stdout: '', stderr: 'tsc.js: cannot find module' }
  inWorkspace(...reachedOnly('export const x = 1\n'), (root) => {
    const listed = gate(root, ['a.ts'], silent).errors.join('\n')
    assert.match(listed, /tsconfig\.a\.json: tsc --noEmit --listFiles ended with status 1 /)
    assert.match(listed, /cannot find module/)
    const reached = gate(root, ['x.ts'], silent).errors.join('\n')
    assert.match(reached, /tsconfig\.a\.json: tsc --listFilesOnly ended with status 1 /)
    assert.match(reached, /tsconfig\.b\.json: tsc --listFilesOnly ended with status 1 /)
  })
  inWorkspace(...reachedOnly('export const x = 1\n'), (root) =>
    assert.match(
      gate(root, ['a.ts'], { status: 7, stdout: '', stderr: 'crashed' }).errors.join('\n'),
      /tsconfig\.a\.json: tsc --noEmit --listFiles ended with status 7 [\s\S]*crashed/,
    ),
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
