import { boxIsEmpty, boxTransform } from '../../../math/src/geometry/box.ts'
import { allFinite } from '../../../math/src/scalar/allFinite.ts'
import { copyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { matrixWindingCw } from '../../../math/src/matrix/orientation.ts'
import { sameMatrixBits } from '../../../math/src/matrix/matrixElements.ts'
import { resized } from '../../../math/src/sequence/resized.ts'
import { readHostBox } from '../scene/host/world/bounds.ts'
import type { BlendGpuItem, WebgpuBlendState } from './state.ts'
import { spriteTurnBox } from '../geometry/dag/placement/rootReach.ts'
import { neverCulled } from '../visibility/shader/spriteWgsl.ts'
import { blendNodeOf } from '../placement/hidden.ts'
import type { WaterSurface } from '../../../sdk-core/src/fluids/waterSurface.ts'

/** The local box an item's triangles lie in, six bounds into `out` from `at`: its pages' box
 *  (`pageBox`) when known, else its geometry's; false, `out` untouched, when it knows neither. */
export function readItemBox(
  item: Pick<BlendGpuItem, 'pageBox' | 'sourceGeometry'>,
  out: Float64Array,
  at: number,
) {
  const local = item.sourceGeometry?.boundingBox
  if (item.pageBox) out.set(item.pageBox, at)
  else if (local) readHostBox(local, out, at)
  return !!(item.pageBox || local)
}

/**
 * World box of a transparent item, rebuilt from its LOCAL box (`readItemBox`) and the
 * matrix it carries — the source mesh's, never a snapshot. Nothing is baked at prepare: the
 * same function sets the first frame's box and the one that follows a move, so a box cannot
 * describe a placement other than the draw.
 *
 * A sprite's box is grown first, axis by axis, to hold its quad however it turns (`spriteTurnBox`).
 * `worldBox` is allocated once per item and never per frame. An empty or non-finite box drops
 * `bounds`: without a box, the frustum never rejects the item — a transparent does not vanish
 * because its bounds are doubtful.
 */
export function refreshBlendBounds(
  item: Pick<
    BlendGpuItem,
    'worldBox' | 'pageBox' | 'sourceGeometry' | 'matrix' | 'surface' | 'bounds'
  >,
) {
  const box = item.worldBox
  if (!box) return
  if (!readItemBox(item, box, 0)) {
    item.bounds = undefined
    return
  }
  // A sprite's quad turns past its box as far as its world's scale takes it: its box is grown, axis
  // by axis, to hold it (`spriteTurnBox`). One kept on screen is never culled by it.
  if (item.surface.sprite && !neverCulled(item.surface)) spriteTurnBox(item.matrix.elements, box)
  boxTransform(box, 0, box, 0, item.matrix.elements)
  item.bounds = !boxIsEmpty(box, 0) && allFinite(box) ? box : undefined
}

/** Whether more than its waves may move an item past its box at rest: bones, a morph, a soft body, vertices the page rewrites, or
 *  its material's offset. The frustum rejects no such water by its box; its order is still measured to the box's centre. */
export function outgrowsBox(item: Pick<BlendGpuItem, 'drawSource' | 'placement' | 'surface'>) {
  const node = blendNodeOf(item) as
    { skeleton?: object; morphTargetInfluences?: number[]; softSource?: object } | undefined
  return (
    !!item.drawSource?.dynamic ||
    !!node?.skeleton ||
    !!node?.morphTargetInfluences?.length ||
    !!node?.softSource ||
    item.surface?.graph?.outputs.worldPositionOffset !== undefined
  )
}

/** The world box of an item where its waves may carry it (`mesh.waves`), six bounds into `out` from `at`: its box at rest grown by the
 *  highest they reach up and down and the farthest they push a point aside, whatever their clock; false, `out` untouched, without a box. */
export function readWavedBox(
  item: Pick<BlendGpuItem, 'bounds' | 'drawSource' | 'placement'>,
  out: Float64Array,
  at: number,
) {
  const box = item.bounds
  if (!box) return false
  out.set(box, at)
  const node = blendNodeOf(item) as { waves?: WaterSurface | null } | undefined,
    waves = node?.waves?.waveModel
  if (!waves) return true
  for (let k = 0; k < 6; k++) {
    const reach = k % 3 === 1 ? waves.crest : waves.aside
    out[at + k] += k < 3 ? -reach : reach
  }
  return true
}

/**
 * World boxes of the transparent list, on a frame whose scene moved, taken again where they can
 * have moved. The matrices themselves are not copied: each item already reads its source mesh's. A
 * box reads its pose and its local box and nothing else, and `pageBox` is written once, so an item
 * whose sixteen doubles are bit for bit those of its last box (`boxPoses`) has that box: the
 * doubles, not the float32 numbers the GPU holds, as a move below their rounding still moves the
 * box. An item read off its geometry's box, which its owner may write in place, is taken again.
 * Which pose moved is read here rather than asked of a list of moved nodes: a write that moved none,
 * a light dimmed, names none, and a row or a composed child moves under no node. Each box taken
 * again has its key record marked for the next send (`keyStale`), and a winding is read only where
 * the pose can have moved and held for the plan (`planWindings`): the same doubles have the same
 * determinant. Returns whether a winding flipped, which only a new plan can follow.
 */
export function refreshBlendWorlds(
  blendState: Pick<
    WebgpuBlendState,
    'blendGpu' | 'boxPoses' | 'boxPosesHeld' | 'keyStale' | 'planWindings'
  >,
) {
  const items = blendState.blendGpu,
    count = items.length,
    known = blendState.boxPosesHeld,
    windings = (blendState.planWindings = resized(blendState.planWindings, count)),
    poses = (blendState.boxPoses = resized(blendState.boxPoses, count * 16)),
    stale = (blendState.keyStale = resized(blendState.keyStale, count))
  let flipped = false
  for (let i = 0; i < count; i++) {
    const item = items[i]
    // Let go for good, drawn never again, its boxes gone (`letGoForGood`): nothing of it is read.
    if (item.left) continue
    const pose = item.matrix.elements,
      at = i * 16
    if (item.worldBox && i < known && item.pageBox && sameMatrixBits(poses, pose, at)) continue
    const winding = +matrixWindingCw(pose)
    flipped ||= winding !== windings[i]
    windings[i] = winding
    if (!item.worldBox) continue
    refreshBlendBounds(item)
    copyMatrix4(poses, pose, at)
    stale[i] = 1
  }
  blendState.boxPosesHeld = count
  return flipped
}
