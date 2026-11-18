// The shapes `rename-own-names.ts` and its report share: the map, a file's edit, the plan of a run.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Form, Group, Matcher } from './rename-matcher.ts'
import type { PathRenamer } from './rename-paths.ts'

/** A public name the map renames: what it is (a module, a setting family...), old and new. */
export type PublicName = { kind: string; from: string; to: string }

/** A key of a cooked format kept as it is: in every file, or only in the files whose paths start
 *  with one of `in` (`rename-kept.ts`). */
export type KeptKey = string | { key: string; in: readonly string[] }

/** `own-names-map.json`: see its `about`. */
export type RenameMap = {
  contentRoots: readonly string[]
  contentTypes: readonly string[]
  exclude: { paths: readonly string[]; keys: readonly KeptKey[] }
  folders: readonly Form[]
  files: readonly Form[]
  keep: readonly string[]
  identifiers: readonly Group[]
  public: readonly PublicName[]
}

export const loadMap = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as RenameMap

/** The gate that counts the names, the module that tells its cited symbols, its tests and its
 *  baseline: never touched, whatever the map says. */
export const NEVER = [
  'scripts/check/own-names-terms.ts',
  'scripts/check/own-names-allowed.ts',
  'scripts/check/check-own-names.ts',
  'scripts/check/cited-symbols.ts',
  'scripts/check/check-own-names.test.ts',
  'scripts/check/check-own-names-letters.test.ts',
  'scripts/check/own-names-allowed.test.ts',
  'scripts/check/own-names-hits.test.ts',
  'scripts/check/own-names-hits.ts',
  'scripts/check/check-own-names-baseline.json',
]

/** A place the gate allows to name a product (`ALLOWED` of `own-names-allowed.ts`). */
export type Allowed = { file: string; line?: RegExp }

/** A file's new content and what each step did to it. */
export type Edit = {
  from: string
  to: string
  text: string
  citations: number
  specs: number
  repoPaths: number
  partial: number
  names: number
  terms: Map<string, number>
}

/** What a run would do, nothing changed yet. */
export type Plan = {
  root: string
  map: RenameMap
  matcher: Matcher
  rename: PathRenamer
  files: string[]
  tracked: Set<string>
  /** Every content file's text before the rename. */
  texts: Map<string, string>
  moves: Form[]
  blocked: string[]
  edits: Edit[]
  /** The renames per term, in texts and paths. */
  terms: Map<string, number>
  unmatched: string[]
  /** What a second pass would change again: nothing, or the map is not idempotent. */
  repeat: string[]
  allowed: Allowed[]
  /** The names kept in every file for the cooked formats (`rename-kept.ts`). */
  kept: ReadonlySet<string>
}

/** A module of the tree at `root`, or null where it is missing or does not load. */
export async function importFrom(root: string, file: string) {
  const path = join(root, file)
  if (!existsSync(path)) return null
  try {
    return (await import(pathToFileURL(path).href)) as Record<string, unknown>
  } catch {
    return null
  }
}
