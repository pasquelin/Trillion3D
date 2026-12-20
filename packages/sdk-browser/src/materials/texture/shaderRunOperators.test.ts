// The runner's operators are one implementation (`shaderRunOperators.fixture.ts`, typed by
// `shaderRunExpressions.fixture.ts`): a test's scope may hand them a precision,
// `builtins.$b(op, x, y, Math.fround)`, a half's apart (`…, Math.fround, halfRound)`), which the
// runner applies to its float operators alone, never round what they give (a word's result with
// them) nor answer an operator itself. A private copy is right the day it is written and wrong in
// silence the day the runner's change (two hash tests went red that way, their copies knowing `>>`
// once the runner said `>>u`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const ROOT = new URL('../../../../../', import.meta.url)
/** The runner's own built-ins, whose `$b` is the operators themselves; this file's examples are
 *  read by its test, not by the sweep. */
const OWN = /\/materials\/texture\/(?:shaderRunBuiltins\.fixture|shaderRunOperators\.test)\.ts$/
/** The physics library, a submodule: it carries its own runner and its own checks. */
const LIBRARY = 'packages/physics-jolt-wasm/'
/** The test code of the repository: its tests, its fixtures and the helpers under `tests/`. */
const FILES = ['packages/', 'tests/', 'bench/'].flatMap((top) =>
  readdirSync(new URL(top, ROOT), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.includes('node_modules'))
    .map((file) => `${top}${file}`)
    .filter((path) => /\.(test|fixture)\.ts$/.test(path) || path.startsWith('tests/'))
    .filter((path) => !OWN.test(path) && !path.startsWith(LIBRARY)),
)
const TEXTS = new Map(FILES.map((path) => [path, readFileSync(new URL(path, ROOT), 'utf8')]))

/** The text from `at` to the end of the value or statement it opens: a comma, a semicolon or a
 *  closing bracket outside every bracket it opens. */
function valueAt(text: string, at: number) {
  let depth = 0
  for (let i = at; i < text.length; i++) {
    const c = text[i]
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c) && --depth < 0) return text.slice(at, i).trim()
    else if (
      depth === 0 &&
      (c === ',' || c === ';' || (c === '\n' && /^\n\S/.test(text.slice(i, i + 2))))
    )
      return text.slice(at, i).trim()
  }
  return text.slice(at).trim()
}

/** What `name` stands for: its `const` declaration's value in `own`'s text first, else in any file
 *  of the test code; '' where none declares it. */
function declared(name: string, own: string, texts: ReadonlyMap<string, string>) {
  const declaration = new RegExp(`\\bconst ${name.replace(/\$/g, '\\$')}\\s*(?::[^=]+)?=`)
  for (const text of [own, ...texts.values()]) {
    const found = declaration.exec(text)
    if (found) return valueAt(text, found.index + found[0].length).replace(/\s+/g, ' ')
  }
  return ''
}

/** The runner's own `$b` handed a precision: an arrow whose whole body is that call on its own three
 *  parameters and a rounding, a half's operators' second, which the runner applies to its float operators alone (a word's
 *  never) — the one way a scope sets the runner's precision. */
const AT_PRECISION =
  /^\(\s*(\w+)[^,]*,\s*(\w+)[^,]*,\s*(\w+)[^)]*\)\s*=>\s*([\w$]+)\.\$b\(\s*\1\s*,\s*\2\s*,\s*\3\s*,\s*[\w.]+\s*(?:,\s*[\w.]+\s*)?\)$/

/** Whether `value`, a `$b` handed in `own`, is the runner's own operators at a precision: its object
 *  the runner's `builtins`, or a name of it. A rounding around the runner's result would round a
 *  word's too. */
function handsAPrecision(value: string, own: string, texts: ReadonlyMap<string, string>) {
  const object = AT_PRECISION.exec(value)?.[4]
  return (
    object !== undefined &&
    (object === 'builtins' || /^builtins\b/.test(declared(object, own, texts)))
  )
}

/** Every way a `$b` is handed to the runner: a member `$b:` or `'$b':`, a shorthand `{ $b }`, an
 *  assignment `scope.$b =`; the value each hands, a name read as what it declares. */
const HANDED = /(?<![\w.$])(['"]?)\$b\1\s*:\s*|(?<=[{,]\s*)\$b(?=\s*[,}])|\.\$b\s*=(?!=)\s*/g

/** The `$b` handed to the runner in `texts` that is not its own at a precision, by file and line. */
function privateOperators(texts: ReadonlyMap<string, string>) {
  const found: string[] = []
  for (const [path, text] of texts)
    for (const handed of text.matchAll(HANDED)) {
      const at = handed.index + handed[0].length
      const shorthand = handed[0].trim() === '$b'
      const value = shorthand ? '$b' : valueAt(text, at).replace(/\s+/g, ' ')
      const body = /^[\w$]+$/.test(value) ? declared(value, text, texts) : value
      if (!handsAPrecision(body, text, texts))
        found.push(`${path}:${text.slice(0, handed.index).split('\n').length}`)
    }
  return found
}

test('no test hands the runner operators of its own: a scope hands the runner’s a precision, or leaves them', () => {
  assert.deepEqual(privateOperators(TEXTS), [])
  // The precision the guard lets pass, and every other way of handing a `$b`, which it names: a
  // rounding around the runner's result or operands among them.
  const pass =
    'const b = builtins as never\nconst roundedBy = (round) => (v) => round(v)\nconst r = roundedBy(Math.fround)\nconst single = (v) => Math.fround(v)\n'
  const own = new Map([
    ['wraps.test.ts', `${pass}const s = { $b: (op: string, x: V, y: V) => r(b.$b(op, x, y)) }`],
    [
      'operands.test.ts',
      `${pass}const s = { $b: (op: string, a: V, c: V) => single(builtins.$b(op, single(a), single(c))) }`,
    ],
    [
      'copy.test.ts',
      "const s = {\n  $b: (op: string, a: number, b: number) =>\n    op === '*' ? Math.imul(a, b) >>> 0 : builtins.$b(op, a, b),\n}",
    ],
    [
      'precision.test.ts',
      'const s = { $b: (op: string, a: V, c: V) => builtins.$b(op, a, c, Math.fround) }',
    ],
    [
      'halves.test.ts',
      'const s = { $b: (op: string, a: V, c: V) => builtins.$b(op, a, c, Math.fround, halfRound) }',
    ],
    ['shorthand.test.ts', 'const $b = (op, a, b) => a ^ b\nshaderRun(s, n, { $b })'],
    ['assigned.test.ts', 'const scope = {}\nscope.$b = (op, a, b) => a ^ b'],
    ['quoted.test.ts', "const s = { '$b': (op, a, b) => a ^ b }"],
    [
      'other.test.ts',
      'const toU = (x) => x >>> 0\nconst s = { $b: (op, a, b) => toU(mine.$b(op, a, b)) }',
    ],
    [
      'unrounded.test.ts',
      'const toU = (x) => x >>> 0\nconst s = { $b: (op, a, b) => toU(builtins.$b(op, a, b)) }',
    ],
  ])
  assert.deepEqual(privateOperators(own), [
    'wraps.test.ts:5',
    'operands.test.ts:5',
    'copy.test.ts:2',
    'shorthand.test.ts:2',
    'assigned.test.ts:2',
    'quoted.test.ts:1',
    'other.test.ts:2',
    'unrounded.test.ts:2',
  ])
})
