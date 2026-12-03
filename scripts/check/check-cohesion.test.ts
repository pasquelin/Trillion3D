import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_COMPLEXITY, MAX_FUNCTION_LINES, describeOver, overBound } from './check-cohesion.ts'
import { functionsOf } from './check-cohesion-measure.ts'
import { isTestModule, unitOf } from '../git/repository-files.ts'

const inPackage = (name: string, text: string) => new Map([[`packages/sdk-core/src/${name}`, text]])

/** A function of `lines` physical lines, one statement each so the count is the only variable. */
const long = (lines: number) =>
  `export function wide() {\n${Array.from({ length: lines - 2 }, (_, i) => `  step${i}();`).join('\n')}\n}\n`

/** A function of `branches` paths, each an `if`, so the complexity is the only variable. */
const branched = (branches: number) =>
  `export function deep(a: number) {\n${Array.from({ length: branches }, (_, i) => `  if (a === ${i}) return ${i};`).join('\n')}\n  return 0;\n}\n`

test('a function over the line bound is red, and names the file, the line and the function', () => {
  const over = overBound(inPackage('wide.ts', long(MAX_FUNCTION_LINES + 1)))
  assert.equal(over.length, 1)
  assert.match(
    describeOver(over[0]!),
    /^packages\/sdk-core\/src\/wide\.ts:1 wide is \d+ lines with a complexity of \d+$/,
  )
})

test('a function over the complexity bound is red, and says what it measures', () => {
  const over = overBound(inPackage('deep.ts', branched(MAX_COMPLEXITY + 3)))
  assert.equal(over.length, 1)
  assert.match(describeOver(over[0]!), /deep\.ts:1 deep is \d+ lines with a complexity of \d+$/)
})

test('a function at the bound is green — the bound is inclusive', () => {
  assert.deepEqual(overBound(inPackage('at.ts', long(MAX_FUNCTION_LINES))), [])
  assert.deepEqual(overBound(inPackage('at.ts', branched(MAX_COMPLEXITY - 1))), [])
})

test('a short function of many paths is red, and a long one of few is too', () => {
  assert.equal(overBound(inPackage('a.ts', branched(MAX_COMPLEXITY + 1))).length, 1)
  assert.equal(overBound(inPackage('b.ts', long(MAX_FUNCTION_LINES + 1))).length, 1)
})

test('`&&`, `||` and `??` are branches: a guard written as a boolean operator is counted', () => {
  const guards = `export function guarded(a: number, b: number) {\n  return (a && b) || (a ?? b);\n}\n`
  const [fn] = functionsOf('packages/sdk-core/src/g.ts', guards)
  assert.equal(fn.complexity, 4)
})

test('a nested function is measured inside the one that holds it, never counted twice', () => {
  const nested = `export function outer() {\n  const inner = () => {\n    let n = 0;\n    for (let i = 0; i < 4; i++) n += i;\n    return n;\n  };\n  return inner();\n}\n`
  const fns = functionsOf('packages/sdk-core/src/n.ts', nested)
  assert.deepEqual(
    fns.map((f) => f.name),
    ['outer'],
  )
  // The closure's branch and its lines are the parent's: it may not hide behind them.
  assert.equal(fns[0].complexity, 2)
  assert.equal(fns[0].lines, 8)
})

test('a class is not a function, but its methods are: a long class is only reached through them', () => {
  // `ts.SyntaxKind` members are ordinals, not flags. A bitwise mask of them matches every kind
  // below it, which reported classes as functions and skipped every method inside one.
  const source = `export class EngineProfiler {\n  private n = 0;\n  record(name: string) {\n    let hit = 0;\n    for (const key of [1, 2, 3, 4]) if (key) hit += key;\n    this.n += hit;\n    return hit;\n  }\n}\n`
  const fns = functionsOf('packages/sdk-core/src/p.ts', source)
  assert.deepEqual(
    fns.map((f) => f.name),
    ['record'],
  )
  // The method's own `for` and `if`, and the class field's initialiser nothing: 1 + 2.
  assert.equal(fns[0].complexity, 3)
})

test('an interface and a type alias are never reported as functions', () => {
  const source = `export interface Long {\n${Array.from({ length: 80 }, (_, i) => `  f${i}: number;`).join('\n')}\n}\nexport type Alias = { a: 1 };\n`
  assert.deepEqual(functionsOf('packages/sdk-core/src/l.ts', source), [])
})

test('a constructor, an accessor pair and an object method are all functions, each named', () => {
  // A getter and a setter share a name in the class: reporting both as `get` would send a reader
  // to the wrong line of the pair.
  const source = `export class C {\n  constructor(private a: number) {}\n  get b() {\n    return this.a;\n  }\n  set b(v: number) {\n    this.a = v;\n  }\n}\nexport const o = { run() {\n  let n = 0;\n  for (let i = 0; i < 3; i++) n += i;\n  return n;\n} };\n`
  const fns = functionsOf('packages/sdk-core/src/c.ts', source)
  assert.deepEqual(fns.map((f) => f.name).sort(), ['constructor', 'get b', 'run', 'set b'])
})

test('the gate reads the packages, and leaves the scripts, the tests and the bench to their own gates', () => {
  assert.ok(unitOf('packages/sdk-browser/src/geometry/dag/uniforms.ts'))
  assert.equal(unitOf('scripts/check/check-cohesion.ts'), null)
  assert.equal(unitOf('tests/kit/server/staticServer.ts'), null)
  assert.equal(unitOf('bench/core/index.ts'), null)
})

test('a test, a fixture and a browser probe are never reported', () => {
  assert.ok(isTestModule('packages/sdk-core/src/a.test.ts'))
  assert.ok(isTestModule('packages/sdk-core/src/a.fixture.ts'))
  assert.ok(isTestModule('packages/sdk-core/src/a.perf.ts'))
  assert.ok(isTestModule('packages/sdk-core/src/a.gpu.ts'))
  assert.equal(isTestModule('packages/sdk-core/src/a.ts'), false)
  assert.deepEqual(overBound(inPackage('wide.test.ts', long(MAX_FUNCTION_LINES + 5))), [])
})

test('only a function a changed line meets is touched, and a name the file repeats is keyed by its rank', () => {
  const body = Array.from({ length: MAX_FUNCTION_LINES }, (_, i) => `  s${i}();`).join('\n')
  const source = `export const o = { run: () => 0 }\nconst run = () => {\n${body}\n}\nexport const p = { run() {\n${body}\n} }\n`
  const second = MAX_FUNCTION_LINES + 4
  const over = overBound(
    inPackage('r.ts', source),
    (_, first, last) => first <= second && second <= last,
  )
  assert.deepEqual(over.map((fn) => [fn.key.split('::')[1], fn.touched]).sort(), [
    ['run~2', false],
    ['run~3', true],
  ])
})
