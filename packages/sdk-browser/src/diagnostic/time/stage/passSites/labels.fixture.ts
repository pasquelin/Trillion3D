// The labels a pass site's alternatives give (`../passSites.fixture.ts`): a text is a label, and so
// is one around a parameter typed a number (a span); a text around another parameter waits to be
// read at each call of its function, once; a property held at run time is read where the tree's
// objects give it; what cannot be read is said at its place, never dropped.
import ts from 'typescript'
import type { Tree } from './program.fixture.ts'
import {
  holesOf,
  isWritten,
  once,
  written,
  type Hole,
  type Key,
  type Text,
  type Value,
} from './value.fixture.ts'
import { along, valueOf } from './values.fixture.ts'

/** A place of the sources: its path from the tree's root and its line. */
export interface Place {
  readonly file: string
  readonly line: number
}

/** A label as a pass site writes it: its text, a span the scan cannot know as `${}`. */
export interface WrittenLabel extends Place {
  readonly text: string
}

/** A pass site whose label the scan cannot read, and why. */
export interface UnreadSite extends Place {
  readonly why: string
}

/** A label that waits on a parameter (`hole`, one of the text's): the text it stands in, read again
 *  at each call of its function. */
export interface Waiting {
  readonly hole: Hole
  readonly text: Text
}

/** What the scan gathers: the labels, the sites it cannot read, the helpers still to read, and
 *  those it has already met. */
export interface Gathered {
  readonly labels: WrittenLabel[]
  readonly unread: UnreadSite[]
  readonly waiting: Waiting[]
  readonly seen: Set<string>
}

/** How many properties a parameter is read along, and how long a label grows, at most. */
const MAX_PATH = 6
const MAX_TEXT = 200

/** The place of `node`. */
export const placeOf = (node: ts.Node): Place => ({
  file: node.getSourceFile().fileName,
  line: node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1,
})

/** The values the objects of the tree give the property path `path` (a descriptor held at run
 *  time): each that names a property `path[0]`, read on along the rest; what none gives is left. */
const heldBy = (tree: Tree, path: readonly Key[]) =>
  once(tree.held, path.join('.'), [], () => {
    const [name, ...rest] = path
    return (tree.holders.get(String(name)) ?? []).flatMap((expr) =>
      along(tree, valueOf(tree, expr), rest).filter((v) => isWritten(v) || v.kind === 'absent'),
    )
  })

/** Whether the hole `hole` is a number: a parameter typed so, read itself. */
const numbered = ({ param, path }: Hole) =>
  !path.length && param.type?.kind === ts.SyntaxKind.NumberKeyword

/** Where the parameter `hole` stands in the sources, and the path read from it. */
const holeKey = ({ param, path, keys }: Hole) =>
  `${param.getSourceFile().fileName}:${param.pos}:${path.join('.')}${keys ? ':keys' : ''}`

/** The label a text `v` gives at `at`, gathered into `out`: itself — a span for each parameter
 *  typed a number —, or, around another parameter, a helper to read at the calls of its function
 *  (its first such parameter: the others are read in turn as the text comes back), each once. */
function gatherText(v: Text, at: Place, out: Gathered) {
  const hole = holesOf(v).find((one) => !numbered(one))
  const spelled = written(v)
  if (!hole) out.labels.push({ ...at, text: spelled })
  else if (hole.path.length > MAX_PATH || spelled.length > MAX_TEXT)
    out.unread.push({ ...at, why: `a label followed too far (${hole.path.join('.')})` })
  else {
    const pieces = v.pieces.map((piece) => (typeof piece === 'string' ? piece : holeKey(piece)))
    const seen = `${holeKey(hole)}\u0000${pieces.join('\u0000')}`
    if (!out.seen.has(seen) && out.seen.add(seen)) out.waiting.push({ hole, text: v })
  }
}

/** The label alternatives `values` a pass takes at `node`, gathered into `out`; a held property
 *  read where the tree's objects give it, unless `held` is off (it is that reading). */
export function gather(
  tree: Tree,
  node: ts.Node,
  values: readonly Value[],
  out: Gathered,
  held = true,
) {
  const at = placeOf(node)
  for (const v of values) {
    if (v.kind === 'absent') continue
    if (v.kind === 'text') gatherText(v, at, out)
    else if (v.kind === 'held' && held && v.path[0] !== 'label') {
      const found = heldBy(tree, v.path)
      if (found.some((one) => one.kind === 'text')) gather(tree, node, found, out, false)
      else
        out.unread.push({
          ...at,
          why: `held as ${v.path.join('.')}, which no object of the tree gives`,
        })
    } else if (v.kind === 'held') out.unread.push({ ...at, why: `held as ${v.path.join('.')}` })
    else out.unread.push({ ...at, why: v.kind === 'unknown' ? v.why : 'an object as a label' })
  }
}
