/**
 * THE DEFORMATION TAKES THE SOURCES ADDED TO THE SESSION (`addPlacements`, a growth of rows): the
 * placements a skeleton, morph weights, waves or a bank's track move, and the float geometries the
 * passes read in place of a quantized page. What the open built once — the stage's code and
 * compute, the records of the roots and of the tracks, the float pool's tail, the results of the
 * pages — is made for the content a session gains by the open's own functions, run on it:
 * - before the roots join (`prepareDeformationGrowth`): the code and the compute of a session
 *   opened with no deformation (`createDeformationCompute`), the float geometries of the pages
 *   placed in the pool's room (`place`, which grows it in place);
 * - between two images, once the roots hold their ranks (`joinDeformation`): the records behind
 *   the others' — those of the tracks of banks no record held yet first — and the result blocks
 *   (`SessionDeformation.append`, `assignDeformationOutputs`), the pool's tail made wider by
 *   doubling and drawn again for the records and the float-pool blocks of the pages
 *   (`extendGeometry`), the rows that read them pointed at them (`followPoolGrowth`).
 *
 * Cost of a source of A' placements bringing F' floats of records and P' float vertices:
 * O(A' + F' + P') written, the tail drawn again over the records held (O(F) words, a doubling of
 * the tail only when it is full, amortised O(1) a float).
 *
 * A TURN OF THE DEFORMATION MODULE is followed by the same functions, run on every root the
 * session holds (`followDeformationGate`): its deformation made anew, at rest or deforming, and the
 * pool's tail drawn again for it.
 */
import { deformationOn, prepareDeformationCompute, remakeDeformation } from './prepare.ts'
import { families } from '../../session/host/families.ts'
import { placeFloatPages } from '../../geometry/pages/pool/geometryPrepare.ts'
import type { MatrixElements } from '../../session/host/matrixElements.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { assignDeformationOutputs, restOutputs } from './outputs.ts'
import { deformsAny, type SessionDeformation } from './session.ts'
import { markWebgpuLost, stopped } from '../../frame/io/lost.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { trackOutcome } from '../../lighting/deferred/compileLedger.ts'
import { later } from '../../frame/scheduling.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'

/**
 * The session can move what `roots` bring, the float geometries of the `pages` that read them
 * placed in the pool: the stage's code loaded for them by the open's rule (`deformsAny`) and its
 * compute made when the session was opened with none — none while the module is off
 * (`deformationOn`), nor for a session at rest, whose start's restart takes every root joined
 * meanwhile —, the session taking both together as the compute lands, only while it still deforms
 * (`prepareDeformationCompute`): a stop written meanwhile leaves it neither. False where the device
 * or the pool refuses (no room).
 */
export async function prepareDeformationGrowth(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  roots: readonly ClusterRoot<PageRec>[],
  pages: readonly PageRec[],
) {
  const { vis } = rt
  // A session at rest — its start's restart under way — makes none: that restart's remake takes
  // every root joined meanwhile.
  const wanted =
    !vis.deformationCompute && !vis.deformation?.still && deformationOn(rt) && deformsAny(roots)
  const code = wanted ? await families.deformation.load() : undefined
  if (stopped(rt)) return false
  const deforms = () => !stopped(rt) && deformationOn(rt) && !vis.deformation?.still
  // No code asked, or switched off while it came: no stage nor compute is built only to be given
  // back — never the session's own code in place of the one not asked (`prepareDeformationCompute`).
  if (code && deforms()) await prepareDeformationCompute(rt, device, code, deforms)
  return !!vis.vertexPool && placeFloatPages(vis.vertexPool, pages)
}

/**
 * The records of the roots `added` join the session's, behind the others'; `firstRank` is the rank
 * of the first root in the cut. They join at rest where the session's deformation is — its module
 * off, or on with its start under way or refused —, and where the stage's code was not loaded for
 * them — their source prepared while the module was off, joining after it started —: while the
 * module runs, the session's deformation is then made again once the code arrived
 * (`followDeformationGate`).
 */
export function joinDeformation(
  rt: WebgpuPagesRuntime,
  added: readonly ClusterRoot<PageRec>[],
  firstRank: number,
) {
  const { deformation, deformationCode } = rt.vis
  if (!deformation) return
  if (deformation.ranks !== firstRank) throw new Error('DEFORMATION_RANKS')
  const atRest = deformation.still || (!deformationCode && deformsAny(added))
  // Each root's pages get results of their own, a row cloned from another's included, and the
  // blocks of the tracks they can play that no root of their page list made yet.
  if (atRest) restOutputs(added)
  else {
    const blocks = assignDeformationOutputs(added, deformation.tracks.shared)
    appendAll(rt.setup.deformationBlocks, blocks)
  }
  deformation.append(added, atRest)
  // At rest while the module runs — a refused start left it so, or its restart is under way, which
  // the follow leaves as it stands —: the session is made again once the code arrived.
  if (atRest && deformationOn(rt)) followDeformationGate(rt)
}

/**
 * The rows of a deformed placement are another buffer's (`rebound`, `placement/growth/growth.ts`): the
 * records and the result blocks that name a placement by its world follow it.
 */
export function rebindDeformedWorlds(
  rt: Pick<WebgpuPagesRuntime, 'vis' | 'setup'>,
  rebound: ReadonlyMap<MatrixElements, MatrixElements>,
) {
  rt.vis.deformation?.rebind(rebound)
  for (const { pool } of rt.setup.deformationBlocks) {
    const world = pool?.world && rebound.get(pool.world)
    if (world) pool!.world = world
  }
}

/**
 * The pool's tail drawn again for the records and the float-pool blocks of the session, once these
 * exist — `whole`, even where neither grew: a compaction of the ranks moved the records and let
 * blocks go (`deformationRanks.ts`), and the rows, the placements' records and the transparent
 * spans are pointed at where they lie now (`followPoolGrowth`). Fails the device when it refuses the
 * room: the host opens the session again, as it does for any refusal of the device.
 */
export function placeDeformation(rt: WebgpuPagesRuntime, whole = false) {
  const { vis } = rt
  if (!vis.extendGeometry) return
  const pooledRows = vis.deformationCode?.pooledDeformationRows
  if (!vis.extendGeometry([], pooledRows, whole))
    markWebgpuLost(rt, { reason: 'geometry-pool', message: 'GEOMETRY_POOL_DEVICE_LIMIT' })
}

/** The sessions whose deformation is made again for the module's start, each with the deformation
 *  the start was asked over: a turn that made another meanwhile asks its own
 *  (`followDeformationGate`). */
const restarting = new WeakMap<WebgpuPagesRuntime, SessionDeformation>()

/**
 * The session `rt`'s deformation made again for the module's start, once the stage's code and its
 * compute stand (`prepareDeformationCompute`), over every root it holds then — those that joined
 * while the code was on its way among them —, as its preparation makes it, and the pool's tail
 * drawn again for it (`placeDeformation`, whole): the frames meanwhile draw on at rest, and the one
 * after it deforms. Nothing is made where the session closed, the module stopped again or another
 * turn made its deformation anew before the code arrived: a compute that lands then is given back
 * at once, the session taking neither it nor its code (`prepareDeformationCompute`). It loops while
 * the session holds no compute — which it only ever holds with its code.
 */
async function restartDeformation(rt: WebgpuPagesRuntime, asked: SessionDeformation) {
  const { vis, gpu } = rt
  const stands = () => !stopped(rt) && deformationOn(rt) && vis.deformation === asked
  while (stands() && !vis.deformationCompute && deformsAny(rt.layout.selectionRoots)) {
    const code = await families.deformation.load()
    if (!stands() || !gpu.device) break
    await prepareDeformationCompute(rt, gpu.device, code, stands)
  }
  if (!stands()) return
  remakeDeformation(rt, false)
  placeDeformation(rt, true)
}

/** A refused restart of `rt` — its code's round, or its compute — followed again once the pause
 *  the families keep after a refused round passed (`RETRY_AFTER_CAP_MS`, `onDemand.ts`): the code's
 *  next round starts then, a compute is made again, and the models deform once both stand. The
 *  session held weakly: one closed meanwhile asks nothing, one whose module stopped follows that. */
function followAfterPause(rt: WebgpuPagesRuntime) {
  const held = new WeakRef(rt)
  later(() => {
    const session = held.deref()
    if (session) followDeformationGate(session)
  }, RETRY_AFTER_CAP_MS)
}

/** The start's restart of `rt` (`restartDeformation`), held where a page's read waits for it
 *  (`trackOutcome`): the image it reads deforms. Refused, it is said, the session left at rest, and
 *  asked again after the families' pause (`followAfterPause`): never left at rest until the
 *  module's word next moves. */
function askRestart(rt: WebgpuPagesRuntime, asked: SessionDeformation) {
  restarting.set(rt, asked)
  const over = () => {
    if (restarting.get(rt) === asked) restarting.delete(rt)
  }
  // The restart itself on the ledger, its outcome apart: a refused one is no landing, and owes a
  // page's read no image (`trackOutcome`). Over and asked again before it is said: a throw in what
  // says the refusal leaves no restart under way, nor the session at rest for good.
  trackOutcome(
    rt.gpu.device,
    restartDeformation(rt, asked),
    'swapped',
    'the deformation stage',
    over,
    (error: unknown) => {
      over()
      followAfterPause(rt)
      rt.diag.diagnosticFailure('deformation-unavailable', error)
    },
  )
}

/** Whether a restart of `rt` is under way (`askRestart`): a follow asks none meanwhile.
 *  @internal Read by deformationStop.test.ts. */
export const restartUnderWay = (rt: WebgpuPagesRuntime) => restarting.has(rt)

/**
 * The deformation module's word followed by the open session `rt` (`Engine.followDeformation`),
 * outside any frame, as its world's life tells it of a turn or of its opening
 * (`createDeformationLife`), as a source joins it at rest while the module runs, and once the pause
 * after a refused restart passed (`followAfterPause`). Off, a
 * session whose deformation is not at rest gives back all the stage's code holds of it and holds
 * its models at rest (`restDeformation`, the code's) — one whose code never arrived holds no more
 * of it than a stage its device may have built ahead, let go, and is only made at rest
 * (`remakeDeformation`), its image unchanged. On, a session whose
 * deformation is at rest, or holds roots that joined at rest, deforms them again: at once where
 * none deforms, else once the code arrived (`restartDeformation`). Returns whether the session's
 * image may change: the world then asks one.
 */
export function followDeformationGate(rt: WebgpuPagesRuntime) {
  const { deformation, deformationCode } = rt.vis
  if (!deformation || stopped(rt)) return false
  if (!deformationOn(rt)) {
    if (deformation.still) return false
    if (deformationCode) deformationCode.restDeformation(rt)
    else {
      remakeDeformation(rt, true)
      // A stage asked ahead, or for a compute still being made, goes with the module: never one
      // the code would be fetched for (`held`).
      if (rt.gpu.device) families.deformation.held()?.forgetDeformationStages(rt.gpu.device)
    }
    return !!deformationCode
  }
  if (!deformation.rested || restarting.get(rt) === deformation) return false
  if (!deformsAny(rt.layout.selectionRoots)) {
    remakeDeformation(rt, false)
    return false
  }
  askRestart(rt, deformation)
  return true
}
