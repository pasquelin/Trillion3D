/**
 * WHAT PLACED EACH OBJECT, as the world's members and its models write it: the core's half of the order the
 * coplanar layers read (`placedSerial.ts`, the renderer's, which says the order and reads these).
 */
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

let count = 0
/** The numbers taken, by node: read by `placedSerial`. */
export const serials = new WeakMap<object, number>()
export const placers = new WeakMap<object, readonly (Object3D | undefined)[]>()
/** The rows given another placer, kept by their placers, which the rows keep as they grow. */
export const placerMoved = new WeakMap<object, Set<number>>()

/** `at` takes the next number, after every one placed before; the number alone without it. */
export function takeNumber(at?: Object3D) {
  if (at) serials.set(at, ++count)
  else ++count
  return count
}

/** `node` entered a world, or came back to one it had left: it is placed after every node placed before. */
export const enteredWorld = (node: Object3D) => void takeNumber(node)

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

/** @internal The count the numbers start past, for the tests: none taken since reads it. */
export const placedCount = (from?: number) => (from === undefined ? count : (count = from))
