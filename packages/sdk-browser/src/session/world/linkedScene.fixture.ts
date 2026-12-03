// A scene of the world whose link reports every changed parent to its members, as the world's
// does: the members the tests of the world's contents read.
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { SceneLink } from '../../../../sdk-core/src/world/object/sceneLink.ts'
import { createWorldMembers } from './members.ts'
import { Scene } from './scene.ts'

/** A scene and the members its link reports to. */
export function linkedScene() {
  const scene = new Scene(),
    members = createWorldMembers(scene, () => {})
  scene._link = {
    pose: () => {},
    posed: () => {},
    structure: (parent: Object3D) => members.changed(parent),
    entered: (node: Object3D) => members.entered(node),
    content: () => {},
  } as SceneLink
  return { scene, members }
}
