import { NO_INDEX } from '../../../../../math/src/constants.ts'
import type { GroundNamer } from '../../../physics/body/engine.ts'
import { TRACK } from './markStore.ts'

/** What names the body a wheel touches by its engine id (`Vehicle._host.meshOf`, `GroundNamer`)
 *  and says whether it moves (`Vehicle._host.moves`). */
export type BodyNamer = (NonNullable<GroundNamer> & { moves(id: number): boolean }) | null

/**
 * The ground a wheel touches, written into its track at `at` (`TRACK`): the body of engine id
 * `body` (`NO_INDEX`: none) named by `host`, at terrain rank `rank` (−1 for a body that is no
 * terrain's), and whether it moves. A body that moves — dynamic or kinematic, as the physics made
 * it, a cooked one no mesh names too (`host.moves`) — takes no strip: one laid on it would not
 * follow it. Read once a body and rank, where they change; what the ground keeps of a tyre is read
 * each step (`readGroundMatter`, the track's ground words from `TRACK.body`).
 */
export function readGround(
  host: BodyNamer,
  body: number,
  rank: number,
  state: Float64Array,
  at: number,
) {
  state[at + TRACK.body] = body
  state[at + TRACK.rank] = rank
  state[at + TRACK.moving] = body !== NO_INDEX && host?.moves(body) ? 1 : 0
}
