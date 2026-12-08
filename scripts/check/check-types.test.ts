import test from 'node:test'
import assert from 'node:assert/strict'
import { PROJECT_MEMORY_CEILING, projectFaults, readCheck } from './check-types.ts'
import { inTscProcess } from './tsc-process.fixture.ts'

/** What `tsc --noEmit --pretty false --extendedDiagnostics` prints: `errors`, then its figures. */
const printed = (memoryKb: number, errors = '') => `${errors}Files:                        13335
Lines of TypeScript:        1355845
Memory used:               ${memoryKb}K
Total time:                  58.85s
`

test('the tools program as one project, 3.56 GiB, is over the ceiling; its parts are under it', () => {
  // `tsc --extendedDiagnostics` on `tsconfig.tools.json` before its split, then on each part.
  const [whole, ...parts] = [3_817_705, 2_676_105, 2_453_338, 2_376_574]
  assert.match(
    projectFaults('tsconfig.tools.json', printed(whole!), true).join(),
    /tsconfig\.tools\.json: its program takes 3\.56 GiB, over the 3\.00 GiB ceiling/,
  )
  for (const part of parts) assert.deepEqual(projectFaults('part.json', printed(part), true), [])
  assert.ok(PROJECT_MEMORY_CEILING < 4 * 2 ** 30, 'under the heap of a tsc process')
})

test('errors are said before the figures, and a check that never says its memory is refused', () => {
  const error = "a.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.\n"
  assert.deepEqual(readCheck(printed(1000, error)), { errors: error.trim(), memory: 1_000_000 })
  assert.deepEqual(projectFaults('p.json', printed(1000, error), false), [error.trim()])
  assert.match(
    projectFaults('p.json', "error TS5083: Cannot read file 'p.json'.\n", false).join('\n'),
    /error TS5083[\s\S]*p\.json: tsc said no memory used/,
  )
})

test('a project whose tsc is killed is a fault of its own, and the next projects are checked', () => {
  const { result, tsc } = inTscProcess(
    `import { checkTypes } from '${import.meta.resolve('./check-types.ts')}'
globalThis.result = ['tsconfig.core.json', 'tsconfig.browser.json'].map(checkTypes)`,
    {
      status: null,
      signal: 'SIGABRT',
      stdout: '',
      stderr: 'FATAL ERROR: JavaScript heap out of memory',
    },
  )
  assert.deepEqual(
    tsc.map(([project]) => project),
    ['tsconfig.core.json', 'tsconfig.browser.json'],
    'every project is checked',
  )
  for (const faults of result as string[][])
    assert.match(
      faults.join('\n'),
      /tsc --noEmit --extendedDiagnostics failed \(SIGABRT\)[\s\S]*heap out of memory/,
    )
})
