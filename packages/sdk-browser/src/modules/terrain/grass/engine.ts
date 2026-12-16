/**
 * The terrain grass's light door to the rest of the engine: the handle and the options the
 * family's page word names, the varieties' defaults it publishes, and the world's blades the
 * sessions read (`GrassBladesStore`) with whether an image draws them (`grassBladesWanted`). Its
 * code loads behind the code families (`check:module-borders`).
 */
export type { TerrainGrass } from './grassCode.ts'
export type { TerrainGrassOptions } from './grassOptions.ts'
export type { GrassBladesEntry, GrassBladesStore, GrassPusherReads } from './bladesStore.ts'
export { drawnGrassBlades, grassBladesWanted } from './wanted.ts'
import type { PassSlot } from '../../../frame/slots/passSlot.ts'
import { grassBladesWanted } from './wanted.ts'

/** The grass blades' row of the pass slots: sown and drawn into the surfaces the resolve wrote
 *  (`writtenSurfaces`), before the decals by the table's order — a road's paint lies over the
 *  verge, never under it —, then cast into the pages the shadow maps cleared
 *  (`shadowPagesCleared`); a quiet view drawn again for them under the `grassBlades` term while
 *  the wind or a push moves them on the world's clock. It fills no resource of the lit program,
 *  owes no settling and publishes no metric: an image drawn while its code is on its way is the
 *  image of a terrain that grows no blade. */
export const GRASS_BLADES_SLOT: PassSlot = {
  family: 'grassBlades',
  points: ['writtenSurfaces', 'shadowPagesCleared'],
  term: 'grassBlades',
  wanted: grassBladesWanted,
}
export {
  GRASS_BLADE_DEFAULTS,
  GRASS_MODEL_DEFAULTS,
  GRASS_MODEL_DENSITY_MOST,
} from './varietyDefaults.ts'
