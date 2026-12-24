import type { WaterSurface } from '../../../../sdk-core/src/fluids/waterSurface.ts'
import type { WaterBodyOptions } from '../../../../sdk-core/src/fluids/waterBody.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { BlendGpuItem } from '../../blend/state.ts'
import { blendNodeOf, notDrawn } from '../../placement/hidden.ts'

/** A water item as what follows its waves reads it. */
export type WaterItem = Pick<
  BlendGpuItem,
  'bounds' | 'drawSource' | 'placement' | 'hidden' | 'surface'
>

/** The mesh of a water item, with what the water of a world gives it. */
export const waterNodeOf = (item: WaterItem) =>
  blendNodeOf(item) as
    (Object3D & { waves?: WaterSurface | null; waterBody?: WaterBodyOptions | null }) | undefined

/** The surface that carries a drawn water item, its waves and their clock; none for a hidden item or one nothing carries. */
export const carriedBy = (item: WaterItem) =>
  item.bounds && !notDrawn(item) ? (waterNodeOf(item)?.waves ?? undefined) : undefined
