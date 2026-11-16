import { decomposeMatrix4 } from '../../../../math/src/matrix/matrix4Trs.ts'
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { quaternionRotator } from './armRotation.ts'
import type { ArmMount, ArmPose } from './springArm.ts'

/** The turn buffers of one `ArmTurn`. */
const turnBuffers = () => ({ rotator: new Float64Array(3), quaternion: new Float64Array(4) })

/** What a controller on a spring arm writes in place each frame: where the arm hangs (`mount`), the
 *  camera it places (`armPose`), a node's world pose read on the way (`node`), and the `armParent`
 *  last seen in a world (`seen`, `hangingFrom`). */
export function createArmBuffers() {
  const mount: ArmMount = { pivot: new Float64Array(3), look: turnBuffers(), parent: turnBuffers() }
  const armPose: ArmPose = {
    position: new Float64Array(3),
    orientation: new Float64Array(4),
    origin: new Float64Array(3),
  }
  const node = { position: new Float64Array(3), scale: new Float64Array(3) }
  return { mount, armPose, node, seen: { parent: null as Object3D | null } }
}

/**
 * The node the arm hangs from: `parent` (`armParent`), unless it was seen in a world and has left
 * it — a bone of a model taken out —: then none, the arm falling back to the body, as Unreal moves
 * the children of a destroyed component to the one above (`USceneComponent::OnComponentDestroyed`).
 * A node put back in a world is hung from again.
 */
export function hangingFrom(buffers: ReturnType<typeof createArmBuffers>, parent: Object3D | null) {
  if (!parent) return null
  const { seen } = buffers
  if (parent._link) seen.parent = parent
  else if (seen.parent === parent) return null
  return parent
}

/**
 * The arm hung from `node`, where the frame draws it (Unreal's attach parent): its parent turn is
 * the node's world turn — its rotator too where `turns` asks it (`ArmPlan.readsParent`, a pawn
 * taken) —, its pivot the node's world origin moved by `pivot` — a point in the node's frame, scaled
 * as the node is — or the origin itself with none.
 */
export function nodeMount(
  buffers: ReturnType<typeof createArmBuffers>,
  node: Object3D,
  pivot: readonly [number, number, number] | null,
  turns: boolean,
) {
  const { mount } = buffers,
    { position, scale } = buffers.node,
    { quaternion, rotator } = mount.parent
  node.updateWorldMatrix(true, false)
  decomposeMatrix4(node.matrixWorld.elements, position, quaternion, scale)
  if (turns) quaternionRotator(rotator, quaternion)
  if (!pivot) {
    for (let k = 0; k < 3; k++) mount.pivot[k] = position[k]
    return
  }
  rotateByQuaternion(
    mount.pivot,
    quaternion,
    pivot[0] * scale[0],
    pivot[1] * scale[1],
    pivot[2] * scale[2],
  )
  for (let k = 0; k < 3; k++) mount.pivot[k] += position[k]
}
