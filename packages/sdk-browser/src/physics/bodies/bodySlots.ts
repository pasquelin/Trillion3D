import { BODY_INDEX, engineId } from '../../../../sdk-core/src/physics/layout.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { Bodied } from './bodied.ts'
import type { CookedMadeBody, NodeMove } from '../cooked/cookedBodies.ts'
import type { CookedMade } from '../soft/cookedSoft.ts'
import type { RagdollPartControl } from '../ragdoll/ragdollTypes.ts'
import { createSimulatedIds } from '../simulatedIds.ts'
import { bodyMoves, type Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Model, Placed } from '../tiles/tilePlace.ts'
import type { BodyExtent } from './bodyFrame.ts'

/** Who holds a body slot: a page's mesh with the `physics` it was made with and the world `scale`
 *  it was made at, a moving one with the reach its shape lies within (`reachOf`), which a dynamic
 *  one's tiles are loaded around, and the box along its own axes it lies within (`extentOf`), which
 *  the grass reads it by (`bodiesNear`); a cooked
 *  tile of a model; a cooked soft body of one; a body one declares; or a part of a ragdoll
 *  (`../ragdoll/ragdollSession.ts`), which its contacts and the scene queries name its root by — a
 *  model, or any node holding skinned meshes —, the queries its part too (`partOf`). */
export type SlotOwner =
  | {
      mesh: Bodied
      physics: ObjectPhysics
      scale?: readonly [number, number, number]
      reach?: number
      extent?: BodyExtent
    }
  | { model: Model; tile: Placed }
  | { model: Model; soft: CookedMade }
  | { model: Model; body: CookedMadeBody }
  | {
      model: Object3D
      ragdoll: {
        _partOf(id: number): RagdollPartControl | null
        _struck(id: number, by: Object3D | null, report: (error: unknown) => void): void
      }
    }

/** The node a slot's owner stands for: a page's mesh, or the model of a cooked or ragdoll body. */
const nodeOf = (owner: SlotOwner) => ('mesh' in owner ? owner.mesh : owner.model)

/** Pushes onto `out` the engine id of every body of `ids` whose node is one of `nodes`. */
function bodiesOf(ids: SlotIds, nodes: ReadonlySet<Object3D>, out: number[]) {
  for (let index = 0, count = ids.count(); index < count; index++) {
    const owner = ids.at(index)
    if (owner && nodes.has(nodeOf(owner))) out.push(engineId(index, ids.generation[index]))
  }
}

/** The owners of the body slots, by engine id. */
type SlotIds = ReturnType<typeof createSimulatedIds<SlotOwner, Uint8Array>>

/** What an engine id names, read from the owner of its slot (`of`): each `null` once its body left
 *  that slot, so the id of a slot's earlier body names nothing. */
function namedBy(of: SlotIds['of']) {
  return {
    /** The mesh an engine id names, or `null`. */
    meshOf(id: number) {
      const owner = of(id)
      return owner && 'mesh' in owner ? owner.mesh : null
    },
    /** The `physics` the mesh's body an engine id names was made with, or `null`: the one its
     *  events are told to, whatever the mesh holds since — `null`, or another not made yet. */
    physicsOf(id: number) {
      const owner = of(id)
      return owner && 'mesh' in owner ? owner.physics : null
    },
    /** Whether the body an engine id names moves — any but a static one (`bodyMoves`) —, as the
     *  physics made it: a page's mesh's by the `physics` it was made with; a cooked body (dynamic,
     *  or kinematic as its model moves it), a cooked soft body and a ragdoll's part always; a
     *  cooked tile, static, never — nor an id that names nothing. */
    moves(id: number) {
      const owner = of(id)
      if (!owner) return false
      return 'mesh' in owner ? bodyMoves(owner.physics) : !('tile' in owner)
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
      return owner ? nodeOf(owner) : null
    },
    /** The part of a ragdoll an engine id names, or `null` for any other body. */
    partOf(id: number) {
      const owner = of(id)
      return owner && 'ragdoll' in owner ? owner.ragdoll._partOf(id) : null
    },
  }
}

/**
 * The one owner of each body slot, read by engine id (`createSimulatedIds`), so the id of a slot's
 * earlier body, in a tick or a ray's hit, names nothing. `meshes` is the page's column of it, by
 * slot, for the poses; `nested` the slots of a compiled model's bodies that move their node.
 * `heard`, where set, is told each body made or let go of, by its node and engine id: what a
 * possessed avatar's arm passes through follows it (`../character/avatarBodies.ts`), read by
 * `bodiesOf`.
 */
export function createBodySlots(size: number) {
  const ids = createSimulatedIds<SlotOwner, Uint8Array>(new Uint8Array(size))
  const meshes: (Bodied | null)[] = []
  const nested = new Map<number, NodeMove>()
  const { of } = ids
  const slots = {
    meshes,
    nested,
    generation: ids.generation,
    heard: null as ((node: Object3D, id: number, made: boolean) => void) | null,
    /** A free slot held by `owner`: its engine id. */
    take(owner: SlotOwner) {
      const id = ids.take(owner)
      meshes[id & BODY_INDEX] = 'mesh' in owner ? owner.mesh : null
      if ('body' in owner && owner.body.moves) nested.set(id & BODY_INDEX, owner.body.moves)
      slots.heard?.(nodeOf(owner), id, true)
      return id
    },
    /** Slot `index` given back: no id of it names anything until it is taken again. */
    release(index: number) {
      // A world with no avatar in hand reads nothing more.
      const owner = slots.heard ? ids.at(index) : null
      if (owner) slots.heard?.(nodeOf(owner), engineId(index, ids.generation[index]), false)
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
    ...namedBy(of),
    /** Tells the ragdoll whose part engine id `id` names that `by` struck it with a blow its
     *  reflexes answered (`Ragdoll.on('struck')`), what its handlers throw handed to `report`; a
     *  body that left since tells none. */
    struck(id: number, by: Object3D | null, report: (error: unknown) => void) {
      const owner = of(id)
      if (owner && 'ragdoll' in owner) owner.ragdoll._struck(id, by, report)
    },
    /** Pushes onto `out` the engine id of every body whose node is one of `nodes`: a page's mesh,
     *  a model's cooked tiles, bodies and soft bodies, a ragdoll's parts by its root. */
    bodiesOf: (nodes: ReadonlySet<Object3D>, out: number[]) => bodiesOf(ids, nodes, out),
  }
  return slots
}
