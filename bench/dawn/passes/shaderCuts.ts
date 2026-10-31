// The named cut points of a shader, and the variant that stops at one. A shader that wants to be
// taken apart carries lines like
//     // @cut decode keep: if (pixel.sceneDepth < -1e30) { sink[0] = 1u; }
// inside its entry function, at the top level of its body (comments: they cost the engine nothing).
// The variant of cut `decode` runs everything above the line, the `keep` statement — a store the
// compiler cannot prove dead, so what lies above survives — then returns (inside a loop, goes on to
// the next iteration: a lane that takes several pixels runs each up to the cut). `-> value` after the
// name returns that value from an entry that gives one. The repository is never changed: a variant
// is made in memory, when the engine creates the module.
import { sha256 } from '../../../packages/sdk-node/src/compiler/provenance.mts'

/** One cut point: its name, its line (0-based), what keeps the work above it alive, and the value
 *  the entry returns there. */
export type Cut = { name: string; line: number; keep: string; value: string }

const CUT = /^\s*\/\/\s*@cut\s+([\w-]+)(?:\s*->\s*(.+?))?(?:\s+keep:\s*(.*))?\s*$/

/** The cut points of `code`, in the order they appear. */
export function cutsOf(code: string): Cut[] {
  return code.split('\n').flatMap((text, line) => {
    const found = CUT.exec(text)
    return found
      ? [{ name: found[1], line, keep: found[3] ?? '', value: found[2]?.trim() ?? '' }]
      : []
  })
}

/** `code` stopped at cut `name`: its keep statement, then a return, in a block of their own — what
 *  follows is unreachable. Throws on a name the shader does not hold. */
export function cutAt(code: string, name: string) {
  const cut = cutsOf(code).find((c) => c.name === name)
  if (!cut) throw new Error(`BENCH_DISSECT: no cut "${name}" in the shader`)
  const lines = code.split('\n')
  // Inside a loop (a lane that takes several pixels), the cut ends the iteration, not the entry:
  // a return would drop the later iterations' whole work and count it to the steps below the cut.
  const stop = inLoop(lines.slice(0, cut.line))
    ? 'continue'
    : `return${cut.value ? ` ${cut.value}` : ''}`
  lines[cut.line] = `{ ${cut.keep}\n ${stop}; }`
  return lines.join('\n')
}

/** Whether the end of `lines` lies inside a `for`, `while` or `loop` block: the blocks opened and
 *  not yet closed, each a loop when the text before its brace names one (comments, line and block, left out). */
function inLoop(lines: readonly string[]) {
  const open: boolean[] = []
  let before = ''
  let parens = 0
  const code = lines.join('\n').replace(/\/\*[\s\S]*?\*\//g, ' ')
  for (const line of code.split('\n'))
    for (const char of line.replace(/\/\/.*$/, '') + ' ') {
      if (char === '(') parens++
      else if (char === ')') parens--
      if (char === '{') open.push(/\b(for|while|loop)\b/.test(before))
      else if (char === '}') open.pop()
      // A `for`'s own semicolons, inside its parentheses, end no statement.
      if (char === '{' || char === '}' || (char === ';' && parens === 0)) before = ''
      else before += char
    }
  return open.includes(true)
}

/** A short stable hash of a shader's text: the same code, the same name, in any process. */
export const hashOf = (code: string) => sha256(code).slice(0, 8)
