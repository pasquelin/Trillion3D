/**
 * THE DEFORMATION MODULE STOPPED UNDER AN OPEN SESSION (`followDeformationGate`), outside any
 * frame: all the stage's code holds of the session given back, and its models held at their rest
 * pose. Part of the stage's code (`deformationCode.ts`): only a session whose code arrived holds
 * any of it — one that never deformed is made at rest by the renderer alone.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { holdReach } from '../../geometry/dag/placement/rootReach.ts'
import { noteDeformed } from '../../frame/render/movedGeometry.ts'
import { worldStretch } from '../../geometry/selection/rootWorld.ts'
import { remakeDeformation } from './prepare.ts'
import { placeDeformation } from './growth.ts'
import { releaseWavePages } from './wavePages.ts'
import { forgetDeformationStages } from './stages.ts'

/** Every root a deformation moved reaches nothing more: its bounds back to its rest box, for the
 *  CPU cut and the GPU's (`holdReach`), and its shadows staled over the most it reached
 *  (`noteDeformed`), as a record that moved stales them. */
function restReaches(rt: WebgpuPagesRuntime) {
  const roots = rt.layout.selectionRoots
  for (let rank = 0; rank < roots.length; rank++) {
    const root = roots[rank],
      before = root.reach ?? 0
    if (!root.deformReach) continue
    holdReach(rt, rank, 0)
    noteDeformed(rt, rank, before * worldStretch(root))
  }
}

/**
 * The session `rt` at rest: the stage's compute — its dispatch record, the banks' table and
 * buffers — and the transparent clusters' rows retired with the image that may still name them
 * (`retire`), and the stage's layouts and pipelines the session's device held let go
 * (`forgetDeformationStages`: a pipeline the device keeps for the engine, `pipelineCache.ts`, is
 * found made by the next start, never compiled again); every root's reach given back
 * (`restReaches`), and the boxes the waves held on a sea's pages (`releaseWavePages`); its
 * deformation made at rest (`remakeDeformation`), no record, no track and no result left, the
 * code dropped: no frame encodes the stage, its next start loads it again; and the float pool's
 * tail laid out again whole over none, by no code (`placeDeformation`) — the float-pool blocks'
 * table retired, the placements' records, the transparent spans and items pointed at their pages'
 * own vertices.
 */
export function restDeformation(rt: WebgpuPagesRuntime) {
  const { vis, gpu } = rt,
    compute = vis.deformationCompute,
    rows = vis.deformedEntries?.table
  if (gpu.device) {
    if (compute) retire(gpu.device, { destroy: () => compute.dispose() })
    if (rows) retire(gpu.device, rows)
    forgetDeformationStages(gpu.device)
  }
  vis.deformationCompute = undefined
  vis.deformedEntries = undefined
  restReaches(rt)
  if (vis.deformation) releaseWavePages(rt, vis.deformation)
  remakeDeformation(rt, true)
  // The code dropped before the tail is laid out: the pool keeps nothing of it (`noPooledRows`).
  vis.deformationCode = undefined
  placeDeformation(rt, true)
}
