import type { Object3D } from './object3d.ts'

/** The nodes a node made for itself — a terrain's drawn meshes, keepers and collision, a vehicle's
 *  sounds: drawn, solid, heard and picked as any, never written by a save or an export, which write
 *  the node that made them instead (`sdk-browser/src/session/saved/write.ts`, `writtenChildren`),
 *  nor copied by a clone of it (`objectCopy.ts`), whose maker makes its own again. */
const internals = new WeakSet<Object3D>()

/** Marks `node` as made by its parent for itself (`internals`). */
export function markInternal<T extends Object3D>(node: T) {
  internals.add(node)
  return node
}

/** True when `node` was made by its parent for itself (`markInternal`). */
export const isInternal = (node: Object3D) => internals.has(node)
