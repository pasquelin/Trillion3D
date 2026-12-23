import type { SceneLink } from '../../../sdk-core/src/world/object/sceneLink.ts'

/** The scene link a world's runtime set, with the physics told of every change too; what else
 *  that link answers (the scene's `background`) is kept. A listener that is not the physics may
 *  hear the batches too (`posed`). */
export function physicsLink(
  link: SceneLink | null,
  physics: Omit<SceneLink, 'posed'> & { posed?: SceneLink['posed'] },
): SceneLink {
  return {
    ...link,
    flatWater: physics.flatWater ?? link?.flatWater,
    pose(node) {
      link?.pose(node)
      physics.pose(node)
    },
    // The physics places nodes by the batch, so it has no `posed` of its own; another listener may.
    posed(nodes) {
      link?.posed(nodes)
      physics.posed?.(nodes)
    },
    structure(node) {
      link?.structure(node)
      physics.structure(node)
    },
    entered(node) {
      link?.entered?.(node)
      physics.entered?.(node)
    },
    content(node) {
      link?.content(node)
      physics.content(node)
    },
    collision(node) {
      link?.collision?.(node)
      physics.collision?.(node)
    },
  }
}
