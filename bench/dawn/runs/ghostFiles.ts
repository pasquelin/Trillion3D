// The folder of the ghost paths (#1598), `bench/dawn/runs/ghost/`: the paths' scenarios,
// `<path>.json`, and beside them what the bench keeps of a page's path, `<page>-<path>.<kind>.json` —
// its thresholds and its anchor. One rule tells them apart, read wherever the folder is: a scenario's
// name holds no dot; a kept file's names its kind.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

/** The folder of the ghost paths. */
export const GHOST_DIR = join(REPOSITORY_ROOT, 'bench', 'dawn', 'runs', 'ghost')

/** The kinds of file the bench keeps of a page's path beside the scenarios. */
export const KEPT_KINDS = ['thresholds', 'anchor'] as const
export type KeptKind = (typeof KEPT_KINDS)[number]

/** Where the file of `kind` of `page`'s path `path` is kept (`../report/ghostRun.ts`'s thresholds,
 *  `../report/ghostAnchor.ts`'s anchor). */
export const keptFile = (kind: KeptKind, page: string, path: string, dir = GHOST_DIR) =>
  join(dir, `${page}-${path}.${kind}.json`)

/** What a file of the folder is: a scenario, a kept file of one of the kinds, or neither (`null`:
 *  a test, a kind the bench does not keep). */
export function ghostFileKind(file: string): 'scenario' | KeptKind | null {
  const [, name, kind] = /^([^.]+)(?:\.([^.]+))?\.json$/.exec(file) ?? []
  if (!name) return null
  if (kind === undefined) return 'scenario'
  return (KEPT_KINDS as readonly string[]).includes(kind) ? (kind as KeptKind) : null
}

/** The files of the folder of `kind`, in its order. */
export const ghostFiles = (kind: 'scenario' | KeptKind, dir = GHOST_DIR) =>
  readdirSync(dir).filter((file) => ghostFileKind(file) === kind)
