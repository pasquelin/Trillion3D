import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../host/families.ts'
import type { Batch } from './batches.ts'
import type { ModelSession } from './models/modelJoin.ts'
import type { Parts } from './assemblies/assemblyState.ts'
import type { createWorldAssemblies } from './assemblies/assemblies.ts'

/** The code of the run-time assemblies, the `assemblies` family's (`assemblies/assemblies.ts`). */
type AssembliesCode = { createWorldAssemblies: typeof createWorldAssemblies }
type Assemblies = ReturnType<typeof createWorldAssemblies>

/** What a world's assemblies hold before their code arrives: what they are made of, the
 *  assemblies once made, whether their arrival is awaited, and whether the world is gone. */
type Held = {
  parts: Parts
  made: Assemblies | undefined
  waiting: boolean
  disposed: boolean
}

/** The code arrived: the assemblies are made, and every mesh the world seats by then joins its
 *  group as it stands now (`seated`), as each seat it took would have joined it — the batches'
 *  seats are the meshes seated, each in the batch it draws from. None for a world gone. */
function arrive(held: Held, code: AssembliesCode) {
  if (held.disposed || held.made) return
  const made = (held.made = code.createWorldAssemblies(held.parts))
  for (const [mesh, { batch }] of held.parts.batches.seats) made.seated(mesh, batch)
}

/** The family asked — again after a refused round —, its arrival awaited once (`arrive`). */
function ask(held: Held) {
  if (!held.waiting) {
    held.waiting = true
    families.assemblies.waitArrival(held, arrive)
  }
  families.assemblies.get()
}

/**
 * The run-time assemblies of a world (`assemblies/assemblies.ts`), whose code is the `assemblies`
 * family's (`../host/families.ts`), fetched by the first mesh the world seats: a page that seats
 * none downloads none of it. No image waits on a merge — a cell merges once quiet, its placements
 * drawing themselves meanwhile — and none waits on the family either: until it arrives no
 * placement joins a group, no merged cell is live (`owns`), a step waits on nothing, and what moves
 * or leaves undoes nothing, there being nothing merged; once it arrives, every mesh seated then
 * joins its group, quiet from then (`arrive`). A family refused is asked again by the next seat.
 */
export function worldAssemblies(parts: Parts) {
  const held: Held = { parts, made: undefined, waiting: false, disposed: false }
  return {
    /** Whether `mesh` is the mesh a live merged cell is drawn by (`Assemblies.owns`). */
    owns: (mesh: Mesh) => held.made?.owns(mesh) ?? false,
    /** `mesh` is seated in `batch`: it joins its group, or leaves the one it was in; before the
     *  code arrived, the family is asked, and the mesh joins once it has (`arrive`). */
    seated(mesh: Mesh, batch: Batch) {
      if (held.made) held.made.seated(mesh, batch)
      else if (!held.disposed) ask(held)
    },
    /** `mesh` no longer draws. */
    left: (mesh: Mesh) => held.made?.left(mesh),
    /** A session opened: each merged cell waits again on its mesh (`Assemblies.reopened`). */
    reopened: () => held.made?.reopened(),
    /** `node` moved, hid, showed or changed how it casts (`Assemblies.moved`). */
    moved: (node: Object3D) => held.made?.moved(node),
    /** One step before a frame (`Assemblies.step`): true while something waits on a frame. */
    step: (session: ModelSession | undefined) => held.made?.step(session) ?? false,
    /** The world is gone (`runtime.ts`): its assemblies let go, none made after. */
    dispose() {
      held.disposed = true
      held.made?.dispose()
    },
  }
}
