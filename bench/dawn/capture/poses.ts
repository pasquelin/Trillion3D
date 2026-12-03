// The world's poses at a frame, as one digest (#1598): the camera and every node of the scene —
// what the clip posed, what the physics moved, a ragdoll's parts among them — by their world
// matrices, bit for bit, in the scene's own order. Two plays of a path that reach the same world at
// a frame bear the same digest there: a live play is held to its reference only where they do, and
// two live plays (`--ghost-aa`) must. The count of nodes leads it, so that a node one play made and
// the other did not reads at a glance.
import { createHash } from 'node:crypto'

/** A node as the digest reads it: its world matrix as last composed. */
type Posed = { matrixWorld: { elements: ArrayLike<number> } }

/** `nodes:digest` of the world matrices of the camera and of every node of the scene, in the order
 *  the scene walks them. */
export function posesDigest(world: {
  camera: Posed
  scene: { traverse(visit: (node: Posed) => void): void }
}) {
  const hash = createHash('sha256')
  let nodes = 0
  const add = ({ matrixWorld }: Posed) => {
    hash.update(new Uint8Array(Float64Array.from(matrixWorld.elements).buffer))
    nodes++
  }
  add(world.camera)
  world.scene.traverse(add)
  return `${nodes - 1}:${hash.digest('hex').slice(0, 32)}`
}
