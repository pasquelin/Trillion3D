// A pass's label read back to the code: the file and function that encode it, and the shaders that
// file imports. The engine names each pass by a string; this finds where the string lives, and —
// when it is a constant — the file that uses the constant to begin the pass. Paths are the
// checkout's own, relative to its root, never the machine's.
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { filesUnder } from '../../../scripts/git/repository-files.ts'
import { passKey } from '../report/summary.ts'

/** Where a pass is encoded: the checkout's file and line, its function, and its shader modules. */
export type PassSource = { file: string; line: number; fn: string | null; shaders: string[] }

/** The folders of the engine whose sources name passes. */
const FOLDERS = ['packages/sdk-browser/src', 'packages/sdk-core/src']
const SKIP = /\.(test|fixture)\.ts$|\.d\.ts$/
const BEGINS = /begin(Render|Compute)Pass/

/** Every engine source of `root`, as `[path relative to root, text]`. */
export function engineSources(root: string) {
  return FOLDERS.flatMap((folder) =>
    filesUnder(join(root, folder), (_, name) => SKIP.test(name)).flatMap(
      (path): [string, string][] =>
        path.endsWith('.ts') ? [[relative(root, path), readFileSync(path, 'utf8')]] : [],
    ),
  )
}

/** A pass label without the batch number and the engine's prefix: the string its code holds. */
export const labelStem = (name: string) => passKey(name).replace(/ \*$/, '')

/** A source's lines, split once however many labels are looked for in it. */
const split = new Map<string, string[]>()
const linesOf = (file: string, text: string) => {
  let lines = split.get(file)
  if (!lines) split.set(file, (lines = text.split('\n')))
  return lines
}

/** The function a line lies in: the nearest declaration above it, or null. */
function functionAt(lines: readonly string[], at: number) {
  for (let i = at; i >= 0; i--) {
    const found =
      /^\s*(?:export\s+)?(?:async\s+)?function\s*\*?\s*(\w+)/.exec(lines[i]) ??
      /^\s*(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?\(/.exec(lines[i]) ??
      /^\s{2,4}(?:async\s+|static\s+|private\s+)*(\w+)\s*\([^)]*\)\s*(?::[^{]*)?\{\s*$/.exec(
        lines[i],
      )
    if (found && !['if', 'for', 'while', 'switch', 'catch'].includes(found[1])) return found[1]
  }
  return null
}

/** The shader modules a source imports: its imports whose name or path says WGSL or shader. */
function shadersOf(text: string) {
  return [...text.matchAll(/import\s[^'"]*?from\s+['"]([^'"]+)['"]/g)]
    .map((found) => found[1])
    .filter((path) => /wgsl|shader/i.test(path))
}

const DEFINITION = /(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*['"`]/
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A constant the engine builds labels on: `export const PAGED_SHADOW_PASS_PREFIX = 'pagedShadow.'`. */
const PREFIX = /(?:const|let)\s+(\w+)\s*(?::[^=]+)?=\s*['"`]([\w ]+\.)['"`]/
/** A begin of a pass, the encoder's or a compute run's (`steps.pass(…)`, `lazyComputePass.ts`). */
const OPENS = /begin(?:Render|Compute)Pass|\.pass\(/

/** The prefix constants of each list of sources, `[value, name]`, read once a list. */
const prefixes = new WeakMap<readonly [string, string][], [string, string][]>()
function prefixesOf(sources: readonly [string, string][]) {
  let held = prefixes.get(sources)
  if (!held) {
    held = sources.flatMap(([, text]) =>
      [...text.matchAll(new RegExp(PREFIX, 'g'))].map(([, name, value]): [string, string] => [
        value!,
        name!,
      ]),
    )
    prefixes.set(sources, held)
  }
  return held
}

/** The line of `lines` that begins a pass labelled `constant`: a begin naming it, or naming a
 *  descriptor that holds it (`const PASS: GPUComputePassDescriptor = { label: CONSTANT }`); -1 for none. */
function opensWith(lines: readonly string[], constant: string) {
  const holder = new RegExp(`(?:const|let)\\s+(\\w+)[^=]*=\\s*\\{\\s*label:\\s*${constant}\\b`)
  const names = [constant, ...lines.flatMap((line) => holder.exec(line)?.slice(1, 2) ?? [])]
  const naming = names.map((held) => new RegExp(`\\b${held}\\b`))
  return lines.findIndex((line) => OPENS.test(line) && naming.some((held) => held.test(line)))
}

/** Where a pass labelled `constant` is begun (`opensWith`): in `home`, the file that defines it, or,
 *  when it is `exported`, in a file of `sources` that imports it; null where none begins one. */
function openerOf(
  sources: readonly [string, string][],
  constant: string,
  home: readonly [string, string],
  exported: boolean,
): PassSource | null {
  const imports = new RegExp(`import\\s*(?:type\\s*)?\\{[^}]*\\b${constant}\\b`)
  const others = exported
    ? sources.filter(([file, text]) => file !== home[0] && imports.test(text))
    : []
  for (const [file, text] of [home, ...others]) {
    const lines = linesOf(file, text),
      at = opensWith(lines, constant)
    if (at >= 0) return { file, line: at + 1, fn: functionAt(lines, at), shaders: shadersOf(text) }
  }
  return null
}

/** The ends of `stem` after each prefix constant it starts with, `[constant, end]`. */
const builtOn = (sources: readonly [string, string][], stem: string) =>
  prefixesOf(sources)
    .filter(([value]) => stem.startsWith(value) && stem.length > value.length)
    .map(([value, prefix]): [string, string] => [prefix, stem.slice(value.length)])

/** Where one pass is encoded, among `sources`, or null. A line names the pass when it holds its
 *  label as a literal (`label: 'pagedShadow.afterRaster'`) or defines a constant with it, the label's own
 *  text or built on a prefix constant (`${PAGED_SHADOW_PASS_PREFIX}projection`); a label built from other
 *  parts (`${prefix}.cull`) is found by its last part in a label of the same folder. */
function sourceOf(sources: readonly [string, string][], name: string): PassSource | null {
  const stem = labelStem(name),
    built = builtOn(sources, stem)
  const spelled = [
    `['"\`](?:Trillion3D )?${escape(stem)}`,
    ...built.map(([prefix, end]) => `\`\\$\\{${prefix}\\}${escape(end)}`),
  ]
  const literal = new RegExp(`(?:${spelled.join('|')})(?:['"\`]| \\d|\\s?\\$\\{)`)
  const needles = [stem, ...built.map(([, end]) => end)]
  const [head, ...rest] = stem.split('.')
  const part = rest.length ? new RegExp(`label.*\\.${escape(rest.at(-1)!)}\\b`) : null
  const named = (line: string, file: string, byPart: boolean) =>
    byPart
      ? part !== null && file.includes(`/${head}/`) && part.test(line)
      : literal.test(line) && (/label/i.test(line) || DEFINITION.test(line))
  let fallback: PassSource | null = null
  for (const byPart of [false, true])
    for (const [file, text] of sources) {
      // A file that holds not even the label's stem (or its last part) names nothing: not split.
      if (byPart ? !text.includes(rest.at(-1) ?? stem) : !needles.some((n) => text.includes(n)))
        continue
      const lines = linesOf(file, text)
      const at = lines.findIndex((line) => named(line, file, byPart))
      if (at < 0) continue
      // A constant (`const TAA_PASS = '…'`): the encoder is a file that begins a pass with it.
      const constant = DEFINITION.exec(lines[at])?.[1]
      const exported = /^\s*export\b/.test(lines[at])
      const opener = constant && openerOf(sources, constant, [file, text], exported)
      if (opener) return opener
      const users = constant
        ? sources.filter(([, other]) => other.includes(constant) && BEGINS.test(other))
        : []
      const [userFile, userText] = users[0] ?? [file, text]
      const userLines = linesOf(userFile, userText)
      const line = users[0]
        ? userLines.findIndex((l) => l.includes(constant!) && !/^\s*import\b|=\s*['"`]/.test(l))
        : at
      const here: PassSource = {
        file: userFile,
        line: Math.max(0, line) + 1,
        fn: functionAt(userLines, Math.max(0, line)),
        shaders: shadersOf(userText),
      }
      // The file that begins a pass is the encoder; a mere mention is only a fallback.
      if (BEGINS.test(userText)) return here
      fallback ??= here
    }
  return fallback
}

/** The source of each pass name of `names`, found in `sources`; a name nothing holds is absent. */
export function findPassSources(sources: readonly [string, string][], names: readonly string[]) {
  const found = new Map<string, PassSource>()
  for (const name of names) {
    const source = sourceOf(sources, name)
    if (source) found.set(name, source)
  }
  return found
}
