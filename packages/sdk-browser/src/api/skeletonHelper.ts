import { BufferAttribute } from '../../../sdk-core/src/world/buffer/attribute.ts'
import { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Group, type Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import type { ColorInput } from '../../../sdk-core/src/world/math/color.ts'
import type { LoadedModel } from '../session/world/models/loadedModel.ts'

/** Below this length a bone draws no segment: its node stands on its parent's. */
const SHORTEST = 1e-9
const AXIS = { x: 0, y: 0, z: 1 }

/** The bones of `model` between each node of its file and its parent's, as segments of one unit
 *  along z, sharing one geometry and one material: what `skeletonHelper` poses. */
function segments(model: LoadedModel, color: ColorInput) {
  const geometry = new Geometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 1]), 3))
  const material = new Material('line', { color })
  const held = new Set(model.skeleton.bones.map(({ index }) => index))
  const ends = (index: number) => model._nodeAt(index)?.node
  return model.skeleton.bones.flatMap(({ index, parent }) => {
    const [from, to] = [held.has(parent) ? ends(parent) : undefined, ends(index)]
    if (!from || !to) return []
    return [{ from, to, mark: new Mesh(geometry, material, 'lineSegments') }]
  })
}

/**
 * A line from each node of a loaded model's file to its parent's — its skeleton, as Unreal's
 * persona shows it —, posed where the model's own nodes stand (`getObjectByName`), so a clip, a
 * page or the physics moving them moves the lines at the next `update()`. The group follows the
 * model's world on the same call; a node a partition's cells place has no line.
 */
export function skeletonHelper(model: LoadedModel, color: ColorInput = 0x00ffff) {
  const bones = segments(model, color)
  const inverse = new Matrix4()
  const [a, b, along] = [new Vector3(), new Vector3(), new Vector3()]
  const local = (node: Object3D, out: Vector3) =>
    out.setFromMatrixPosition(node.matrixWorld).applyMatrix4(inverse)
  const group = Object.assign(new Group(), {
    update() {
      model.updateWorldMatrix(true, true)
      model.matrixWorld.decompose(group.position, group.quaternion, group.scale)
      inverse.copy(model.matrixWorld).invert()
      for (const { from, to, mark } of bones) {
        along.subVectors(local(to, b), local(from, a))
        const length = along.length()
        mark.visible = length > SHORTEST
        if (!mark.visible) continue
        mark.position.copy(a)
        mark.quaternion.setFromUnitVectors(AXIS, along.divideScalar(length))
        mark.scale.set(1, 1, length)
      }
    },
  })
  if (bones.length) group.add(...bones.map(({ mark }) => mark))
  group.update()
  return group
}
