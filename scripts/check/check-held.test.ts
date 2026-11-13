import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { heldVerdict, heldWritesIn } from './check-held.ts'
import { parseProject, projectProgram } from './ts-projects.ts'

// Each module state a line names ending `// held` must be reported, with its kind, and no other:
// a binding, a record and a list a function writes an object to, a table it fills with one; never
// a number, a record `frameRecord` puts back nor a part it holds, a weak table, a table of numbers;
// a write through a local made of module state is a write to it.
const planted = `import { frameRecord } from './frame/frameRecord.ts'
let session: object | undefined // held binding
let count = 0
const record = { view: undefined as object | undefined } // held record
const kept = frameRecord({ view: undefined as object | undefined })
const part = { view: undefined as object | undefined }
export const parent = frameRecord({ colorAttachments: [part] })
const list: object[] = [] // held record
const table = new Map<string, object>() // held table
const weak = new WeakMap<object, object>()
const numbers = new Map<string, number>()
const aliased = { view: undefined as object | undefined } // held record
export function frame(made: object) {
  session = made
  count = 3
  record.view = made
  kept.view = made
  part.view = made
  list.push(made)
  table.set('a', made)
  weak.set(made, made)
  numbers.set('a', count)
  const through = count ? aliased : record
  through.view = made
}
`
const FILE = 'packages/sdk-browser/src/planted-held.ts'

/** What the check reports of `source`, planted among the engine's sources: `name kind`. */
function reported(source: string) {
  const file = resolve(REPOSITORY_ROOT, FILE)
  const browser = parseProject(resolve(REPOSITORY_ROOT, 'tsconfig.browser.json'))
  const program = projectProgram(browser, [file], new Map([[file, source]]))
  return [...heldWritesIn(program).values()]
    .filter((write) => write.key.startsWith(`${FILE}:`))
    .map((write) => `${write.key.slice(FILE.length + 1)} ${write.kind}`)
    .sort()
}

/** The `name kind` of each line of `source` that ends `// held kind`. */
const marked = (source: string) =>
  source
    .split('\n')
    .flatMap((line) => {
      const held = /(?:let|const) (\w+).*\/\/ held (\w+)$/.exec(line)
      return held ? [`${held[1]} ${held[2]}`] : []
    })
    .sort()

test('every module state a function writes an object to is reported by name and kind, and nothing else', () => {
  assert.deepEqual(reported(planted), marked(planted))
})

test('a write the baseline names passes, one it does not fails, and a name nothing writes is stale', () => {
  const writes = [
    { key: 'a.ts:one', kind: 'binding' as const, at: 'a.ts:3' },
    { key: 'a.ts:two', kind: 'table' as const, at: 'a.ts:9' },
  ]
  const { unnamed, stale } = heldVerdict(writes, { 'a.ts:one': 'device-wide', 'a.ts:gone': 'old' })
  assert.deepEqual([unnamed.map((write) => write.key), stale], [['a.ts:two'], ['a.ts:gone']])
})
