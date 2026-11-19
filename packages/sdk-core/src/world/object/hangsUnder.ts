import type { Object3D } from './object3d.ts'

/** Whether `node` hangs under `root`, or is it. A node alive never hangs under one destroyed: a
 *  destroy invalidates every node under it. */
export function hangsUnder(node: Object3D, root: Object3D) {
  for (let walk: Object3D | null = node; walk; walk = walk.parent) if (walk === root) return true
  return false
}

/** The top node of the tree `node` lies in: the scene it hangs under, a loaded model's graph, or
 *  itself where it has no parent. */
export function topOf(node: Object3D) {
  let top = node
  while (top.parent) top = top.parent
  return top
}

/** What each world holds of one kind, by its scene, found from any node of its tree (`topOf`): a
 *  world's tyre marks, its vehicle sounds. `hold` names the world's own for its scene, `of` the one
 *  of the world whose scene is the top of a node's tree — none out of a world. Held weakly: a scene
 *  let go lets its own go. */
export function heldByScene<T>() {
  const held = new WeakMap<object, T>()
  return {
    hold: (scene: object, value: T) => void held.set(scene, value),
    of: (node: Object3D) => held.get(topOf(node)),
  }
}
