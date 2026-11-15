// What a folder gate cannot see (`check:bundle-size`): a file of a feature the core must never hold
// (`NOT_IN_CORE`) moved out of its folders to a home the core holds leaves the folders clean and its
// bytes in the core. Every such move a change makes, from its base to its head, is judged: the core
// may hold it only as core by nature, named below with what in the core needs it — a move made to
// satisfy the folders, the same bytes kept, is refused by name. A cut takes the bytes out instead.
import { NOT_IN_CORE, covers } from '../build/core-sources.ts'
import { git } from '../git/git-paths.ts'

/**
 * The sources moved out of a feature the core must never hold that the core holds by nature, each
 * with what needs it: a deliberate byte decision, as a feature's `held` is. An entry whose source
 * the core no longer holds is stale, and refused.
 */
export const CORE_BY_NATURE: Readonly<Record<string, string>> = {
  // 416e042fbb, out of the fields by name (`sdk-core/src/world/fields/`).
  'sdk-core/src/runtime/placedOptions.js':
    'the world options each family holds beside its rules (`PLACED_IN`), which every world reads as its rules resolve at `createWorld` (`session/world/ruledSwitches.ts`)',
  // 89fe58e332, out of the instruments (`sdk-browser/src/diagnostic/`).
  'sdk-browser/src/session/thrown.js':
    "the engine's one way to say an error it goes on past (`reportUncaught`), called by the frame scheduler, the session handle and the interactive session",
}

/** A source's path under `dist`, of a repository path. */
const sourceOf = (path: string) => path.replace(/^packages\//, '').replace(/\.ts$/, '.js')

/** The renames from `base` to the head, each its path before and after. */
export function renamesSince(base: string, root = '.'): [string, string][] {
  return git(root, 'diff', '-M', '--name-status', '--diff-filter=R', `${base}...HEAD`)
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'))
    .map(([, from = '', to = '']): [string, string] => [from, to])
}

/** The lines the gate fails on: each move out of a feature into what the core holds (`holds`)
 *  not named core by nature, and each entry of `CORE_BY_NATURE` the core no longer holds. */
export function featureMoves(
  renames: readonly (readonly [string, string])[],
  holds: { has(source: string): boolean },
  byNature: Readonly<Record<string, string>> = CORE_BY_NATURE,
) {
  const lines: string[] = []
  for (const [from, to] of renames) {
    const was = sourceOf(from),
      now = sourceOf(to)
    const feature = NOT_IN_CORE.find(({ under }) => covers(under, was))
    if (feature && !covers(feature.under, now) && holds.has(now) && !(now in byNature))
      lines.push(`CDN core holds ${now}, moved out of ${feature.name} (${was}): ${CUT}`)
  }
  for (const source of Object.keys(byNature))
    if (!holds.has(source)) lines.push(`CDN core no longer holds ${source}: ${STALE}`)
  return lines
}

/** What a move refused, and a stale entry, ask. */
const CUT = 'cut it, or name it core by nature'
const STALE = 'its core-by-nature entry is stale, remove it'
