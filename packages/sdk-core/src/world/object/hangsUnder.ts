import type { Object3D } from './object3d.ts'

/** Whether `node` hangs under `root`, or is it. A node alive never hangs under one destroyed: a
 *  destroy invalidates every node under it. */
export function hangsUnder(node: Object3D, root: Object3D) {
  for (let walk: Object3D | null = node; walk; walk = walk.parent) if (walk === root) return true
  return false
}
