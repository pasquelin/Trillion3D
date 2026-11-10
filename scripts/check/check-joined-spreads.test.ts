import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { joinedHits } from './check-joined-spreads.ts'
import { parseProject, projectProgram } from './ts-projects.ts'

// Each line that ends `// hit` must be reported, and no other: every read of own properties of a
// joined object, every declaration that drops its brand; the same reads of a plain object, an
// array spread of one, `Object.assign` into one and a declaration that keeps the brand pass.
const planted = `import { joined, type JoinedObject } from '../../packages/sdk-core/src/runtime/joined.ts'
type Plain = { a: number }
const made = joined({ get a() { return 1 } })
const maybe: typeof made | undefined = made
const plain: Plain = { a: 1 }
export const spread = { ...made } // hit
export const either = { ...maybe } // hit
export const keys = Object.keys(made) // hit
export const values = Object.values(made) // hit
export const entries = Object.entries(made) // hit
export const has = Object.hasOwn(made, 'a') // hit
export const from = Object.assign({}, plain, made) // hit
export const clone = structuredClone(made) // hit
export const text = JSON.stringify(made) // hit
for (const key in made) void key // hit
export const { ...rest } = made // hit
export function drops(): Plain {
  return joined({ a: 1 }) // hit
}
export const dropping = (): Plain => joined({ a: 1 }) // hit
export const held: Plain = joined({ a: 1 }) // hit
export const generic = <T extends Plain & JoinedObject>(value: T) => ({ ...value }) // hit
export const into = Object.assign(made, plain)
export const listed = [...[made]]
export const kept = (): Plain & JoinedObject => joined({ a: 1 })
export const plainReads = [{ ...plain }, Object.keys(plain), JSON.stringify(plain)]
export const loose: object = made
`

/** The lines of `source` the check reports, planted in `scripts/check/` under the tools project. */
function reported(source: string): number[] {
  const file = resolve(REPOSITORY_ROOT, 'scripts/check/planted-joined.ts')
  const tools = parseProject(resolve(REPOSITORY_ROOT, 'tsconfig.tools.json'))
  const program = projectProgram(tools, [file], new Map([[file, source]]))
  return joinedHits(program)
    .filter((hit) => hit.startsWith('scripts/check/planted-joined.ts:'))
    .map((hit) => Number(hit.split(':')[1]))
}

/** The 1-based lines of `source` that end with `// hit`. */
const marked = (source: string) =>
  source.split('\n').flatMap((line, i) => (line.endsWith('// hit') ? [i + 1] : []))

test('every read of a joined object’s own properties, and every dropped brand, is reported by line', () => {
  assert.deepEqual(reported(planted), marked(planted))
})

test('the same reads of an object joined of no brand pass', () => {
  const unbranded = planted.replace(
    "import { joined, type JoinedObject } from '../../packages/sdk-core/src/runtime/joined.ts'",
    'type JoinedObject = { readonly joined?: never }\nconst joined = <A extends object>(a: A) => a',
  )
  assert.deepEqual(reported(unbranded), [])
})
