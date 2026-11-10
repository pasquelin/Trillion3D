// AN ACTION'S MASK: the weight each track of its clip counts by — the bones it moves (`Action.bones`,
// each with every node under it, Unreal's branch filter of a layered blend per bone,
// `FAnimNode_LayeredBoneBlend`) times a weight per track (`Action.trackWeights`, Unreal's blend
// mask). Read again when another array is set to either, never per frame, and when a track of the
// action binds a node (`actionSlots.ts`), so a node added under the root late is masked as the others.
import type { Action } from './mixer.ts'
import type { Object3D } from '../object/object3d.ts'

/** The node a track named `node.field…` writes into, under `root`; `null` while it is not there. */
function trackNode(root: Object3D, name: string) {
  const node = name.slice(0, Math.max(0, name.indexOf('.')))
  return node ? (root.getObjectByName(node) ?? null) : root
}

/** Whether `node` or a node above it, up to `root`, bears a name of `bones`. */
function inBranch(node: Object3D, root: Object3D, bones: ReadonlySet<string>) {
  for (let at: Object3D | null = node; at; at = at === root ? null : at.parent)
    if (bones.has(at.name)) return true
  return false
}

/** An action's mask, and the arrays it was read from. */
type Mask = {
  bones: readonly string[] | null
  weights: ArrayLike<number> | null
  mask: Float32Array | null
}

/**
 * `action`'s weight per track of its clip, in its order; `null` when it masks nothing. Kept on the
 * action (`Action._mask`) until another array is set to `bones` or `trackWeights`, or a track of
 * it binds a node.
 */
export function maskOf(action: Action): Float32Array | null {
  const { bones, trackWeights } = action,
    kept = action._mask as Mask | undefined
  if (kept && kept.bones === bones && kept.weights === trackWeights) return kept.mask
  const read: Mask = { bones, weights: trackWeights, mask: null }
  action._mask = read
  if (!bones && !trackWeights) return null
  const tracks = action.clip.tracks,
    root = action.mixer.root,
    named = bones && new Set(bones),
    mask = new Float32Array(tracks.length)
  for (let t = 0; t < tracks.length; t++) {
    let weight = trackWeights ? (trackWeights[t] ?? 1) : 1
    if (named) {
      const node = trackNode(root, tracks[t].name)
      if (!node || !inBranch(node, root, named)) weight = 0
    }
    mask[t] = weight
  }
  return (read.mask = mask)
}
