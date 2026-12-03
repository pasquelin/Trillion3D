/**
 * THE DEFORMATION AT A COMPACTION OF THE SESSION'S RANKS (`../../placement/ranks/rankMap.ts`),
 * between two images, while the old ranks stand. The records of the roots let go leave the
 * session's, those that stay and the tracks' are moved down the block in their order, their floats
 * as they were — this frame's and the last one's —, and every table by root or record follows them
 * (`SessionDeformation.renumber`): an animated root that stays moves on from its last pose, never
 * cold. The result blocks the roots let go held alone leave the float pool's list
 * (`setup.deformationBlocks`): given back to the pool's tail, which is laid out again over those
 * that stay once the lists follow (`placeDeformation`, whole), the rows, the placements' records and
 * the transparent spans pointed at them then. The block is sent at once, the records where they lie
 * now. O(roots + the floats kept), once a compaction.
 */
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { holdRanks } from '../../placement/ranks/rankMap.ts'
import { partitionBy } from '../../../../math/src/select.ts'

/** The deformation of `rt` follows every compaction of its ranks (see the module's note). */
export function holdDeformationRanks(
  rt: Pick<WebgpuPagesRuntime, 'layout' | 'vis' | 'setup' | 'gpu'>,
) {
  holdRanks(rt.layout, 'deformation', ({ roots }) => {
    const { deformation, concatPos } = rt.vis
    if (!deformation) return
    const letGo = new Set(deformation.renumber(rt.layout.selectionRoots, roots)),
      blocks = rt.setup.deformationBlocks
    blocks.length = partitionBy(blocks, blocks.length, (block) => !letGo.has(block))
    if (concatPos)
      rt.gpu.device?.queue.writeBuffer(concatPos, deformation.base * 4, deformation.frame.block)
  })
}
