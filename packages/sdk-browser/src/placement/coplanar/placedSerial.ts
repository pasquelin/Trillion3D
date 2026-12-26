/**
 * THE ORDER OBJECTS WERE PLACED IN, which the coplanar layers read (`coplanarLayers.ts`): of two
 * objects of one plane and one `renderOrder`, the one placed later is drawn over. A node takes its
 * number as a world's members find it entered (`enteredWorld`, `../../session/world/members.ts`)
 * and keeps it while it stays: hidden, shown, seated on a row another let go, it stays where it was
 * placed. Removed then added back, it is placed again, after every other; a mesh given another
 * parent too, where a loaded model moved between two images keeps its number.
 *
 * Its roots join the session when their geometry is ready, in whatever order the loads end, and
 * read the number of what placed them, never their rank: a row's placer — the loaded model a row
 * of its file's mesh is written for (`PlacementRows.placed`) —, else the model the object a row
 * draws stands for (a placement's own object of a mesh, `PlacedRow`), else the node they draw.
 * Below that number, a second key: the rank of the mesh in its file where a model placed it, then
 * the row — a model's meshes, then its copies or the instances of one mesh, in the order of their
 * rows. A node that holds no number reads its nearest ancestor's; one with none — in the scene
 * before the world listened — takes one when its root is first laid out; a root of neither node
 * nor placer, which has no coplanar face, holds none. One count for every world: the numbers only
 * compare, each exact.
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { PlacedRow } from '../../session/world/models/placedRows.ts'
import type { PlacementRows } from '../rows/rows.ts'
import { enteredWorld, serials } from './placedNodes.ts'

/** The number `node` takes now. */
const enter = (node: object) => enteredWorld(node).get(node)!

/** The rows a mesh's rank leaves in the second key: every row index. */
const ROWS = 2 ** 32

/** What the keys read of a root's rows. */
type PlacedRows = { readonly sources?: readonly unknown[]; readonly placed?: Placers }
type Placers = NonNullable<PlacementRows['placed']>

/** The placer each row had as it was last followed, by the rows' placers: held weakly, a model taken away while hidden being
 *  followed no more. */
const followed = new WeakMap<Placers, (WeakRef<object> | undefined)[]>()

/** Reads whether a row of `placed` was given another placer since it was last followed: its root is looked at again, the number
 *  it reads with it. The row's object tells nothing, the file's mesh being the same for both. The placers followed are found once,
 *  each row then costs one comparison. */
export function placerChanges(placed: Placers) {
  let before = followed.get(placed)
  if (!before) followed.set(placed, (before = []))
  const held = before
  return (row: number) => {
    const placer = placed[row]
    if (held[row]?.deref() === placer) return false
    held[row] = placer && new WeakRef(placer)
    return true
  }
}

/** The number of `node`, else of its nearest ancestor holding one, else a new one it takes when
 *  `fresh`, none otherwise: a look reads, never takes. */
function numberOf(node: Object3D, fresh: boolean) {
  for (let at: Object3D | null = node; at; at = at.parent) {
    const serial = serials.get(at)
    if (serial !== undefined) return serial
  }
  if (!fresh) return undefined
  return enter(node)
}

/** The model whose placement `object` stands for: a placement's own object of a mesh. */
const modelOf = (object: unknown) => (object instanceof PlacedRow ? object.model : undefined)

/** What placed a root: its row's placer, else the model its row's object stands for, else the
 *  model its node stands for; none for a root of its node alone. */
function placerOf(node: object | undefined, rows?: PlacedRows, index = 0) {
  const placer = rows?.placed?.[index]
  if (placer) return placer
  return modelOf(rows?.sources?.[index]) ?? modelOf(node)
}

/**
 * The keys a root drawing `node` from row `index` of `rows`, mesh `mesh` of its file, was placed
 * with, into `out`: its number (what placed it, see the module's note), then `mesh` and the row
 * where a model placed it, the row alone otherwise. A root whose number is none yet — neither its
 * node nor an ancestor holds one, or it has neither node nor placer — takes a new one when `fresh`
 * — it is laid out —, else is left as it is: false, `out` unwritten.
 */
export function placedSerial(
  out: Float64Array,
  node: Object3D | undefined,
  rows?: PlacedRows,
  index = 0,
  mesh = 0,
  fresh = false,
) {
  const placer = placerOf(node, rows, index),
    at = placer ?? node
  const serial = at ? numberOf(at, fresh) : fresh ? enter({}) : undefined
  if (serial === undefined) return false
  out[0] = serial
  out[1] = (placer ? mesh : 0) * ROWS + index
  return true
}
