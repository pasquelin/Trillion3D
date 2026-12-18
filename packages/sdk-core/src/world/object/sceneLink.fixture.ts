/** A world's link, for a test, that records the content changes and the poses it hears. */
import type { SceneLink } from './sceneLink.ts'
import { Group } from './object3d.ts'

/** The fields `node` holds of its own past those of a group, sorted. */
export function ownKeys(node: object) {
  const own = Object.keys(new Group())
  return Object.keys(node)
    .filter((key) => !own.includes(key))
    .sort()
}

export function countingLink() {
  const heard: object[] = [],
    posed: object[] = []
  const link = {
    content: (node: object) => heard.push(node),
    pose: (node: object) => posed.push(node),
    structure() {},
  }
  return { link: link as unknown as SceneLink, heard, posed }
}
