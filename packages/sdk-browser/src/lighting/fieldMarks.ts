import type { EngineContext } from '../session/engine/types.ts'
import type { ClusterRoot, PageRec } from '../geometry/selection/types.ts'
import { carriesField } from '../geometry/selection/collect.ts'
import { distanceFieldMeshes } from './distanceField/fieldsLoad.ts'

/** The pages of each of `roots` say whether their mesh has a distance field among `context`'s
 *  (`PageRec.distanceField`), and `moved` is told each root whose pages said otherwise. The
 *  placements of a source share its pages: the first one met writes them. */
export function markFields(
  { distanceFields }: Pick<EngineContext, 'distanceFields'>,
  roots: readonly ClusterRoot<PageRec>[],
  moved?: (root: ClusterRoot<PageRec>, rank: number) => void,
) {
  const meshes = distanceFieldMeshes(distanceFields)
  roots.forEach((root, rank) => {
    const source = root.pages[0]?.drawSource
    if (root.left || root.runtime || !source) return
    const carries = carriesField(source, !!meshes?.has(root.mesh!))
    if (carries === !!root.pages[0].distanceField) return
    for (const rec of root.pages) rec.distanceField = carries
    moved?.(root, rank)
  })
}
