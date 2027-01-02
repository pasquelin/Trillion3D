import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../host/families.ts'
import type { Batch } from './batches.ts'
import type { Stands } from './poses/drawnFrom.ts'
import type { ModelSession } from './models/modelJoin.ts'
import type { Parts } from './assemblies/assemblyState.ts'
import type { createWorldAssemblies } from './assemblies/assemblies.ts'

/** The code of the run-time assemblies, the `assemblies` family's (`assemblies/assemblies.ts`). */
type AssembliesCode = { createWorldAssemblies: typeof createWorldAssemblies }
type Assemblies = ReturnType<typeof createWorldAssemblies>
/** The family that brings the code, as the shell asks it (`../host/onDemand.ts`):
 *  `families.assemblies`, another in a test. */
type AssembliesFamily = {
  get(): unknown
  waitArrival(
    holder: Held,
    tell: (held: Held, code: AssembliesCode) => void,
    paused: (held: Held) => void,
  ): void
}

/** What a world's assemblies hold before their code arrives: what they are made of, the family
 *  that brings it, the assemblies once made, and whether the world is gone. */
type Held = {
  parts: Parts
  family: AssembliesFamily
  made: Assemblies | undefined
  disposed: boolean
}

/** The code arrived: the assemblies are made, and every mesh the world seats by then joins its
 *  group as it stands now (`seated`), as each seat it took would have joined it — the batches'
 *  seats are the meshes seated, each in the batch it draws from. None for a world gone. Told once,
 *  by the one wait the world's assemblies set (`worldAssemblies`). */
function arrive(held: Held, code: AssembliesCode) {
  if (held.disposed) return
  const made = (held.made = code.createWorldAssemblies(held.parts))
  for (const [mesh, { batch }] of held.parts.batches.seats) made.seated(mesh, batch)
}

/** Whether a mesh seated in `batch` may join an assembly, now or once what keeps it out is lifted:
 *  its cut took its roots and is not dynamic — what the assemblies' own groups ask first
 *  (`assemblies/cells.ts`, `assemblyGroup`). One whose roots come later, or that turns static, is
 *  seated again then (`../contents.ts`, `followRooted`). */
const mayJoin = (batch: Batch) => !!batch.cut.runtime.roots && !batch.cut.dynamic

/** A refused round's pause ended (`waitArrival`'s `paused`): the family is asked again while the
 *  world stands and a mesh it seats may join an assembly — a static page seats every mesh once, and
 *  no seat would come to ask it. */
function pauseEnded(held: Held) {
  if (held.disposed) return
  for (const { batch } of held.parts.batches.seats.values())
    if (mayJoin(batch)) return void held.family.get()
}

/**
 * The run-time assemblies of a world (`assemblies/assemblies.ts`), whose code is the `assemblies`
 * family's (`../host/families.ts`), fetched by the first mesh the world seats that may join one
 * (`mayJoin`): a page that seats none downloads none of it. No image waits on a merge — a cell
 * merges once quiet, its placements drawing themselves meanwhile — and none waits on the family
 * either, whose refusal is a notice, not an error (`aside`): until it arrives no
 * placement joins a group, no merged cell is live (`owns`), a step waits on nothing, and what moves
 * or leaves undoes nothing, there being nothing merged; once it arrives, every mesh seated then
 * joins its group, quiet from then (`arrive`). A family refused is asked again at the end of its
 * round's pause, while a mesh seated may join (`pauseEnded`), and by the next such seat.
 */
export function worldAssemblies(parts: Parts, family: AssembliesFamily = families.assemblies) {
  const held: Held = { parts, family, made: undefined, disposed: false }
  // Awaited from the start, fetching nothing (`waitArrival`): the first seat that may join asks
  // the family, and the end of a refused round's pause asks it again.
  family.waitArrival(held, arrive, pauseEnded)
  return {
    /** Whether `mesh` is the mesh a live merged cell is drawn by (`Assemblies.owns`). */
    owns: (mesh: Mesh) => held.made?.owns(mesh) ?? false,
    /** `mesh` is seated in `batch`: it joins its group, or leaves the one it was in; before the
     *  code arrived, the family is asked where the mesh may join one (`mayJoin`), and the mesh
     *  joins once it has (`arrive`). */
    seated(mesh: Mesh, batch: Batch) {
      if (held.made) held.made.seated(mesh, batch)
      else if (!held.disposed && mayJoin(batch)) family.get()
    },
    /** `mesh` no longer draws. */
    left: (mesh: Mesh) => held.made?.left(mesh),
    /** A session opened: each merged cell waits again on its mesh (`Assemblies.reopened`). */
    reopened: () => held.made?.reopened(),
    /** `node` moved, hid, showed or changed how it casts (`Assemblies.moved`). */
    moved: (node: Object3D) => held.made?.moved(node),
    /** `mesh` left and came back (`Assemblies.back`). */
    back: (mesh: Mesh, stands: Stands) => held.made?.back(mesh, stands),
    /** The run-time assembly `object` is placed in now (`Assemblies.of`): `null` before the code
     *  arrived, no placement having joined one. */
    of: (object: Object3D) => held.made?.of(object) ?? null,
    /** One step before a frame (`Assemblies.step`): true while something waits on a frame. */
    step: (session: ModelSession | undefined) => held.made?.step(session) ?? false,
    /** The world is gone (`runtime.ts`): its assemblies let go, none made after. */
    dispose() {
      held.disposed = true
      held.made?.dispose()
    },
  }
}
