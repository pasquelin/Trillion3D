// The runner's operators are one implementation (`shaderRunOperators.fixture.ts`, typed by
// `shaderRunExpressions.fixture.ts`): a test's scope may wrap them — its precision applied to what
// they take and give, `r(b.$b(op, x, y))` —, never answer an operator itself. A private copy is
// right the day it is written and wrong in silence the day the runner's change (two hash tests went
// red that way, their copies knowing `>>` once the runner said `>>u`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'

const ROOT = new URL('../../../../../', import.meta.url)
/** The test code of the repository: its tests, its fixtures and the helpers under `tests/`. */
const FILES = ['packages/', 'tests/', 'bench/'].flatMap((top) =>
  readdirSync(new URL(top, ROOT), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !file.includes('node_modules'))
    .map((file) => `${top}${file}`)
    .filter((path) => /\.(test|fixture)\.ts$/.test(path) || path.startsWith('tests/'))
    // This file's own examples are read by the test below, not by the sweep.
    .filter((path) => !path.endsWith('/shaderRunOperators.test.ts')),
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

/** What a name stands for: its `const` declaration's value in any file of the test code. */
function declared(name: string) {
  const declaration = new RegExp(`\\bconst ${name.replace('$', '\\$')}\\s*(?::[^=]+)?=`)
  for (const text of TEXTS.values()) {
    const found = declaration.exec(text)
    if (found) return valueAt(text, found.index + found[0].length)
  }
  return ''
}

/** A wrapper of the runner's own `$b`: an arrow whose whole body is that call on its own three
 *  parameters, each and the result taken through at most one call (a rounding). */
const WRAPS =
  /^\(\s*(\w+)[^,]*,\s*(\w+)[^,]*,\s*(\w+)[^)]*\)\s*=>\s*(?:\w+\()?\w+\.\$b\(\s*\1\s*,\s*(?:\w+\()?\2\)?\s*,\s*(?:\w+\()?\3\)?\s*\)\)?$/

/** The `$b` handed to the runner in `texts` that is not a wrapper of its own, by file and line. */
function privateOperators(texts: ReadonlyMap<string, string>) {
  const found: string[] = []
  for (const [path, text] of texts)
    for (const handed of text.matchAll(/(?<![\w.$])\$b\s*:\s*/g)) {
      const value = valueAt(text, handed.index + handed[0].length)
      const body = /^[\w$]+$/.test(value) ? declared(value) : value
      if (!WRAPS.test(body.replace(/\s+/g, ' ')))
        found.push(`${path}:${text.slice(0, handed.index).split('\n').length}`)
    }
  return found
}

test('no test hands the runner operators of its own: a scope wraps the runner’s, or leaves them', () => {
  assert.deepEqual(privateOperators(TEXTS), [])
  // The wrappers the guard lets pass, and a copy it names.
  const own = new Map([
    ['a.test.ts', 'const s = { $b: (op: string, x: unknown, y: unknown) => r(b.$b(op, x, y)) }'],
    [
      'b.test.ts',
      'const s = { $b: (op: string, a: V, b: V) => single(builtins.$b(op, single(a), single(b))) }',
    ],
    [
      'c.test.ts',
      "const s = {\n  $b: (op: string, a: number, b: number) =>\n    op === '*' ? Math.imul(a, b) >>> 0 : builtins.$b(op, a, b),\n}",
    ],
  ])
  assert.deepEqual(privateOperators(own), ['c.test.ts:2'])
})
