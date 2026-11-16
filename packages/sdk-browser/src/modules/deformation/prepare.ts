import { createSessionDeformation, deformsAny } from './session.ts'
import {
  prepareWebgpuGeometry,
  type VertexPoolGrowth,
} from '../../geometry/pages/pool/geometryPrepare.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { families } from '../../session/host/families.ts'
import { assignDeformationOutputs, followPooledBlocks } from './outputs.ts'
import { followBlendScene } from '../../blend/resources.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { holdDeformationRanks } from './deformationRanks.ts'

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

/** The stage's code, awaited by a session that deforms (`deformationCode.ts`), kept once loaded. */
export async function loadDeformationCode(vis: WebgpuPagesRuntime['vis'], deforms: boolean) {
  if (deforms) vis.deformationCode ??= await families.deformation.load()
  return vis.deformationCode
}

/**
 * The stage's pipelines asked of `device` as soon as a need of them is known, `deforms` saying it:
 * its code fetched (`families.deformation`), then its pipelines built on the device
 * (`deformationStagesAhead`), nothing awaiting either — the prepare's steps and a joining source's
 * await the code and the compute where they need them (`loadDeformationCode`,
 * `prepareDeformationCompute`), and find the pipelines built or building on the device. A refusal
 * is theirs to say.
 */
export function deformationAhead(device: GPUDevice, deforms: boolean) {
  if (!deforms) return
  families.deformation
    .load()
    .then((code) => code.deformationStagesAhead(device))
    .catch(() => undefined)
}

/** The stage's compute, made once for a session whose code is loaded: the code is loaded only for
 *  work to deform (`deformsAny`). */
export async function prepareDeformationCompute(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { vis } = rt
  if (vis.deformationCode)
    vis.deformationCompute ??= await vis.deformationCode.createDeformationCompute(device)
}

/**
 * One setup for the deformation of every placement, sharing the vertex pool. A session that
 * deforms — a root with a record, a page with deformed results, a bank's track to play — first
 * awaits the family's code (`deformationCode.ts`), as its scene's other resources, before any
 * frame; one that does not loads none of it, and its pool holds no block.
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
  // The results of every deformed page of every placement, in the float pool's tail — the
  // blocks the placements playing a track share among them, kept by the session —, then the
  // records, which take each root's own results as it joins.
  vis.deformation = createSessionDeformation()
  holdDeformationRanks(rt)
  setup.deformationBlocks.length = 0
  appendAll(
    setup.deformationBlocks,
    assignDeformationOutputs(layout.selectionRoots, vis.deformation.tracks.shared),
  )
  vis.deformation.append(layout.selectionRoots)
  const code = await loadDeformationCode(vis, deformsAny(layout.selectionRoots))
  Object.assign(
    vis,
    prepareWebgpuGeometry(
      device,
      setup.allPages,
      vis.geometryBlocks,
      vis.deformation,
      (growth) => followPoolGrowth(rt, device, growth),
      code?.pooledDeformationRows,
      setup.deformationBlocks,
    ),
  )
  // The placements' records name the deformation's record and their pages' results, now placed.
  layout.clusters.placementInfo.layOut(layout.selectionRoots.length)
}
