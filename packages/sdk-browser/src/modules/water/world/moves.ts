import { isWaterGraph } from '../../../../../sdk-core/src/world/material/graph/outputs.ts'
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import {
  asksTransparentShadow,
  castsFrosted,
  castsIntoMaps,
} from '../../../materials/surface/transparentShadow.ts'
import type { WorldSwitches } from '../../../session/world/switches.ts'

const isThinWater = (material: Material) => isWaterGraph(material.graph?.outputs)

/** Whether one of the surfaces of `mesh` is a thin water. */
export const isThin = ({ material }: Mesh) =>
  Array.isArray(material) ? material.some(isThinWater) : isThinWater(material)

/** Whether `material` casts a shadow: into the shadow maps (`castsIntoMaps`), or by its transparency
 *  (`asksTransparentShadow`). A thin water casts none. Read by the water's sight
 *  (`../sight/waterSight.ts`), and held here, in the core: the shadows' words on a material, which the
 *  renderer reads too, would else be a file of their own every scene fetches. */
export const materialCasts = (material: Material) =>
  !isThinWater(material) &&
  (castsIntoMaps({ transparent: material.transparent, frosted: castsFrosted(material) }) ||
    asksTransparentShadow(material))

/** Whether the world's thin water is drawn, by its module and its setting, and its fine ripples slide. */
export function thinRipples({ families, held }: Pick<WorldSwitches, 'families' | 'held'>) {
  const { thinWater } = families
  return (
    held.waterGate?.drawn !== false &&
    thinWater.get('thinWater') &&
    thinWater.get('thinWaterRipples') &&
    thinWater.get('thinWaterRipplesStrength') > 0 &&
    thinWater.get('thinWaterRipplesSpeed') > 0
  )
}

/** Whether something moves `meshes`, the water of a world at a `crest` of its waves, seen or not:
 *  its waves, or the ripples of a thin one. */
export function waterMoves(
  meshes: ReadonlySet<Mesh>,
  crest: number,
  switches: Pick<WorldSwitches, 'families' | 'held'>,
) {
  if (crest > 0) return true
  if (thinRipples(switches)) for (const mesh of meshes) if (isThin(mesh)) return true
  return false
}
