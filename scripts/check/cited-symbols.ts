// The backticked names a comment or a doc cites, told apart: a name of ours — one our code
// declares or uses, one of our files, one a library we read declares — or a symbol of another
// engine's sources: one of its source files, a class of its prefixes, a flag of its naming, a
// function or a property it named. The own-names gate counts those symbols
// (`check-own-names.ts`, its `foreign symbol` term); the rename deletes the citations it tells for
// sure (`../rename/rename-regions.ts`). Both read where a text speaks prose and where it holds code
// by `regionsOf`: comments, Markdown and sentences in strings are prose (a lone `VSM` there is a
// paged shadow map, not `PAGED_SHADOW`), the backticked words inside them code.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { gitPathsSync } from '../git/git-paths.ts'
import { isOwnSubmoduleFile } from '../git/repository-files.ts'
import { appendAll } from '../../packages/math/src/sequence/lists.ts'

/** A half-open range of a text. */
export type Span = readonly [start: number, end: number]

/** A text's comments (all of a Markdown file but its fenced code), its prose (comments without
 *  their backticked words, strings holding a space) and its string literals' contents. */
export type Regions = { comments: Span[]; prose: Span[]; strings: Span[] }

/** The parts of `start`..`end` outside backticked words. */
function outsideTicks(text: string, start: number, end: number): Span[] {
  const spans: Span[] = []
  let from = start
  for (const tick of text.slice(start, end).matchAll(/`[^`\n]*`/g)) {
    if (start + tick.index > from) spans.push([from, start + tick.index])
    from = start + tick.index + tick[0].length
  }
  if (from < end) spans.push([from, end])
  return spans
}

/** Where the string opened by the quote at `at` closes: its closing quote, or the line's end for
 *  a quote that is no template (a regular expression's quote left open stops there). */
function stringEnd(text: string, at: number, quote: string) {
  let k = at + 1
  while (k < text.length) {
    const ch = text[k]
    if (ch === '\\') k += 2
    else if (ch === quote || (ch === '\n' && quote !== '`')) return k
    else k++
  }
  return text.length
}

function codeRegions(text: string, quotes: string, comments: boolean): Regions {
  const regions: Regions = { comments: [], prose: [], strings: [] }
  for (let k = 0; k < text.length; k++) {
    const ch = text[k]!
    if (comments && ch === '/' && (text[k + 1] === '/' || text[k + 1] === '*')) {
      const close = text[k + 1] === '/' ? text.indexOf('\n', k) : text.indexOf('*/', k + 2)
      const end = close < 0 ? text.length : text[k + 1] === '/' ? close : close + 2
      regions.comments.push([k, end])
      appendAll(regions.prose, outsideTicks(text, k, end))
      k = end - 1
    } else if (quotes.includes(ch)) {
      const end = stringEnd(text, k, ch)
      regions.strings.push([k + 1, end])
      if (ch !== '`' && /\s/.test(text.slice(k + 1, end))) regions.prose.push([k + 1, end])
      k = end
    }
  }
  return regions
}

function markdownRegions(text: string): Regions {
  const regions: Regions = { comments: [], prose: [], strings: [] }
  let fenced = false
  let at = 0
  for (const line of text.split('\n')) {
    const end = at + line.length
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced
    else if (!fenced) {
      regions.comments.push([at, end])
      appendAll(regions.prose, outsideTicks(text, at, end))
    }
    at = end + 1
  }
  return regions
}

/** The regions of `text`, the content of `file`. */
export function regionsOf(text: string, file: string): Regions {
  if (file.endsWith('.md')) return markdownRegions(text)
  if (file.endsWith('.json')) return codeRegions(text, '"', false)
  return codeRegions(text, /\.[cm]?[jt]sx?$/.test(file) ? '\'"`' : '"', true)
}

/** The tree's own names: its files' names and the names its code declares; for the gate, also
 *  every name its code uses (`used`). A backticked name of ours is no citation. */
export type Known = {
  basenames: ReadonlySet<string>
  declared: ReadonlySet<string>
  used?: ReadonlySet<string>
}

/** A declaration's keyword and its name (`enum class EMotionType`, `class JPH_EXPORT Body`). */
const DECLARED =
  /\b(?:class|interface|type|enum(?:\s+class|\s+struct)?|function|const|let|var|struct|fn|trait|mod|namespace)\s+(?:[A-Z]+_EXPORT\s+)?([A-Za-z_]\w*)/g

/** Adds to `into` every name `text` declares. */
function addDeclared(text: string, into: Set<string>) {
  for (const found of text.matchAll(DECLARED)) into.add(found[1]!)
}

/** An identifier of code. */
const IDENTIFIER = /[A-Za-z_]\w*/g
/** A capital that opens a word of a camel identifier, past its first. */
const HUMP = /(?<=[a-z0-9])[A-Z]/g

/** Adds to `into` every identifier and word the code of `text`, the content of `file`, holds (its
 *  comments left out, its strings kept), and the end of each from one of its inner capitals:
 *  `rayTracedShadowsPointLights` gives `PointLights`. */
function addUsed(text: string, file: string, into: Set<string>) {
  let from = 0
  const take = (end: number) => {
    for (const [name] of text.slice(from, end).matchAll(IDENTIFIER)) {
      into.add(name)
      for (const hump of name.matchAll(HUMP)) into.add(name.slice(hump.index))
    }
  }
  for (const [start, end] of regionsOf(text, file).comments) {
    take(start)
    from = end
  }
  take(text.length)
}

/** The type declarations of the libraries our code runs on: the language's and the browser's, the
 *  WebGPU types, Node's. */
const TYPE_LIBRARIES = [
  'node_modules/typescript/lib',
  'node_modules/@webgpu/types',
  'node_modules/@types/node',
]

/** The declaration files under `folder`, at any depth; none where it is absent. */
function declarationFiles(folder: string) {
  if (!existsSync(folder)) return []
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.d.ts'))
    .map((file) => join(folder, file))
}

/** A file of code, whose names the gates read: a Markdown or a JSON file declares nothing. */
export const CODE_FILE = /\.(?:[cm]?ts|wgsl|rs|cpp|cc|hpp|h)$/

/** The folders whose content the own-names gate reads. */
const CONTENT_ROOT = /^(?:packages|scripts|tests|bench|docs)\//
/** Third-party sources, kept as their authors published them. */
const VENDORED = /^packages\/asset-compiler-rust\/vendor\//
/** Whether the own-names gate reads `file`'s content, its own files aside: code, Markdown or JSON
 *  under the content roots, vendored sources left out. The rename's report counts as the gate does. */
export const readsContent = (file: string) =>
  CONTENT_ROOT.test(file) &&
  (CODE_FILE.test(file) || /\.(?:md|json)$/.test(file)) &&
  !VENDORED.test(file)

/** Whether a submodule's `file` is our own code, read whole: the physics module's
 *  (Trillion3D-Physics, `isOwnSubmoduleFile`), the Jolt nested in it aside, a library's, read by
 *  its headers alone as any other submodule's. */
const isOwnSubmoduleCode = (file: string) => CODE_FILE.test(file) && isOwnSubmoduleFile(file)

/** The tree's own names: what the code of `texts` declares (a Markdown or a JSON file declares
 *  nothing), what its submodules' headers and its own physics module's code declare, and the
 *  names of its files and of its submodules' (a backticked `SpringPart.h` of the physics library
 *  is no citation). With `libraries`, the names the gate also takes for ours (`used`): every
 *  identifier and word the code of `texts` and of those submodule files holds, what the type
 *  libraries declare, and `libraries`, the names of the libraries and formats our docs cite. */
export function knownNames(
  root: string,
  files: readonly string[],
  texts: ReadonlyMap<string, string>,
  libraries?: Iterable<string>,
): Known {
  const declared = new Set<string>()
  const used = libraries && new Set<string>(libraries)
  for (const [file, text] of texts) {
    if (file.endsWith('.md') || file.endsWith('.json')) continue
    addDeclared(text, declared)
    if (used) addUsed(text, file, used)
  }
  let nested: string[] = []
  try {
    nested = gitPathsSync(['ls-files', '-z', '--recurse-submodules'], root)
  } catch {
    // A git without submodule listing: the tree's own names suffice.
  }
  const own = new Set(files)
  for (const file of nested) {
    const read = isOwnSubmoduleCode(file) || /\.(?:h|hpp)$/.test(file)
    // The tree's files are read from `texts`; the physics module's, which a caller lists among
    // `files` but may leave out of `texts`, still declare names.
    const listed = isOwnSubmoduleFile(file) ? texts.has(file) : own.has(file)
    if (listed || !read || !existsSync(join(root, file))) continue
    const text = readFileSync(join(root, file), 'utf8')
    addDeclared(text, declared)
    if (used) addUsed(text, file, used)
  }
  if (used)
    for (const folder of TYPE_LIBRARIES)
      for (const file of declarationFiles(join(root, folder)))
        addDeclared(readFileSync(file, 'utf8'), used)
  const basenames = new Set([...files, ...nested].map((file) => posix.basename(file)))
  return used ? { basenames, declared, used } : { basenames, declared }
}

/** A source file of another engine (`ShadowSetup.cpp:3346`), our own C++ files excepted. */
const SOURCE_FILE = /^(?:[\w.-]+\/)*([A-Z]\w*\.(?:cpp|usf|ush|h|hpp|inl))(?::[^`]*)?$/
/** A console variable (`r.Lumen.ScreenProbeGather 0`). */
const CONSOLE = /^r\.[A-Z]\w*(?:\.[\w*]+)*(?:[ \t=].*)?$/
/** A member named after its class: `::Slerp`, `.GetFraction`. */
const MEMBER = String.raw`(?:(?:::|\.(?=[A-Z]))~?\w+)*(?:\(\))?`
/** A class of its prefixes (`FQuat::Slerp`, `USpringArmComponent`, `TArray<…>`,
 *  `EMaterialDomain`, `FRandomStream.GetFraction`). */
const PREFIXED = new RegExp(String.raw`^([FUATE][A-Z][a-z]\w*)(?:<[^>]*>)?${MEMBER}$`)
/** A flag of its naming (`bDynamicPageInvalidation`). */
const FLAG = /^b[A-Z][a-z]\w*$/
/** A function, a class or a property of camel words (`GetFooBar`, `TargetArmLength`,
 *  `SequenceEditor.LinearCubicInterpolation`); a member read in lower case (`WebgpuRun.frame`) or a
 *  file (`ABeautifulGame.gltf`) is none. */
const CAMEL = new RegExp(String.raw`^([A-Z][A-Za-z0-9]*[a-z][A-Z][A-Za-z0-9]*)${MEMBER}$`)

/** Whether a backticked word cites another engine's source file, class or flag: never a name our
 *  code declares or uses — a parameter (`bAt`), a field (`bInv`), a model's name in a string. */
function citesSource(word: string, known: Known) {
  const file = SOURCE_FILE.exec(word)
  if (file) return !known.basenames.has(file[1]!)
  const named = PREFIXED.exec(word)?.[1] ?? (FLAG.test(word) ? word : null)
  return named !== null && !known.declared.has(named) && !known.used?.has(named)
}

/** Whether a backticked word cites another engine's source rather than a name of ours: a source
 *  file, a console variable, a prefixed class or a flag. */
export function isCitation(word: string, known: Known) {
  return CONSOLE.test(word) || citesSource(word, known)
}

/** Whether a backticked word is a symbol of another engine: a source file, a prefixed class or a
 *  flag it cites, or a name of camel words our code neither declares nor uses (`known.used`). */
export function isForeignSymbol(word: string, known: Known) {
  if (citesSource(word, known)) return true
  const name = CAMEL.exec(word)?.[1]
  return name !== undefined && !known.declared.has(name) && !known.used?.has(name)
}
