import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { groundMesh, type GroundNamer } from '../../../physics/ground/engine.ts'
import { TRACK, TRACK_WORDS, type VehicleTracks } from './markStore.ts'

/** What names the body a wheel touches by its engine id (`Vehicle._host.meshOf`, `GroundNamer`)
 *  and says whether it moves (`Vehicle._host.moves`). */
export type BodyNamer = (NonNullable<GroundNamer> & { moves(id: number): boolean }) | null

/**
 * The ground wheel `w` of `tracks` touches, written into its track (`TRACK`): the body of engine id
 * `body` (`NO_INDEX`: none) named by its owner's host — its mesh kept (`VehicleTracks.grounds`,
 * `groundMesh`) —, at terrain rank `rank` (−1 for a body that is no terrain's), and whether it
 * moves. A body that moves — dynamic or kinematic, as the physics made it, a cooked one no mesh
 * names too (`host.moves`) — takes no strip: one laid on it would not follow it. Read once a body
 * and rank, where they change; what the ground keeps of a tyre is read each step from the mesh
 * kept (`readGroundMatter`, the track's ground words from `TRACK.body`).
 */
export function readGround(tracks: VehicleTracks, w: number, body: number, rank: number) {
  const { state } = tracks,
    host = tracks.owner._host,
    at = w * TRACK_WORDS
  state[at + TRACK.body] = body
  state[at + TRACK.rank] = rank
  state[at + TRACK.moving] = body !== NO_INDEX && host?.moves(body) ? 1 : 0
  tracks.grounds[w] = groundMesh(host, body)
}
