// The `// @cut` lines a shader carries for the bench's dissection (`bench/dawn/passes/shaderCuts.ts`),
// read on the CPU before a device compiles a variant: each line a comment of its own, the cuts in the
// order the program runs them (the dissection takes each step as a cut less the one before it), and
// each variant a program as far as its names go — the keep statement naming only what is in scope at
// its line, a value returned where the function gives one and none where it gives none.
import assert from 'node:assert/strict'
import { cutAt, cutsOf, type Cut } from '../../../../../../../bench/dawn/passes/shaderCuts.ts'
import { withoutComments } from '../../../../../../math/src/wgsl/comments.fixture.ts'
import { topLevelNames, unbalanced, unresolvedNames } from '../../../../gpu/core/wgslNames.fixture.ts'

/** `code` without its cut lines (`cutsOf`), each a line of its own: the text the program shipped
 *  before it carried them, byte for byte — what a pin of its text compares. */
export const withoutCutLines = (code: string) =>
  code
    .split('\n')
    .filter((line) => !cutsOf(line).length)
    .join('\n')

const DECLARED = /\b(?:let|var|const)\s+(\w+)/g

/** The names a block's text declares with `let`, `var` or `const`. */
const declaredIn = (text: string) => [...text.matchAll(DECLARED)].map((m) => m[1])

/** What is open at line `line` of `code`: the names in scope there — the module's, the parameters
 *  and the declarations of the blocks still open — and whether the innermost function gives a value
 *  (`returns`, undefined outside any function). A `for`'s own variable counts from its line on. */
export function scopeAt(code: string, line: number) {
  const before = withoutComments(code.split('\n').slice(0, line).join('\n')).replace(
    /@\w+(?:\([^()]*\))?/g,
    ' ',
  )
  const frames: { names: Set<string>; returns?: boolean; fn?: string }[] = [
    { names: new Set(topLevelNames(code)) },
  ]
  let chunk = ''
  const close = () => {
    for (const name of declaredIn(chunk)) frames.at(-1)!.names.add(name)
  }
  for (const c of before) {
    if (c !== '{' && c !== '}') {
      chunk += c
      continue
    }
    close()
    if (c === '}') frames.pop()
    else {
      // A function's parameters are its body's names.
      const header = /\bfn\s+(\w+)\s*\(([^)]*)\)\s*(->)?[^{]*$/.exec(chunk)
      frames.push({
        names: new Set(header ? [...header[2].matchAll(/(\w+)\s*:/g)].map((m) => m[1]) : []),
        returns: header ? !!header[3] : frames.at(-1)!.returns,
        fn: header ? header[1] : frames.at(-1)!.fn,
      })
    }
    chunk = ''
  }
  close()
  return {
    names: new Set(frames.flatMap((frame) => [...frame.names])),
    returns: frames.at(-1)!.returns,
    fn: frames.at(-1)!.fn,
  }
}

/** The functions of `text` (comments out): by name, whether an attribute makes it an entry, and
 *  where its body opens and closes. */
function functionsOf(text: string) {
  const found = new Map<string, { entry: boolean; open: number; close: number }>()
  for (const m of text.matchAll(/((?:@\w+(?:\([^()]*\))?\s*)*)\bfn\s+(\w+)\s*\(/g)) {
    const open = text.indexOf('{', m.index)
    let depth = 0,
      close = text.length
    for (let i = open; i < text.length; i++) {
      if (text[i] === '{') depth++
      else if (text[i] === '}' && --depth === 0) {
        close = i
        break
      }
    }
    found.set(m[2], { entry: /@(?:compute|vertex|fragment)\b/.test(m[1]), open, close })
  }
  return found
}

/** The index of the brace that closes the block opening at `open` in `text`. */
function blockEnd(text: string, open: number) {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i
  }
  return text.length
}

/** Whether the brace closing at `close` closes an `if` or an `else` block — never a loop's, a
 *  `switch`'s or a `case`'s, whose work goes on after it: the text between the statement before its
 *  opening brace and that brace. */
function closesBranch(text: string, close: number) {
  let depth = 0,
    open = close
  for (; open >= 0; open--) {
    if (text[open] === '}') depth++
    else if (text[open] === '{' && --depth === 0) break
  }
  const before = text.slice(0, open)
  const boundary = Math.max(
    before.lastIndexOf(';'),
    before.lastIndexOf('{'),
    before.lastIndexOf('}'),
  )
  return /^(?:(?:else\s+)?if\b[\s\S]*|else)$/.test(before.slice(boundary + 1).trim())
}

/** Whether `text` from `from` to `to` holds nothing but braces closing `if` and `else` blocks, the
 *  other branch of each skipped whole: a call just before it is the last statement its function runs
 *  on its path. */
function closesBranchesOnly(text: string, from: number, to: number) {
  for (let i = from; ; ) {
    while (i < to && /\s/.test(text[i])) i++
    if (i >= to) return true
    if (/^else\b/.test(text.slice(i, i + 5))) {
      const open = text.indexOf('{', i)
      if (open < 0 || open >= to) return false
      i = blockEnd(text, open) + 1
      continue
    }
    if (text[i] !== '}' || !closesBranch(text, i)) return false
    i++
  }
}

/**
 * Whether a cut in function `name` ends its kernel's work for the threads that reach it: `name` is
 * an entry, or every call of it is the last statement its caller runs on its path — followed by
 * nothing but the braces of `if` and `else` blocks —, a function that does so in turn. A helper whose caller goes on after the call — stores, sums, another slice — ends no
 * kernel: its variant would return to work the cut does not stop, and the dissection's steps, each
 * a cut less the one before, would book that work to the wrong one or twice.
 */
export function endsKernel(code: string, name: string, seen = new Set<string>()): boolean {
  const text = withoutComments(code)
  const functions = functionsOf(text)
  const own = functions.get(name)
  if (!own) return false
  if (own.entry) return true
  if (seen.has(name)) return false
  seen.add(name)
  const calls = [...text.matchAll(new RegExp(`(?<![\\w.])(?<!\\bfn\\s+)${name}\\s*\\(`, 'g'))]
  return (
    calls.length > 0 &&
    calls.every((call) => {
      const caller = [...functions].find(([, f]) => call.index > f.open && call.index < f.close)
      if (!caller) return false
      // The call's statement ends at the first `;` outside its parentheses.
      let depth = 0,
        end = call.index
      for (; end < caller[1].close; end++) {
        if (text[end] === '(') depth++
        else if (text[end] === ')') depth--
        else if (text[end] === ';' && depth === 0) break
      }
      return (
        closesBranchesOnly(text, end + 1, caller[1].close) && endsKernel(code, caller[0], seen)
      )
    })
  )
}

/** The names a statement uses: neither a member after a dot nor a word of the language. */
const usedIn = (statement: string) =>
  [...new Set([...statement.matchAll(/(?<![\w.])([A-Za-z_]\w*)/g)].map((m) => m[1]))].filter(
    (name) => unresolvedNames(name).length > 0,
  )

/** Why the variant of `code` stopped at `cut` would not build, or '' where it would as far as its
 *  names, its braces and its return go. */
export function cutFault(code: string, cut: Cut) {
  const scope = scopeAt(code, cut.line)
  if (scope.returns === undefined || !scope.fn) return `${cut.name}: outside a function`
  if (!endsKernel(code, scope.fn))
    return `${cut.name}: in ${scope.fn}, whose caller goes on after the call`
  const unknown = usedIn(`${cut.keep} ${cut.value}`).filter((name) => !scope.names.has(name))
  if (unknown.length) return `${cut.name}: ${unknown.join(', ')} not in scope`
  const variant = cutAt(code, cut.name)
  const stop = variant.split('\n')[cut.line + 1].trim()
  if (stop.startsWith('return') && scope.returns !== !!cut.value)
    return cut.value
      ? `${cut.name}: a value returned from a function that gives none`
      : `${cut.name}: no value returned from a function that gives one`
  const open = unbalanced(variant)
  if (open) return `${cut.name}: ${open}`
  const unresolved = unresolvedNames(variant)
  return unresolved.length ? `${cut.name}: ${unresolved.join(', ')} unresolved` : ''
}

/** Asserts that `code` carries the cuts `names`, in this order, each a comment line alone that the
 *  shipped program does not read, and that each one's variant builds (`cutFault`). */
export function assertCutsHold(code: string, names: readonly string[], where: string) {
  const cuts = cutsOf(code)
  assert.deepEqual(
    cuts.map((cut) => cut.name),
    names,
    `${where}: the cuts in the order the program runs them`,
  )
  assert.equal(
    code.split('\n').filter((line) => line.includes('@cut')).length,
    cuts.length,
    `${where}: every line naming a cut is one`,
  )
  assert.ok(!withoutComments(code).includes('@cut'), `${where}: a cut is a comment`)
  assert.deepEqual(
    cuts.map((cut) => cutFault(code, cut)).filter(Boolean),
    [],
    `${where}: each variant builds`,
  )
}
