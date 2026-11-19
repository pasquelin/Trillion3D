import type { Object3D } from './object3d.ts'
import { jsonCopy } from '../../runtime/jsonCopy.ts'
import { copyOffsetSwitches } from './offsetSwitches.ts'
import { storeOf } from '../fields/fieldCheck.ts'
import { isInternal } from './internalNode.ts'

/** The checked fields a copy takes, in the order it takes them: its name first, its flags after its
 *  pose, its render order after its switches. */
const NAME = ['name'],
  FLAGS = ['visible', 'castShadow', 'castsShadowMaps', 'farField'],
  ORDER = ['renderOrder']

/** Writes `source`'s checked fields `fields` into `into`, each through its unchecked store
 *  (`storeOf`): the source's values were checked when they were written. */
function hold(into: Object3D, source: Object3D, fields: readonly string[]) {
  const from = source as unknown as Readonly<Record<string, unknown>>
  for (const field of fields) storeOf(into, field)!.call(into, from[field] as never)
}

/** `Object3D.copy`: writes `source`'s name, pose, matrices and flags into `into`, and a `clone` of
 *  each of its children unless told not to — each child keeps its own class, none a node made for
 *  itself (`markInternal`: its maker makes its own again). `userData` is copied as JSON, as a saved
 *  scene keeps it. */
export function copyObject<T extends Object3D>(into: T, source: Object3D, recursive: boolean): T {
  if (source === into) return into
  hold(into, source, NAME)
  into.up.copy(source.up)
  into.position.copy(source.position)
  into.rotation.order = source.rotation.order
  into.quaternion.copy(source.quaternion)
  into.scale.copy(source.scale)
  into.matrix.copy(source.matrix)
  into.matrixWorld.copy(source.matrixWorld)
  into.matrixAutoUpdate = source.matrixAutoUpdate
  into.matrixWorldNeedsUpdate = source.matrixWorldNeedsUpdate
  hold(into, source, FLAGS)
  copyOffsetSwitches(into, source)
  hold(into, source, ORDER)
  into.userData = jsonCopy(source.userData)
  if (recursive)
    for (const child of source.children) if (!isInternal(child)) into.add(child.clone())
  return into
}

/** `Object3D.getObjectByName`: `node` when it bears `name`, else the first node below that does,
 *  depth first. */
export function findByName(node: Object3D, name: string): Object3D | undefined {
  if (node.name === name) return node
  for (const child of node.children) {
    const found = child.getObjectByName(name)
    if (found) return found
  }
  return undefined
}
