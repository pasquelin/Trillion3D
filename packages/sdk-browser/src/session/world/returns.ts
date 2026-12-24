/**
 * THE NODES THAT LEAVE A WORLD'S SCENE AND COME BACK (#1787): nobody hears what is written to a node
 * while it is out, and its world's version moves by the leave and the return alone. What each drawn
 * node stood as when it left is kept (`left`), and compared as it enters (`entered`): one back as it
 * stood keeps its rows and its place in a merged cell, so a pool of objects that turns each frame
 * sends and undoes nothing; any other is written as one moved in the scene. A node the last take
 * found gone, drawn still (`stays`), is written whatever it stood as: what it was told before it
 * left was never drawn.
 */
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { sameElements } from '../../../../math/src/matrix/matrixElements.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import { offsetSwitchesOf } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import {
  contentsWrittenSince,
  contentWrites,
} from '../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import { nodeCasting } from '../../visibility/shader/castingMark.ts'
import type { ContentsState } from './contents.ts'
import { stays } from './contentsHeld.ts'
import { isModelInstances } from './models/modelInstances.ts'

/** What a node's rows say of it, as it left: its world and that world's version, whether it was
 *  shown, how it cast and from how far, and the content writes counted then. */
type Stood = {
  world: Float64Array
  version: number
  shown: boolean
  casting: number
  distance: number
  writes: number
}

export function createReturns(state: ContentsState) {
  const { batches, poses, members, scene, assemblies } = state
  // By the node, held by the page alone: one that never comes back leaves nothing.
  const stood = new WeakMap<Object3D, Stood>()
  const seated = (node: Object3D) => batches.seats.has(node as Mesh) || poses.composes(node)
  /** Whether `node`, its world brought up to date, stands as it did when it left. */
  const standsAs = (was: Stood, node: Object3D) => (
    node.updateWorldMatrix(true, false),
    was.shown === rootedUnder(node, scene, true) &&
      was.casting === nodeCasting(node) &&
      was.distance === offsetSwitchesOf(node).maxDrawDistance &&
      sameElements(was.world, node.matrixWorld.elements)
  )
  return {
    left(node: Object3D) {
      if (!seated(node) && !isLoadedModel(node)) return
      node.updateWorldMatrix(true, false)
      stood.set(node, {
        world: Float64Array.from(node.matrixWorld.elements),
        version: node._worldVersion,
        shown: rootedUnder(node, scene, true),
        casting: nodeCasting(node),
        distance: offsetSwitchesOf(node).maxDrawDistance,
        writes: contentWrites(),
      })
    },
    /** Whether `node` was known: it left and came back since the last take. */
    entered(node: Object3D) {
      const known = members.entered(node)
      const drawn = seated(node) || (isLoadedModel(node) && (known || stays(state, node)))
      const was = known ? stood.get(node) : undefined
      stood.delete(node)
      if (!drawn) return known
      const same = !!was && standsAs(was, node)
      if (!same) poses.moved(node)
      assemblies.back(node as Mesh, same ? was.version : undefined)
      // The writes noted meanwhile are walked for the nodes that hold placements alone.
      if (!isInstancedNode(node) && !isModelInstances(node)) return known
      if (!was || writtenSince(node, was.writes)) poses.instances(node, 0, Infinity)
      return known
    },
  }
}

/** Whether the content of `node` was written from count `from` on, or may have been. */
function writtenSince(node: Object3D, from: number) {
  let written = false
  const whole = contentsWrittenSince(from, (slot) => void (written ||= slot === node.index))
  return written || !whole
}
