// The `// @cut` lines a shader carries for the bench's dissection (`bench/dawn/passes/shaderCuts.ts`),
// read on the CPU before a device compiles a variant: each line a comment of its own, the cuts in the
// order the program runs them (the dissection takes each step as a cut less the one before it), and
// each variant a program as far as its names go — the keep statement naming only what is in scope at
// its line, a value returned where the function gives one and none where it gives none.
import assert from 'node:assert/strict'
import { cutAt, cutsOf, type Cut } from '../../../../../../../bench/dawn/passes/shaderCuts.ts'
import { withoutComments } from '../../../../../../math/src/wgsl/comments.fixture.ts'
import { topLevelNames, unbalanced, unresolvedNames } from '../../../../gpu/core/wgslNames.fixture.ts'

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
  const frames: { names: Set<string>; returns?: boolean }[] = [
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
      const header = /\bfn\s+\w+\s*\(([^)]*)\)\s*(->)?[^{]*$/.exec(chunk)
      frames.push({
        names: new Set(header ? [...header[1].matchAll(/(\w+)\s*:/g)].map((m) => m[1]) : []),
        returns: header ? !!header[2] : frames.at(-1)!.returns,
      })
    }
    chunk = ''
  }
  close()
  return {
    names: new Set(frames.flatMap((frame) => [...frame.names])),
    returns: frames.at(-1)!.returns,
  }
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
  if (scope.returns === undefined) return `${cut.name}: outside a function`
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
