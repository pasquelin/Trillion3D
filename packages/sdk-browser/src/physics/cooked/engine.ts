/**
 * The cooked part's light door to the rest of the engine: a compiled model's cooked collision read
 * (`cookedPhysics`), which the model surface's family reads, and the cooked records' types. The
 * records' declarations (`sdk-core/src/physics/cooked.ts`) stand at the core module's root until
 * the tree move joins them to this part (`check:module-borders`).
 */
export { cookedPhysics } from './cookedReads.ts'
export type {
  CookedPhysics,
  CookedSoftBody,
  CookedTile,
} from '../../../../sdk-core/src/physics/cooked.ts'
