/**
 * A SOURCE MOVES INTO OR OUT OF THE BLEND PASS INSIDE THE SESSION (#1286). A material written into
 * or out of blended (`../../frame/io/refreshMaterials.ts`), or a drawable given a created material
 * of the other class — or, drawn blended, another surface, which its copies wear — has each source
 * wearing it joined again: the join of a source (`joinWebgpuSource`) run on that same source and
 * rows, its records collected in the class its surface draws in now, its copies made or not by
 * that class, the programs that class needs compiled with no frame waiting for them. Its pages are
 * those its records already fill in the pool: none is read again, and the new records are resident
 * exactly where the old ones are. The old generation draws meanwhile; the two change hands in the
 * one step a join lands in, between two images (`classMoveSettle.ts`) — as the GPU scene adds and
 * removes primitives together before the frame that draws them (`FScene::UpdateAllPrimitiveSceneInfos`)
 * —: no image without the source, none with it twice.
 *
 * The last write wins: a move in flight reads the class its source asks when it ends — a later
 * write that asks another lets it go before the catalogue takes its pages (`LET_GO`), or has it
 * land left out —, and the source is moved again where it must be. A source the session lets go
 * of meanwhile is moved no more (`ClassMove.left`). What the session refuses — the device, the
 * catalogue, the pass — leaves the old class drawn and is said by name on the engine's diagnostic
 * channel (`material-class-move`). A session no material moved holds nothing of it; a write walks
 * the sources once; a move costs its source's records once per class and blended surface: the
 * move back draws the generation the source parked in that class again, no join
 * (`classMoveParked.ts`).
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import { wearsOneOf } from '../../geometry/pages/surface.ts'
import {
  blendMoves,
  isAssignment,
  SESSION_CLOSED as CLOSED,
  type AlphaChange,
} from '../engineSceneUpdates.ts'
import { shut } from '../growth/growthOf.ts'
import { joinWebgpuSource, LET_GO } from './webgpuAppend.ts'
import { blendRefusal } from '../../blend/growth.ts'
import { takeParked } from './classMoveParked.ts'
import {
  askAtLanding,
  classMovesOf,
  drawsAsWanted,
  liveRoot,
  pendingClassMoves,
  sameWant,
  sourcesJoining,
  tellClassKept,
  wantOf,
  type ClassMove,
} from './classMoves.ts'

/** Whether `alpha` may move a source between the passes, or give a blended one another surface:
 *  an assignment, or a mode written into or out of blended — not one between opaque and masked,
 *  nor a cutoff. */
export const movesPasses = (alpha: AlphaChange) => isAssignment(alpha) || blendMoves(alpha)

/** The sources a change that `movesPasses` reaches: those an assignment dresses, or those of the
 *  session wearing a surface it writes — drawn, or their first join on its way
 *  (`sourcesJoining`). */
export function classMoveWearers(rt: WebgpuPagesRuntime, alpha: AlphaChange) {
  if (isAssignment(alpha)) return [...alpha.meshes.keys()] as DrawSource[]
  const wearers = rt.context.draws.filter((draw) => wearsOneOf(draw, alpha.surfaces))
  for (const draw of sourcesJoining(rt)) if (wearsOneOf(draw, alpha.surfaces)) wearers.push(draw)
  return wearers
}

/** Each source `alpha` moves joins again in the class its surface draws in now (`askClassMove`);
 *  nothing is walked for a change that moves none. */
export function moveWebgpuClasses(rt: WebgpuPagesRuntime, alpha: AlphaChange) {
  if (!movesPasses(alpha)) return
  for (const source of classMoveWearers(rt, alpha)) askClassMove(rt, source)
}

/**
 * `source` joins again in the class it asks now, unless a join of it is in flight — which reads
 * what it asks when it ends: the last write wins —, or it draws so already. One not drawn yet — a
 * first join on its way, which may have collected its records before the write — is asked again
 * in the step its roots join (`askAtLanding`). One the blend pass cannot take keeps its class,
 * said by name.
 */
function askClassMove(rt: WebgpuPagesRuntime, source: DrawSource) {
  if (!source.rows || shut(rt) || !rt.gpu.device || pendingClassMoves(rt)?.has(source)) return
  const want = wantOf(rt, source),
    drawn = liveRoot(rt, source.rows)
  if (!want) return
  if (!drawn) return askAtLanding(rt, source, () => askClassMove(rt, source))
  if (drawsAsWanted(drawn, want)) return
  const refused = want.blend && blendRefusal(rt)
  if (refused) return tellClassKept(rt, source, refused)
  // The move back: the generation it parked in that class drawn again, no join.
  if (takeParked(rt, source, want)) return
  const move: ClassMove = { want, left: false, again: () => askClassMove(rt, source) }
  classMovesOf(rt).set(source, move)
  void joinGeneration(rt, rt.gpu.device, source, move)
}

/** Whether `move`'s generation waits among the roots that join at the next image: its settle,
 *  not its join's end, takes it out of the moves. */
const waiting = (rt: WebgpuPagesRuntime, move: ClassMove) =>
  !!move.generation && !!rt.growth?.roots.includes(move.generation.roots[0])

/**
 * The new generation of `source` joins (`joinWebgpuSource`), told whether a later write overtook it
 * or its source left. Landed, its settle takes it (`classMoveSettle.ts`). Else it leaves the moves
 * with the copies it made: a close says nothing; let go, its source is moved again where the last
 * write asks it; refused or thrown, the old class stays and the refusal is said by name.
 */
async function joinGeneration(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  source: DrawSource,
  move: ClassMove,
) {
  const answer = await joinWebgpuSource(rt, device, source, {
    overtaken: () => move.left || !sameWant(move.want, wantOf(rt, source)),
    collected: ({ roots }, copies) =>
      void (move.generation = { roots, copies, rows: source.rows! }),
  }).catch((error: unknown) => (waiting(rt, move) ? undefined : String(error)))
  if (answer === undefined) return
  const moves = classMovesOf(rt)
  if (moves.get(source) === move) moves.delete(source)
  // Its roots never join: the copies made for them leave the table keyed by their views.
  for (const root of move.generation?.roots ?? []) rt.setup.pagedBlendCopies.delete(root.world)
  if (answer === CLOSED) return
  if (answer !== LET_GO) return tellClassKept(rt, source, answer)
  // Overtaken: moved again where the last write asks it, unless its source left.
  if (!move.left) move.again()
}
