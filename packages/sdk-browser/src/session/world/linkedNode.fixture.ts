import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'

/** `node` (a new node by default) made a node in a world: what is added under it is in that world,
 *  and leaves it once taken out. */
export function linked<T extends Object3D>(node: T = new Object3D() as T) {
  node._link = { pose() {}, structure() {}, content() {}, posed() {} } as SceneLink
  return node
}
