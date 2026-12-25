import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { carriesField } from '../geometry/selection/collect.ts'
import { startDistanceFieldPrograms } from './distanceField/frame.ts'
import { distanceFieldMeshes } from './distanceField/fieldsLoad.ts'
import type { MeshLight } from './meshFiles.ts'
import { sceneHoldsImprints } from './surfaceAtlas/frame.ts'

/**
 * The scene's meshes give light back by `light` from the next image on (`createMeshFiles`): its
 * fields and imprints replace those the session held, in place. Each scene that places them reads
 * the roots again once, and places, composites or captures the placements that gained or lost
 * theirs alone; the clusters whose mesh gained or lost its field have their records written again.
 * Nothing is asked of an image after that one.
 */
export function setMeshLight(rt: WebgpuPagesRuntime, { fields, imprints }: MeshLight) {
  const { context, layout } = rt
  context.distanceFields = fields
  context.meshImprints = imprints
  rt.distanceFields?.scene.meshes.setFields(fields)
  rt.surfaceAtlas?.placements.setImprints(imprints)
  const meshes = distanceFieldMeshes(fields)
  layout.selectionRoots.forEach((root, rank) => {
    const source = root.pages[0]?.drawSource
    if (root.left || root.runtime || !source) return
    const carries = carriesField(source, !!meshes?.has(root.mesh!)),
      base = layout.placement.baseOfRoot[rank]
    // Its placements share its pages' records: the first one met writes them.
    if (carries === !!root.pages[0].distanceField) return
    root.pages.forEach((rec, offset) => {
      rec.distanceField = carries
      if (base !== undefined) layout.clusters.rewritePage(base + offset, rec)
    })
  })
  if (rt.gpu.device) startDistanceFieldPrograms(rt, rt.gpu.device, sceneHoldsImprints)
  rt.run.gate.resourcesChanged(CAUSE.distanceFieldBuilt)
}
