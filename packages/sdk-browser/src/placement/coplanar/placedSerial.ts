/**
 * THE ORDER OBJECTS WERE PLACED IN, which the coplanar layers read (`coplanarLayers.ts`): of two
 * objects of one plane and one `renderOrder`, the one placed later is drawn over. A node takes its
 * number as a world's members find it entered (`enteredWorld`, `../../session/world/members.ts`)
 * and keeps it while it stays: hidden, shown, seated on a row another let go, it stays where it was
 * placed, as it does moved to another parent between two images; removed, then added back in a later
 * one, it is placed again, after every other. Its roots join the session when their
 * geometry is ready, in whatever order the loads end, and read the number of what placed them,
 * never their rank: a row's placer — the loaded model a row of its file's mesh is written for
 * (`rowsPlacedBy`) —, else the model the object a row draws stands for (a placement's own object of
 * a mesh, `objectPlacedBy`), else the node they draw. Below that number, a second key: the rank of
 * the mesh in its file where a model placed it, then the row — a model's meshes, then its copies
 * or the instances of one mesh, in the order of their rows. A node that holds no number reads its
 * nearest ancestor's; one with none — in the scene before the world listened — takes one when its
 * root is first laid out; a root of neither node nor placer, which has no coplanar face, holds
 * none. One count
 * for every world: the numbers only compare, each exact.
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** The rows a mesh's rank leaves in the second key: every row index. */
const ROWS = 2 ** 32

let count = 0
const serials = new WeakMap<object, number>()
const placers = new WeakMap<object, readonly (Object3D | undefined)[]>()
const owners = new WeakMap<object, Object3D>()
/** The rows given another placer, kept by their placers, which the rows keep as they grow. */
const placerMoved = new WeakMap<object, Set<number>>()

/** `node` entered a world, or came back to one it had left: it is placed after every node placed before. */
export function enteredWorld(node: Object3D) {
  serials.set(node, ++count)
}

/** The rows `rows` are placed by `nodes`, row by row: a loaded model's, whose rows draw objects
 *  that never enter the world. Told again when the rows grow. */
export function rowsPlacedBy(rows: object, nodes: readonly (Object3D | undefined)[]) {
  placers.set(rows, nodes)
}

/** Row `row` of `rows` was given another placer: its root is looked at again
 *  (`placerMarks`), the number it reads with it. */
export function markPlacerMoved(rows: object, row: number) {
  const nodes = placers.get(rows)
  if (!nodes) return
  let held = placerMoved.get(nodes)
  if (!held) placerMoved.set(nodes, (held = new Set()))
  held.add(row)
}

/** The rows of `rows` given another placer since they were last taken out of it, each taken
 *  as its root is looked at again; none where no row of them ever was. */
export function placerMarks(rows: object) {
  const nodes = placers.get(rows)
  return nodes && placerMoved.get(nodes)
}

/** `object`, which never enters the world, stands for `node`: a placement's own object of a
 *  model's mesh, which reads its model's number. */
export function objectPlacedBy(object: object, node: Object3D) {
  owners.set(object, node)
}

/** The number of `node`, else of its nearest ancestor holding one, else a new one it takes when
 *  `fresh`, none otherwise: a look reads, never takes. */
function numberOf(node: Object3D, fresh: boolean) {
  for (let at: Object3D | null = node; at; at = at.parent) {
    const serial = serials.get(at)
    if (serial !== undefined) return serial
  }
  if (!fresh) return undefined
  serials.set(node, ++count)
  return count
}

/** What placed a root: its row's placer, else the model its row's object stands for, else the
 *  model its node stands for; none for a root of its node alone. */
function placerOf(
  node: object | undefined,
  rows?: { readonly sources?: readonly unknown[] },
  index = 0,
) {
  const placer = rows && placers.get(rows)?.[index]
  if (placer) return placer
  const object = rows?.sources?.[index]
  const owned = typeof object === 'object' && object ? owners.get(object) : undefined
  return owned ?? (node ? owners.get(node) : undefined)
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
  rows?: { readonly sources?: readonly unknown[] },
  index = 0,
  mesh = 0,
  fresh = false,
) {
  const placer = placerOf(node, rows, index),
    at = placer ?? node
  const serial = at ? numberOf(at, fresh) : fresh ? ++count : undefined
  if (serial === undefined) return false
  out[0] = serial
  out[1] = (placer ? mesh : 0) * ROWS + index
  return true
}

/** @internal The count the numbers start past, for the tests: none taken since reads it. */
export const placedCount = (from?: number) => (from === undefined ? count : (count = from))
