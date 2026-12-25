/**
 * THE NODES BACK IN A WORLD'S SCENE (#1787): nobody hears what is written to a node while it is out.
 * As it enters, it is compared with what it is drawn from (`poses/drawnFrom.ts`): one that stands as
 * drawn keeps its rows and its place in a merged cell, so a pool of objects that turns each frame
 * sends and undoes nothing; any other is written as one moved in the scene. A node that leaves and
 * never comes back costs nothing here. A node the last take found gone, drawn still (`stays`), is
 * written whatever its rows say.
 *
 * Cost, for each node back: one comparison. An instanced mesh and a model's instances also read each
 * content written since they were last read, by any object, and a model that built nodes each node
 * written since: returns times writes, bounded by the journal's 4096. A node back in a group the
 * session composes has the whole group written and linked again: O(the group's children).
 */
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import { notePlacedAgain } from '../../placement/coplanar/placedAgain.ts'
import { isInstancedNode } from '../../scene/host/graph/kinds.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import type { ContentsState } from './contents.ts'
import { stays } from './contentsHeld.ts'
import { isModelInstances } from './models/modelInstances.ts'
import { graphNodeOf, pieceWaits } from './models/modelNodes.ts'
import { modelAbove } from './models/nodeRows.ts'

/** `node` entered the scene of `state`. The children it had at the last take, none for one not known:
 *  a node known left and came back since. */
export function entered(state: ContentsState, node: Object3D) {
  const { batches, poses, members, scene, assemblies } = state
  const before = members.entered(node),
    known = !!before,
    seat = batches.seats.get(node as Mesh)
  // Numbered by the next take where it is not known, which every image makes first.
  if (seat || members.meshes.has(node as Mesh)) notePlacedAgain(node)
  // A group the session composes, back with other children or moved since its link: linked again.
  poses.regrouped(node, before)
  if (!seat && !(isLoadedModel(node) && (known || stays(state, node)))) {
    // A node of a loaded model written while away: its model is written.
    const model = graphNodeOf(node) && modelAbove(node)
    const piece = model && poses.pieceWritten(model)
    if (piece) poses.moved(piece)
    if (model && pieceWaits(node)) poses.moved(node)
    return before
  }
  const placements = isInstancedNode(node) || isModelInstances(node)
  const stands = known
    ? poses.standsToDrawn(node, placements ? undefined : seat, rootedUnder(node, scene, true))
    : 'moved'
  if (stands !== 'drawn') poses.moved(node)
  const piece = poses.pieceWritten(node)
  if (piece) poses.moved(piece)
  assemblies.back(node as Mesh, stands)
  if (placements && (!known || poses.placementsWritten(node))) poses.instances(node, 0, Infinity)
  return before
}
