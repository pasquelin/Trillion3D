import { BLEND_BINDINGS } from '../../gpu/bind/bindLayout.ts'
import { blendLayoutEntriesOf } from '../groupLayouts.ts'
import { blendEntries, blendGroupsOf } from '../identity.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The water's passes drawn over a part of the blend group (group 0): its shading (`fsWater`) and its composite (`fsWaterComposite`). */
export type WaterBlendPass = 'shade' | 'composite'

/** The two atlases' lanes and page tables: the surfaces' textures, which the composite never samples (it reads the surface the shading
 *  wrote, `waterNormals`, `waterSpecular`). */
const ATLAS: ReadonlySet<number> = new Set([
  ...BLEND_BINDINGS.color.lanes,
  BLEND_BINDINGS.color.pages,
  ...BLEND_BINDINGS.data.lanes,
  BLEND_BINDINGS.data.pages,
])

/** What the shading's fragment never reads of the group: the water is laid unfogged (the fog is laid over the image after it,
 *  `encodeAfterWater`), lit by the declared lights and the translucency's global illumination, not from the translucency lighting volume,
 *  and the heterogeneous volumes lie over it afterwards. The fog's cubemap stays seen by the vertex stage, which lays a vertex's fog for the
 *  other surfaces of the program. */
const UNREAD_BY_SHADE: ReadonlySet<number> = new Set([
  BLEND_BINDINGS.fogVolume,
  BLEND_BINDINGS.translucencyVolume,
  BLEND_BINDINGS.volumeCamera,
])

/**
 * The entry of the blend group `entry` as the layout of the water's `pass` holds it, or none where the pass reads it in no stage:
 * the composite all but the atlases and what the blends' vertex stage alone reads (the geometry, the items, the clouds: its own vertex
 * stages, `fullscreen` and `waterTileVertex`, read none of it), the shading all but the three the water never reads, the fog's cubemap seen
 * by its vertex stage alone. A binding an entry point reads that its layout lacks is a pipeline the device refuses: `waterFit.test.ts` makes
 * every water pipeline on the kit's device, which refuses it.
 */
function waterBlendEntry(
  pass: WaterBlendPass,
  entry: GPUBindGroupLayoutEntry,
): GPUBindGroupLayoutEntry | undefined {
  if (pass === 'composite')
    return ATLAS.has(entry.binding) || entry.visibility === GPUShaderStage.VERTEX
      ? undefined
      : entry
  if (UNREAD_BY_SHADE.has(entry.binding)) return undefined
  if (entry.binding !== BLEND_BINDINGS.fogCubemap) return entry
  const visibility = entry.visibility & GPUShaderStage.VERTEX
  return visibility ? { ...entry, visibility } : undefined
}

/** The entries of the layout of the water's `pass` over the blend group's `entries` (`waterBlendEntry`). */
export const waterBlendEntries = (
  pass: WaterBlendPass,
  entries: readonly GPUBindGroupLayoutEntry[],
) =>
  entries.flatMap((entry) => {
    const kept = waterBlendEntry(pass, entry)
    return kept ? [kept] : []
  })

const layouts = new WeakMap<
  GPUBindGroupLayout,
  Partial<Record<WaterBlendPass, GPUBindGroupLayout>>
>()

/** The group-0 layout of the water's `pass` over the blend layout `blend`, once a layout and pass: the part of the group the pass reads
 *  (`waterBlendEntries`); `blend` itself where its entries are unknown (a layout not made by `blendLayoutOf`). */
export function waterBlendLayout(
  device: GPUDevice,
  blend: GPUBindGroupLayout,
  pass: WaterBlendPass,
): GPUBindGroupLayout {
  const entries = blendLayoutEntriesOf(blend)
  if (!entries) return blend
  let held = layouts.get(blend)
  if (!held) layouts.set(blend, (held = {}))
  return (held[pass] ??= device.createBindGroupLayout({
    label: `Trillion3D water ${pass} blend`,
    entries: waterBlendEntries(pass, entries),
  }))
}

/** The blend group of the image on the layout of the water's `pass` (`waterBlendLayout`): the image's own entries but those the layout lacks,
 *  made once an identity slot as the shared group is, and voided with it (`voidStaleBlendGroups`). */
export function waterBlendGroup(rt: WebgpuPagesRuntime, device: GPUDevice, pass: WaterBlendPass) {
  const { identity, waterGroups } = blendGroupsOf(rt)
  return (waterGroups[pass][identity.slot] ??= keptGroup(rt, device, pass))
}

/** The group of the water's `pass` over the image's blend layout: the image's entries of the bindings its layout holds, all of them where
 *  that layout is the blend layout itself. */
function keptGroup(rt: WebgpuPagesRuntime, device: GPUDevice, pass: WaterBlendPass) {
  const blend = rt.vis.blendBindGroupLayout!,
    known = blendLayoutEntriesOf(blend)
  const kept = known && new Set(waterBlendEntries(pass, known).map((entry) => entry.binding))
  const entries = (blendGroupsOf(rt).identity.entries[0] ??= blendEntries(rt))
  return device.createBindGroup({
    label: `Trillion3D water ${pass} blend`,
    layout: waterBlendLayout(device, blend, pass),
    entries: kept ? entries.filter((entry) => kept.has(entry.binding)) : entries,
  })
}
