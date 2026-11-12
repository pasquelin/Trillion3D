import { oncePerDeviceKey } from '../gpu/core/oncePerDevice.ts'
import { blendLayoutEntries } from '../gpu/bind/blendBindEntries.ts'
import { grantsRectPictures } from '../gpu/core/rectPictures.ts'
import { objectShadowAtlasRead, type ObjectShadowAtlasRead } from '../gpu/core/objectShadowRead.ts'
import { grantsVertexTextures } from '../gpu/core/vertexTextures.ts'
import { grantsStageStorage } from '../gpu/core/stageStorage.ts'
import { OIT_STORAGE_BUFFERS } from './oit/oitResources.ts'
import { BLEND_VIEW_SIZE } from './viewLayout.ts'

/** The most storage buffers a pipeline drawn over the blend group binds in its fragment stage where the layers are not sorted: the
 *  group's eight (`blendLayoutEntries`, WebGPU's guarantee). The groups past it bind none there — a water exclusion volumes' table is a
 *  texture (`waterExclusionEntry`) —; the sorted layers' collect binds ten. */
const BLEND_FRAGMENT_STORAGE = 8

/**
 * Whether `device` grants the blends' fragment stage the shadow pool's edge bounds (`BLEND_SHADOW_EDGES_BINDING`), a storage buffer
 * past those its pipelines bind — the eight, or the sorted translucency's ten where they sort their layers (`sorts`, `grantsOit`): their
 * trace then answers a window from the bounds before its taps, as the projection's does; else it reads every tap.
 */
const grantsShadowEdges = (device: Pick<GPUDevice, 'limits'>, sorts: boolean) =>
  grantsStageStorage(device, 'fragment', (sorts ? OIT_STORAGE_BUFFERS : BLEND_FRAGMENT_STORAGE) + 1)

/** The layouts made with the shadow pool's edge bounds: the programs compiled on one declare them, the groups made on one bind them. */
const EDGE_LAYOUTS = new WeakSet<GPUBindGroupLayout>()

/** Whether `layout` holds the shadow pool's edge bounds (`grantsShadowEdges`). */
export const holdsShadowEdges = (layout: GPUBindGroupLayout | undefined) =>
  !!layout && EDGE_LAYOUTS.has(layout)

/** The entries each blend group layout was made of. */
const LAYOUT_ENTRIES = new WeakMap<GPUBindGroupLayout, readonly GPUBindGroupLayoutEntry[]>()

/** The entries the blend group layout `layout` was made of (`blendLayoutOf`): what a pass that binds part of the group keeps of them, and
 *  what a stage over it is counted by before it is made (`../gpu/core/stageFit.ts`). None for a layout made elsewhere. */
export const blendLayoutEntriesOf = (layout: GPUBindGroupLayout) => LAYOUT_ENTRIES.get(layout)

/** The blend group's layout on `device`, with the rectangle lights' `pictures`, the object shadow `read` and the edge bounds `edges`. */
function blendLayoutOf(
  device: GPUDevice,
  pictures: boolean,
  read: ObjectShadowAtlasRead | undefined,
  edges: boolean,
) {
  const vertexTextures = grantsVertexTextures(device)
  const entries = blendLayoutEntries(BLEND_VIEW_SIZE, vertexTextures, pictures, read, edges)
  const layout = device.createBindGroupLayout({ entries })
  LAYOUT_ENTRIES.set(layout, entries)
  if (edges) EDGE_LAYOUTS.add(layout)
  return layout
}

/** `full` and `filtered` over `read` and `edges` (`blendGroupLayouts`). */
function layoutPair(device: GPUDevice, read: ObjectShadowAtlasRead | undefined, edges: boolean) {
  const full = blendLayoutOf(device, true, read, edges)
  const pictures = grantsRectPictures(device)
  return { full, filtered: pictures ? full : blendLayoutOf(device, false, read, edges), pictures }
}

const groupLayoutsOf = oncePerDeviceKey((device: GPUDevice, edges: boolean) =>
  layoutPair(device, undefined, edges),
)

/**
 * THE BLEND GROUP'S TWO LAYOUTS (group 0), made by one builder once a device: `full`, which every blend pipeline draws on and which holds the
 * rectangle lights' pictures (`BLEND_RECT_BINDINGS`), and `filtered`, the layout of the pipelines of an image with display layers, which
 * bind the display mask in a group of their own besides (`DISPLAY_MASK_GROUP`). The pictures are the seventeenth sampled texture of those
 * pipelines' fragment stage, so `filtered` holds them only on a device that grants it (`grantsRectPictures`); on a device that grants sixteen
 * it is the layout without them, and those pipelines light a rectangle plain (`pictures` false). Else the two are one layout. With `edges`,
 * both hold the shadow pool's edge bounds (`grantsShadowEdges`): asked with that choice always, never without it.
 */
export const blendGroupLayouts = (device: GPUDevice, edges: boolean) =>
  groupLayoutsOf(device, edges)

/**
 * THE SAME TWO LAYOUTS FOR A SESSION THAT READS ITS OBJECT'S SHADOW (the project switch `translucentObjectShadows`, `objectShadowAtlasRead`; `sorts`: the programs bind the sorted translucency's collect group besides): each holds besides the bindings of the read (the atlas where it is sampled and the packed table, `BLEND_OBJECT_SHADOW_BINDINGS`), in the group-0 layouts of those programs alone; the default layouts above stay as they were. None on a device that
 * grants the read neither sampled nor from the packed table.
 */
const objectShadowLayoutsOf = oncePerDeviceKey((device: GPUDevice, sorts: boolean) => {
  const read = objectShadowAtlasRead(device, sorts)
  if (!read) return undefined
  return { ...layoutPair(device, read, grantsShadowEdges(device, sorts)), read }
})

/** The group-0 layouts a session's blends are made on: the extended ones where it reads its object's shadow and the device grants it, else the default; both with the shadow pool's edge bounds where the device grants them beside what the programs bind (`grantsShadowEdges`). */
export const blendLayoutsFor = (device: GPUDevice, objectShadow: boolean, sorts = false) =>
  (objectShadow ? objectShadowLayoutsOf(device, sorts) : undefined) ?? {
    ...blendGroupLayouts(device, grantsShadowEdges(device, sorts)),
    read: undefined,
  }
