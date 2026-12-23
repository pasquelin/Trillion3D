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

const isOther = (material: Material) => !isThinWater(material)

const someSurface = ({ material }: Mesh, is: (material: Material) => boolean) =>
  Array.isArray(material) ? material.some(is) : is(material)

/** Whether one of the surfaces of `mesh` is a thin water. */
export const isThin = (mesh: Mesh) => someSurface(mesh, isThinWater)

/** Whether `material` casts a shadow: into the shadow maps (`castsIntoMaps`), or by its transparency
 *  (`asksTransparentShadow`). A thin water casts none. Read by the water's sight
 *  (`../sight/waterSight.ts`), and held here, in the core: the shadows' words on a material, which the
 *  renderer reads too, would else be a file of their own every scene fetches. */
export const materialCasts = (material: Material) =>
  !isThinWater(material) &&
  (castsIntoMaps({ transparent: material.transparent, frosted: castsFrosted(material) }) ||
    asksTransparentShadow(material))

type Switches = Pick<WorldSwitches, 'families' | 'held'>

/** Whether the world's thin water is drawn, by its module and its setting. */
export const thinDrawn = ({ families, held }: Switches) =>
  held.waterGate?.drawn !== false && families.thinWater.get('thinWater')

/** Whether the world's thin water is drawn and its fine ripples slide. */
export function thinRipples(switches: Switches) {
  const { thinWater } = switches.families
  return (
    thinDrawn(switches) &&
    thinWater.get('thinWaterRipples') &&
    thinWater.get('thinWaterRipplesStrength') > 0 &&
    thinWater.get('thinWaterRipplesSpeed') > 0
  )
}

/** Whether `mesh`, one of a world's water, is drawn moving, seen or not: by the waves that carry it,
 *  where they have a crest (`waved`), if one of its surfaces is drawn — any but a thin water, or one
 *  while the world draws it (`thin`) —; or, a thin water, by its ripples (`rippling`). */
export const meshMoves = (mesh: Mesh, waved: boolean, thin: boolean, rippling: boolean) =>
  (waved && !!mesh.waves && (thin || someSurface(mesh, isOther))) || (rippling && isThin(mesh))

/** Whether one of `meshes`, the water of a world at a `crest` of its waves, moves (`meshMoves`). */
export function waterMoves(meshes: ReadonlySet<Mesh>, crest: number, switches: Switches) {
  const waved = crest > 0,
    rippling = thinRipples(switches)
  if (!waved && !rippling) return false
  const thin = thinDrawn(switches)
  for (const mesh of meshes) if (meshMoves(mesh, waved, thin, rippling)) return true
  return false
}
