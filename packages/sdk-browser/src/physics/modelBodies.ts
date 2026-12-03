import type { CookedParts } from './cooked/cookedObjects.ts'
import type { CookedPhysics } from '../../../sdk-core/src/physics/cooked.ts'
import type { SlotOwner } from './bodies/bodySlots.ts'
import { createCookedBodies } from './cooked/cookedBodies.ts'
import { createCookedSoftBodies } from './soft/cookedSoft.ts'
import type { Model } from './tiles/tilePlace.ts'

/** The bodies the compiled models in a scene declare, soft (`soft/cookedSoft.ts`) and rigid, opened,
 *  streamed with the cells that draw them, moved, refused and forgotten together, each by its
 *  model. */
export function createModelBodies(parts: CookedParts) {
  const softs = createCookedSoftBodies(parts)
  const rigid = createCookedBodies(parts)
  return {
    /** Opens the bodies `model` was `cooked` with, read until `signal` aborts: those its cells hold
     *  are made (`stream`). */
    open(model: Model, cooked: CookedPhysics, signal: AbortSignal) {
      softs.open(model, cooked.softBodies ?? [], signal)
      rigid.open(model, cooked.bodies ?? [], signal)
    },
    /** The bodies of `model`'s nodes its cells hold made, the others let go of, when the cells it is
     *  drawn by drew something else since the last look; a model no cell draws holds them all. */
    // Soft then rigid, each call written out: a model streamed or moved every frame makes no closure.
    stream(model: Model) {
      softs.stream(model)
      rigid.stream(model)
    },
    forget(model: Model) {
      softs.forget(model)
      rigid.forget(model)
    },
    moved(model: Model) {
      softs.moved(model)
      rigid.moved(model)
    },
    holds: rigid.holds,
    carry: rigid.carry,
    /** The worker refused the body `owner` holds: one of these leaves; any other is ignored. */
    refused(owner: SlotOwner) {
      if ('soft' in owner) softs.refused(owner)
      else if ('body' in owner) rigid.refused(owner)
    },
  }
}
