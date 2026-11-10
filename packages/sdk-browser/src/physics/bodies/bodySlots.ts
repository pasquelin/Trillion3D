import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Bodied } from './bodied.ts'
import type { CookedMadeBody, NodeMove } from '../cooked/cookedBodies.ts'
import type { CookedMade } from '../soft/cookedSoft.ts'
import { createSimulatedIds } from '../simulatedIds.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Model, Placed } from '../tiles/tilePlace.ts'

/** Who holds a body slot: a page's mesh with the `physics` it was made with and the world `scale`
 *  it was made at, a dynamic one with the reach its tiles are loaded around (`reachOf`); a cooked
 *  tile of a model; a cooked soft body of one; a body one declares; or a part of a ragdoll
 *  (`../ragdoll/ragdollSession.ts`), which its contacts and the scene queries name its root by — a
 *  model, or any node holding skinned meshes. */
export type SlotOwner =
  | {
      mesh: Bodied
      physics: ObjectPhysics
      scale?: readonly [number, number, number]
      reach?: number
    }
  | { model: Model; tile: Placed }
  | { model: Model; soft: CookedMade }
  | { model: Model; body: CookedMadeBody }
  | { model: Object3D; ragdoll: object }

/**
 * The one owner of each body slot, read by engine id (`createSimulatedIds`), so the id of a slot's
 * earlier body, in a tick or a ray's hit, names nothing. `meshes` is the page's column of it, by
 * slot, for the poses; `nested` the slots of a compiled model's bodies that move their node.
 */
export function createBodySlots(size: number) {
  const ids = createSimulatedIds<SlotOwner, Uint8Array>(new Uint8Array(size))
  const meshes: (Bodied | null)[] = []
  const nested = new Map<number, NodeMove>()
  const { of } = ids
  return {
    meshes,
    nested,
    generation: ids.generation,
    /** A free slot held by `owner`: its engine id. */
    take(owner: SlotOwner) {
      const id = ids.take(owner)
      meshes[id & BODY_INDEX] = 'mesh' in owner ? owner.mesh : null
      if ('body' in owner && owner.body.moves) nested.set(id & BODY_INDEX, owner.body.moves)
      return id
    },
    /** Slot `index` given back: no id of it names anything until it is taken again. */
    release(index: number) {
      ids.release(index)
      meshes[index] = null
      nested.delete(index)
    },
    of,
    /** What slot `index` holds now, whatever id asks. */
    at: ids.at,
    /** The `physics` slot `index`'s mesh was made with, or `null`. */
    physicsAt(index: number) {
      const owner = ids.at(index)
      return owner && 'mesh' in owner ? owner.physics : null
    },
    /** The mesh an engine id names, or `null`. */
    meshOf(id: number) {
      const owner = of(id)
      return owner && 'mesh' in owner ? owner.mesh : null
    },
    /** The model whose cooked tile or body an engine id names — a ragdoll's root for one of its
     *  parts —, or `null`. */
    modelOf(id: number) {
      const owner = of(id)
      return owner && 'model' in owner ? owner.model : null
    },
    /** The node an engine id names — a page's mesh, or the model of a cooked body —, or `null`. */
    objectOf(id: number) {
      const owner = of(id)
      return !owner ? null : 'mesh' in owner ? owner.mesh : owner.model
    },
  }
}
