// The runner's operators are one implementation (`shaderRunOperators.fixture.ts`, typed by
// `shaderRunExpressions.fixture.ts`): a test's scope may wrap them in a precision — a rounding of
// what they take and give, `r(b.$b(op, x, y))` with `b` the runner's `builtins` —, never answer an
// operator itself. A private copy is right the day it is written and wrong in silence the day the
// runner's change (two hash tests went red that way, their copies knowing `>>` once the runner said
// `>>u`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const ROOT = new URL('../../../../../', import.meta.url)
/** The runner's own built-ins, whose `$b` is the operators themselves; this file's examples are
 *  read by its test, not by the sweep. */
const OWN = /\/materials\/texture\/(?:shaderRunBuiltins\.fixture|shaderRunOperators\.test)\.ts$/
/** The test code of the repository: its tests, its fixtures and the helpers under `tests/`. */
const FILES = ['packages/', 'tests/', 'bench/'].flatMap((top) =>
  readdirSync(new URL(top, ROOT), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.includes('node_modules'))
    .map((file) => `${top}${file}`)
    .filter((path) => /\.(test|fixture)\.ts$/.test(path) || path.startsWith('tests/'))
    .filter((path) => !OWN.test(path)),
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

/** A wrapper of a `$b`: an arrow whose whole body is a call of an object's `$b` on its own three
 *  parameters, the result and each operand taken through at most one call. */
const WRAPPER =
  /^\(\s*(\w+)[^,]*,\s*(\w+)[^,]*,\s*(\w+)[^)]*\)\s*=>\s*(?:(\w+)\()?([\w$]+)\.\$b\(\s*\1\s*,\s*(?:(\w+)\()?\2\)?\s*,\s*(?:(\w+)\()?\3\)?\s*\)\)?$/

/** The runner's own `$b` handed a precision: an arrow whose whole body is that call on its own three
 *  parameters and a rounding, which the runner applies to its float operators alone. */
const AT_PRECISION =
  /^\(\s*(\w+)[^,]*,\s*(\w+)[^,]*,\s*(\w+)[^)]*\)\s*=>\s*([\w$]+)\.\$b\(\s*\1\s*,\s*\2\s*,\s*\3\s*,\s*([\w.]+)\s*\)$/

/** Whether `value`, a `$b` handed in `own`, is the runner's own operators at a precision, or wrapped
 *  in a rounding: its object the runner's `builtins` (or a name of it), every function round them,
 *  or the precision handed, one that rounds. */
function wrapsTheRunner(value: string, own: string, texts: ReadonlyMap<string, string>) {
  const runner = (object: string) =>
    object === 'builtins' || /^builtins\b/.test(declared(object, own, texts))
  // A rounding rounds in its own text, or is made by a maker that does (`roundedBy(round)`).
  const rounds = (name: string, depth = 2): boolean => {
    if (name === 'Math.fround') return true
    const text = declared(name, own, texts)
    const maker = /^(\w+)\(/.exec(text)?.[1]
    return /\bfround\b|\bround\(/.test(text) || (depth > 0 && !!maker && rounds(maker, depth - 1))
  }
  const handed = AT_PRECISION.exec(value)
  if (handed) return runner(handed[4]!) && rounds(handed[5]!)
  const found = WRAPPER.exec(value)
  if (!found) return false
  const [, , , , result, object, ...operands] = found
  const around = [result, ...operands].filter((name) => name !== undefined)
  return runner(object!) && result !== undefined && around.every((name) => rounds(name))
}

/** Every way a `$b` is handed to the runner: a member `$b:` or `'$b':`, a shorthand `{ $b }`, an
 *  assignment `scope.$b =`; the value each hands, a name read as what it declares. */
const HANDED = /(?<![\w.$])(['"]?)\$b\1\s*:\s*|(?<=[{,]\s*)\$b(?=\s*[,}])|\.\$b\s*=(?!=)\s*/g

/** The `$b` handed to the runner in `texts` that does not wrap its own, by file and line. */
function privateOperators(texts: ReadonlyMap<string, string>) {
  const found: string[] = []
  for (const [path, text] of texts)
    for (const handed of text.matchAll(HANDED)) {
      const at = handed.index + handed[0].length
      const shorthand = handed[0].trim() === '$b'
      const value = shorthand ? '$b' : valueAt(text, at).replace(/\s+/g, ' ')
      const body = /^[\w$]+$/.test(value) ? declared(value, text, texts) : value
      if (!wrapsTheRunner(body, text, texts))
        found.push(`${path}:${text.slice(0, handed.index).split('\n').length}`)
    }
  return found
}

test('no test hands the runner operators of its own: a scope wraps the runner’s in a rounding, or leaves them', () => {
  assert.deepEqual(privateOperators(TEXTS), [])
  // The wrappers the guard lets pass, and every other way of handing a `$b`, which it names.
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
    'copy.test.ts:2',
    'shorthand.test.ts:2',
    'assigned.test.ts:2',
    'quoted.test.ts:1',
    'other.test.ts:2',
    'unrounded.test.ts:2',
  ])
})
