import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { repositoryFiles } from '../git/repository-files.ts'
import {
  changedTypeErrors,
  excludes,
  parseProject,
  projectProgram,
  readsDist,
  tsProjects,
  typeErrors,
} from './ts-projects.ts'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

const refuse = () => assert.fail('no owner reads dist/: nothing to build')
const project = (name: string) => parseProject(resolve(REPOSITORY_ROOT, name))

// A browser proof handed `page.evaluate` a `string[]` where its callback takes a
// `[string, string]`; `check:changed` let it through, and CI's `check:tools-types` refused it.
const proof = (names: string) => `import type { Page } from 'playwright';
export async function pair(page: Page, names: ${names}): Promise<string> {
  return page.evaluate(([a, b]: [string, string]) => a + b, names);
}
`

function errorsOf(names: string): string[] {
  const file = resolve(REPOSITORY_ROOT, 'tests/gpu/renders/pair.gpu.ts')
  const tools = project('tsconfig.tools.json')
  return typeErrors(projectProgram(tools, [file], new Map([[file, proof(names)]])), REPOSITORY_ROOT)
}

test('the changed-files gate refuses a type error in a changed GPU proof', () => {
  const errors = errorsOf('string[]')
  assert.equal(errors.length, 1, errors.join('\n'))
  assert.match(
    errors[0]!,
    /^tests\/gpu\/renders\/pair\.gpu\.ts\(3,.*'string\[\]' is not assignable to type '\[string, string\]'/s,
  )
  assert.deepEqual(errorsOf('[string, string]'), [], 'the same proof, typed right, passes')
})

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
  assert.deepEqual(tsProjects(['a/tsconfig.json', 'tsconfig.core.json', 'x.json']), [
    'a/tsconfig.json',
    'tsconfig.core.json',
  ])
})

/** What `changedTypeErrors` answers on `projects`, read in a process of its own whose `typescript`
 *  records the heap in use, after a collection, as each program starts there (`programs`). */
function checkedApart(root: string, projects: string[], sources: string[]) {
  const measured = `import ts from '${import.meta.resolve('typescript')}'
export default { ...ts, createProgram: (...options) => {
  globalThis.gc(); globalThis.programs.push(process.memoryUsage().heapUsed)
  return ts.createProgram(...options) } }`
  const hooks = `import { registerHooks } from 'node:module'
globalThis.programs = []
registerHooks({ resolve: (specifier, context, next) => specifier === 'typescript'
  ? { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(measured)}), shortCircuit: true }
  : next(specifier, context) })`
  const run = `import { changedTypeErrors } from '${import.meta.resolve('./ts-projects.ts')}'
const errors = changedTypeErrors(${JSON.stringify(root)}, ${JSON.stringify(projects)}, ${JSON.stringify(sources)}, () => {})
console.log(JSON.stringify({ errors, programs: globalThis.programs }))`
  const child = spawnSync(
    process.execPath,
    [
      '--expose-gc',
      '--import',
      `data:text/javascript,${encodeURIComponent(hooks)}`,
      '--input-type=module',
      '-e',
      run,
    ],
    { encoding: 'utf8' },
  )
  assert.equal(child.status, 0, child.stderr)
  return JSON.parse(child.stdout.trim().split('\n').at(-1)!) as {
    errors: string[]
    programs: number[]
  }
}

test('the gate builds no program of its own: each project is checked apart, so its heap does not grow with them', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ts-projects-')))
  try {
    const names = ['a', 'b', 'c']
    for (const name of names) {
      const lines = Array.from(
        { length: 2_000 },
        (_, i) => `export const ${name}${i} = { n: ${i} }`,
      )
      if (name === 'c') lines.push("export const wrong: number = 'text'")
      writeFileSync(join(root, `${name}.ts`), lines.join('\n'))
      writeFileSync(
        join(root, `tsconfig.${name}.json`),
        JSON.stringify({ compilerOptions: { types: [], noEmit: true }, files: [`${name}.ts`] }),
      )
    }
    const { errors, programs } = checkedApart(
      root,
      names.map((name) => `tsconfig.${name}.json`),
      names.map((name) => `${name}.ts`),
    )
    assert.deepEqual(programs, [], "programs built in the gate's process")
    assert.equal(errors.length, 1, errors.join('\n'))
    assert.match(
      errors[0]!,
      /^c\.ts\(2001,14\): error TS2322: Type 'string' is not assignable to type 'number'\.$/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
