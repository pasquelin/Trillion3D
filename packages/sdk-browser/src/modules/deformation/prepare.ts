import { createSessionDeformation, deformsAny } from './session.ts'
import {
  prepareWebgpuGeometry,
  type VertexPoolGrowth,
} from '../../geometry/pages/pool/geometryPrepare.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { families } from '../../session/host/families.ts'
import { assignDeformationOutputs, followPooledBlocks, restOutputs } from './outputs.ts'
import { followBlendScene } from '../../blend/resources.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { holdDeformationRanks } from './deformationRanks.ts'
import { stopped } from '../../frame/io/lost.ts'
import { slotGateRuns } from '../../session/moduleGates.ts'

/**
 * A growth of the float pool (`prepareWebgpuGeometry`'s `grown`): its wider buffers and the
 * blocks' table re-placed after them replace the runtime's; the rows and spans that read the
 * moved deformation block are pointed at it again (`followPooledBlocks`), and so are the
 * transparent records, which name a placement's record (`followBlendScene`).
 */
function followPoolGrowth(rt: WebgpuPagesRuntime, device: GPUDevice, growth: VertexPoolGrowth) {
  Object.assign(rt.vis, growth)
  followPooledBlocks(rt)
  followBlendScene(rt, device)
  rt.run.gate.resourcesChanged(CAUSE.vertexPoolGrown)
}

/** Whether the deformation module lets the session `rt` deform: the world's word on its sessions
 *  (`EngineContext.deformationGate`), read as the session is prepared, as a source joins it and
 *  as it follows a turn (`followDeformationGate`); a session no world opened, a measurement's, has
 *  none and deforms. */
export const deformationOn = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  slotGateRuns(rt.context.deformationGate)

/**
 * The session's deformation made anew over its roots, in their order, as its preparation makes it:
 * the records of its roots behind the tracks of the banks they name, and the result blocks of their
 * pages (`assignDeformationOutputs`), which lie after the records in the float pool's tail;
 * `still`, its module off, a deformation at rest — no record, no track, no result —, each root's
 * pages read as they lie, at their rest pose. The roots a class move parked stay parked. The rows
 * of the transparent clusters are written again at their next draw. The tail is laid out by the
 * caller, once the code that reads it stands (`placeDeformation`).
 */
export function remakeDeformation(rt: WebgpuPagesRuntime, still: boolean) {
  const { vis, layout, setup } = rt,
    roots = layout.selectionRoots
  const deformation = createSessionDeformation([], still)
  // Where the tail lies until the caller lays it out again: a turn that leaves its floats as they
  // were lays out nothing, and a compaction writes the block there (`holdDeformationRanks`).
  deformation.place(vis.deformation?.base ?? 0)
  vis.deformation = deformation
  setup.deformationBlocks.length = 0
  if (still) restOutputs(roots)
  else
    appendAll(setup.deformationBlocks, assignDeformationOutputs(roots, deformation.tracks.shared))
  deformation.append(roots)
  // A root a class move parked stays parked: no frame writes its record nor votes for it, and it
  // is drawn cold the frame it is drawn again (`SessionDeformation.retire`).
  for (let rank = 0; rank < roots.length; rank++)
    if (roots[rank].retired) deformation.retire(rank, true)
  if (vis.deformedEntries) vis.deformedEntries.stale = true
}

/**
 * The stage's pipelines asked of `device` as soon as a need of them is known, `deforms` saying it:
 * its code fetched (`families.deformation`), then its pipelines built on the device
 * (`deformationStagesAhead`), nothing awaiting either — the prepare's steps and a joining source's
 * await the code and the compute where they need them (`families.deformation`,
 * `prepareDeformationCompute`), and find the pipelines built or building on the device. A refusal
 * is theirs to say. Nothing is asked while the module is off for the session `rt`
 * (`deformationOn`).
 */
export function deformationAhead(
  rt: Pick<WebgpuPagesRuntime, 'context'>,
  device: GPUDevice,
  deforms: boolean,
) {
  if (!deforms || !deformationOn(rt)) return
  families.deformation
    .load()
    // The word read again as the code arrives: a stop written meanwhile builds nothing.
    .then((code) => deformationOn(rt) && code.deformationStagesAhead(device))
    .catch(() => undefined)
}

/**
 * The stage's compute, made once on `device` from `code` — the session's own by default, the code
 * being loaded only for work to deform (`deformsAny`) —, the session `rt` taking the code and the
 * compute together as it lands, where `stands()` still says it wants them — by default, the
 * session open and the module on, as the preparation's step asks it — and none stands on it yet:
 * a compute that lands for a session that no longer wants it — the module stopped, the session
 * closed while it was made — or beside one made meanwhile is given back at once, bound by no
 * encoder, so the session never holds a compute without its code, and its next start makes both
 * again; the module off or the session closed, the device lets go of the stage too
 * (`forgetDeformationStages`).
 */
export async function prepareDeformationCompute(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  code = rt.vis.deformationCode,
  stands: () => boolean = () => !stopped(rt) && deformationOn(rt),
) {
  const { vis } = rt
  if (!code || vis.deformationCompute) return
  const compute = await code.createDeformationCompute(device)
  if (vis.deformationCompute || !stands()) {
    // Never taken, it was bound by no encoder: given back at once, no image to wait for.
    compute.dispose()
    // The module off or the session closed: the stage the compute was made of goes with it. A
    // compute refused beside one that stands, or for a deformation another turn made anew with the
    // module on, leaves the stage to the session that still deforms.
    if (!vis.deformationCompute && (stopped(rt) || !deformationOn(rt)))
      code.forgetDeformationStages(device)
    return
  }
  vis.deformationCode = code
  vis.deformationCompute = compute
}

/**
 * One setup for the deformation of every placement, sharing the vertex pool. A session that
 * deforms — a root with a record, a page with deformed results, a bank's track to play — first
 * awaits the family's code (`deformationCode.ts`), as its scene's other resources, before any
 * frame; one that does not loads none of it, and its pool holds no block. A session prepared while
 * the module is off (`deformationOn`) deforms nothing: its deformation is made at rest
 * (`remakeDeformation`), its roots drawn at their rest pose, and it follows the module's start as
 * it is told (`followDeformationGate`). The pool reads the session's deformation as it stands, made
 * anew by a turn.
 */
export async function prepareDeformationGeometry(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis, layout, setup } = rt
  vis.pooledDeformation?.table.destroy()
  vis.pooledDeformation = undefined
  vis.deformedEntries?.table?.destroy()
  vis.deformedEntries = undefined
  vis.geometryBlocks.clear()
  vis.deformationCode = undefined // a refused import below leaves no earlier prepare's code
  vis.deformationCompute = undefined
  holdDeformationRanks(rt)
  // The results of every deformed page of every placement, in the float pool's tail — the
  // blocks the placements playing a track share among them, kept by the session —, then the
  // records, which take each root's own results as it joins; none while the module is off.
  const on = deformationOn(rt)
  remakeDeformation(rt, !on)
  // Off: a stage its preparation's start asked ahead, built while the module ran, goes with it.
  if (!on) families.deformation.held()?.forgetDeformationStages(device)
  // The code its pool's tail is laid out by, held ahead of its compute: the preparation alone
  // holds one without the other, until its material step makes the compute.
  if (on && deformsAny(layout.selectionRoots))
    vis.deformationCode = await families.deformation.load()
  const code = vis.deformationCode
  Object.assign(
    vis,
    prepareWebgpuGeometry(
      device,
      setup.allPages,
      vis.geometryBlocks,
      () => vis.deformation,
      (growth) => followPoolGrowth(rt, device, growth),
      code?.pooledDeformationRows,
      setup.deformationBlocks,
    ),
  )
  // The placements' records name the deformation's record and their pages' results, now placed.
  layout.clusters.placementInfo.layOut(layout.selectionRoots.length)
}
