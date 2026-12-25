import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { startDistanceFieldPrograms } from './distanceField/frame.ts'
import { markFields } from './fieldMarks.ts'
import type { MeshLight } from './meshFiles.ts'
import { sceneHoldsImprints } from './surfaceAtlas/frame.ts'

/**
 * The scene's meshes give light back by `light` from the next image on (`createMeshFiles`): its
 * fields and imprints replace those the session held, in place. Each scene that places them reads
 * the roots again once, and places, composites or captures the placements that gained or lost
 * theirs alone; the clusters whose mesh gained or lost its field have their records written again.
 * Nothing is asked of an image after that one.
 */
function setMeshLight(rt: WebgpuPagesRuntime, { fields, imprints }: MeshLight) {
  const { context, layout } = rt
  context.distanceFields = fields
  context.meshImprints = imprints
  rt.distanceFields?.scene.meshes.setFields(fields)
  rt.surfaceAtlas?.placements.setImprints(imprints)
  markFields(context, layout.selectionRoots, (root, rank) => {
    const base = layout.placement.baseOfRoot[rank]
    if (base !== undefined)
      root.pages.forEach((rec, offset) => layout.clusters.rewritePage(base + offset, rec))
  })
  if (rt.gpu.device) startDistanceFieldPrograms(rt, rt.gpu.device, sceneHoldsImprints)
  rt.run.gate.resourcesChanged(CAUSE.distanceFieldBuilt)
}

/** What landed or left since the image before lights the one that begins (`MeshFiles.take`), and the
 *  cells of the world DAG the session draws by now: nothing, where neither moved. */
export function landMeshLight(rt: WebgpuPagesRuntime) {
  const { meshFiles, worldRoots } = rt.context
  // The images of one capture are lit alike: what lands meanwhile waits for the one after it.
  if (rt.signal.aborted || rt.run.lost || rt.capture.capturing) return
  const light = meshFiles?.take(worldRoots?.base)
  if (light) setMeshLight(rt, light)
}

/** The meshes' files `rt`'s context follows ask it an image as they land, and stop as it closes. */
export const bindMeshFiles = ({ context, signal, run }: WebgpuPagesRuntime) =>
  context.meshFiles?.bind(signal, () => run.gate.resourcesChanged(CAUSE.distanceFieldBuilt))
