// What a folder gate cannot see (`check:bundle-size`): a file of a feature the core must never hold
// (`NOT_IN_CORE`) moved out of its folders to a home the core holds leaves the folders clean and its
// bytes in the core. Every such move a change makes, from its base to its head, is judged: the core
// may hold it only as core by nature, in its feature's `held` with what in the core needs it — a
// move made to satisfy the folders, the same bytes kept, is refused by name. A cut takes the bytes
// out instead.
import { covers } from '../build/core-sources.ts'
import { NOT_IN_CORE, type NotInCore } from '../build/not-in-core.ts'
import { git } from '../git/git-paths.ts'

/** A source's path under `dist`, of a repository path. */
const sourceOf = (path: string) => path.replace(/^packages\//, '').replace(/\.ts$/, '.js')

/** The renames of the packages' files from `base` to the head, each its path before and after. */
export function renamesSince(base: string): [string, string][] {
  return git(
    '.',
    'diff',
    '-M',
    '--name-status',
    '--diff-filter=R',
    `${base}...HEAD`,
    '--',
    'packages',
  )
    .split('\n')
    .filter(Boolean)
    .map((line) => line.split('\t'))
    .map(([, from = '', to = '']): [string, string] => [from, to])
}

/** The lines the gate fails on: each move out of a feature of `groups` into what the core holds
 *  (`holds`) that the feature does not hold as core by nature. */
export function featureMoves(
  renames: readonly (readonly [string, string])[],
  holds: { has(source: string): boolean },
  groups: readonly NotInCore[] = NOT_IN_CORE,
) {
  const lines: string[] = []
  for (const [from, to] of renames) {
    const was = sourceOf(from),
      now = sourceOf(to)
    const feature = groups.find(({ under }) => covers(under, was))
    if (feature && !covers(feature.under, now) && holds.has(now) && !feature.held.includes(now))
      lines.push(
        `CDN core holds ${now}, moved out of ${feature.name} (${was}): cut it, or hold it in ` +
          'its feature as core by nature',
      )
  }
  return lines
}
