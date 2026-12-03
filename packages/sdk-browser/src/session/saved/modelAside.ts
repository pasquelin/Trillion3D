// The nodes of a compiled model set to collide with nothing (`LoadedModel.setNodeCollision`), as a
// saved scene keeps them: each by its rank and its name, so that a file compiled again, which may
// number its nodes otherwise, sets the same node aside — found by its name where its rank names
// another —, and an entry that does not read is reported and left out, the scene read on.
import {
  nodesWithoutCollision,
  type LoadedModel,
  type ModelRecord,
} from '../world/models/loadedModel.ts'
import { boneRank } from '../world/models/modelSkeleton.ts'
import { log } from '../../diagnostic/events/log.ts'

/** A node set aside, as a saved scene keeps it: its rank in its file, and its name there (`''`
 *  for a node that bears none). */
export type SavedAside = {
  /** Its rank in its file. */
  rank: number
  /** Its name in the file; `''` for a node that bears none. */
  name: string
}

/** The name of the node of rank `rank` of `record`'s file; `''` for one that bears none, or none
 *  of the file's scene (a cell's). */
const nameAt = (record: ModelRecord, rank: number) => record.scene.nodes?.[rank]?.name ?? ''

/** The nodes `model` set aside, each by rank and name, in the order they were. */
export const savedAside = (model: LoadedModel): SavedAside[] =>
  nodesWithoutCollision(model).map((rank) => ({ rank, name: nameAt(model.record, rank) }))

/** The node `entry` names in `model`'s file: its rank where that node bears its name, else the
 *  first by rank of that name (`boneRank`: the ranks a partition's cells place, which the file's
 *  nodes hold no node at, passed over); `-1` for an entry that is no such pair, or a name none
 *  bears. */
function rankOf(model: LoadedModel, entry: unknown) {
  const { rank, name } = (entry ?? {}) as Partial<SavedAside>
  if (!Number.isInteger(rank) || rank! < 0 || typeof name !== 'string') return -1
  if (nameAt(model.record, rank!) === name) return rank!
  return name ? boneRank(model.record, name) : -1
}

/** Sets aside in `model` each node `entries` names (`rankOf`); one that does not read — no such
 *  pair, a node the file no longer has — is reported (`log.warn`) and left out, the others set. */
export function readAside(model: LoadedModel, entries: unknown) {
  if (entries === undefined) return
  if (!Array.isArray(entries))
    return log.warn('scene: a model’s nodes set aside are no list, left out', { entries })
  for (const entry of entries) {
    const rank = rankOf(model, entry)
    if (rank >= 0) model.setNodeCollision(rank, false)
    else log.warn('scene: a model node set aside does not read, left out', { entry })
  }
}
