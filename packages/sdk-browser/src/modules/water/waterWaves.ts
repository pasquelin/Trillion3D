import { WaterSurface } from '../../../../sdk-core/src/fluids/waterSurface.ts'
import type { WaterBodyOptions } from '../../../../sdk-core/src/fluids/waterBody.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { BlendGpuItem } from '../../blend/state.ts'
import { blendNodeOf, notDrawn } from '../../placement/hidden.ts'

/** A water item as what follows its waves reads it. */
export type WaterItem = Pick<
  BlendGpuItem,
  'bounds' | 'drawSource' | 'placement' | 'hidden' | 'surface' | 'retired'
>

/** The mesh of a water item, with what the water of a world gives it. */
export const waterNodeOf = (item: WaterItem) =>
  blendNodeOf(item) as
    (Object3D & { waves?: WaterSurface | null; waterBody?: WaterBodyOptions | null }) | undefined

/** The flat surface of each item no waves carry, made once: at the top of the item's box. */
const flats = new WeakMap<WaterItem, WaterSurface>()

/** The surface of `item` where no waves carry it, at the time of its world's water, the world told it is drawn
 *  (`SceneLink.flatWater`); none for an item of no world, which has no such time. */
function flatOf(item: WaterItem, node: Object3D | undefined) {
  const water = node?._link?.flatWater
  if (!water) return undefined
  water.hold(node!)
  let flat = flats.get(item)
  if (!flat) flats.set(item, (flat = new WaterSurface({ level: 0, waves: [] })))
  return flat._flat(item.bounds![4]!, water.surface._drawnTime)
}

/** The surface that carries a drawn water item, its waves and their clock, flat where the page gave it none; none for a
 *  hidden item or one of no world without waves. */
export function carriedBy(item: WaterItem) {
  if (!item.bounds || notDrawn(item)) return undefined
  const node = waterNodeOf(item)
  return node?.waves ?? flatOf(item, node)
}

/** Whether the water of `item`, which `water` carries, runs on its world's time: the sea the page set, or a flat water
 *  of its own; not a surface the page made. */
export function onWorldTime(item: WaterItem, water: WaterSurface) {
  const world = waterNodeOf(item)?._link?.flatWater
  return !!world && (water === world.sea || water === flats.get(item))
}

/** Whether `a` and `b` are one water where they touch: the same surface, or two flat ones at one level. */
export const sameWater = (a: WaterSurface, b: WaterSurface) =>
  a === b || (!a.waveModel.count && !b.waveModel.count && a.level === b.level)
