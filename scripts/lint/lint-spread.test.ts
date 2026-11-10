// Each spread of `scripts/lint/lint-spread.ts`, planted in a module and linted through the
// repository's own configuration: refused in every file, the maths and their oracles included;
// the walks that replace it, and a spread into a call of fixed arguments, pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ESLint } from 'eslint'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

const eslint = new ESLint({ cwd: REPOSITORY_ROOT })

/** The `no-restricted-syntax` findings of `code` linted as the file `path`. */
async function findings(code: string, path: string) {
  const [result] = await eslint.lintText(code, { filePath: path })
  return (result?.messages ?? []).filter((message) => message.ruleId === 'no-restricted-syntax')
}

/** One planted module per spread, each a declaration the lint has nothing else to say about. */
const SPREADS: Record<string, string> = {
  push: 'export const f = (a: number[], b: number[]) => a.push(...b)\n',
  'push among arguments': 'export const f = (a: number[], b: number[]) => a.push(0, ...b, 1)\n',
  unshift: 'export const f = (a: number[], b: number[]) => a.unshift(...b)\n',
  splice: 'export const f = (a: number[], b: number[]) => a.splice(0, 1, ...b)\n',
  concat: 'export const f = (a: number[], b: number[][]) => a.concat(...b)\n',
  'Math.max': 'export const f = (a: number[]) => Math.max(...a)\n',
  'Math.min among arguments': 'export const f = (a: number[]) => Math.min(0, ...a)\n',
  'extreme chosen':
    'export const f = (a: number[], up: boolean) => (up ? Math.max : Math.min)(...a)\n',
  'String.fromCharCode': 'export const f = (a: number[]) => String.fromCharCode(...a)\n',
  'typed array of': 'export const f = (a: number[]) => Float64Array.of(...a)\n',
  'a node of children':
    'export const f = (n: { add(...c: object[]): void }, c: object[]) => n.add(...c)\n',
  'DOM append':
    'export const f = (n: { append(...c: object[]): void }, c: object[]) => n.append(...c)\n',
  'Math.max applied': 'export const f = (a: number[]) => Math.max.apply(null, a)\n',
  'push applied':
    'export const f = (a: number[], b: number[]) => Array.prototype.push.apply(a, b)\n',
  'Reflect.apply': 'export const f = (a: number[]) => Reflect.apply(Math.min, null, a)\n',
  'new Array': 'export const f = (a: number[]) => new Array(...a)\n',
}

test('each spread is refused in a package, the maths, an oracle, the bench, a test and a tool', async () => {
  for (const [spread, code] of Object.entries(SPREADS))
    for (const path of [
      'packages/sdk-browser/src/planted.ts',
      'packages/sdk-core/src/scene/light/shadow/planted.ts',
      'packages/math/src/sequence/planted.ts',
      'packages/sdk-browser/src/planted.test.ts',
      'packages/sdk-browser/src/planted.fixture.ts',
      'bench/runner/planted.ts',
      'scripts/planted.ts',
      'tests/gpu/planted.gpu.ts',
    ])
      assert.equal((await findings(code, path)).length, 1, `${spread} in ${path}`)
})

test('the walks, a spread into an array and a tuple into a call of fixed arguments pass', async () => {
  const code = [
    "import { appendAll, maxOf, spliceAll } from '../../math/src/sequence/lists.ts'",
    'export const a = (x: number[], y: number[]) => appendAll(x, y) + maxOf(y)',
    'export const b = (x: number[], y: number[]) => spliceAll(x, 0, 1, y)',
    'export const c = (x: number[], y: number[]) => Float64Array.from([...x, ...y])',
    'export const d = (v: [number, number, number], f: (x: number, y: number, z: number) => number) => f(...v)',
    'export const e = (v: number[]) => Math.max(v[0], v[1])',
    '',
  ].join('\n')
  for (const path of ['packages/sdk-browser/src/planted.ts', 'packages/math/src/planted.ts'])
    assert.deepEqual(await findings(code, path), [], path)
})
