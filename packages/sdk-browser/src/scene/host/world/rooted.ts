import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { hangsUnder } from '../../../../../sdk-core/src/world/object/hangsUnder.ts'
import type { MovedNodes } from './nodeMarks.ts'

/** True when `node` is rooted under `scene` — and, when `visibleOnly`, it and every ancestor up
 *  to the scene visible. A `null` scene is the top of the graph: every node is rooted under it, and
 *  `visibleOnly` asks whether the node and every node above it are visible. */
export function rootedUnder(node: Object3D, scene: Object3D | null, visibleOnly = false) {
  if (!visibleOnly) return scene === null || hangsUnder(node, scene)
  for (let walk: Object3D | null = node; walk; walk = walk.parent) {
    if (!walk.visible) return false
    if (walk === scene) return true
  }
  return scene === null
}

/**
 * Whether the rows under moved `node` are drawn — the scene itself, or every ancestor visible up
 * to `scene` —, `undefined` when it hangs under no `scene` — out of it, its rows are its world's to
 * let go (`../../../session/world/leaving.ts`) —, or `null` when an ancestor is in `moved`: that
 * one's subtree writes `node`'s rows, once. One climb; a bone under a moved bone stops at its
 * parent. The one rule of a batch of moved nodes: a world's rows
 * (`../../../session/world/poses/poses.ts`) and an image's moved roots
 * (`../../../frame/render/movedBatch.ts`) each walk a moved subtree once, in its topmost moved
 * node's turn.
 */
export function chainShown(node: Object3D, scene: Object3D, moved?: MovedNodes) {
  let shown: boolean | undefined = node === scene || undefined,
    chain = true
  for (let up = node.parent; up; up = up.parent) {
    if (moved?.has(up)) return null
    chain &&= up.visible
    if (up === scene) shown ??= chain
  }
  return shown
}

/** Whether `node` itself is drawn too (`chainShown`); `undefined` out of `scene`. */
export const shownUnder = (node: Object3D, scene: Object3D) =>
  (chainShown(node, scene) ?? undefined) && node.visible
