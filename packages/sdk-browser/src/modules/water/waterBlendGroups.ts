import { BLEND_BINDINGS } from '../../gpu/bind/bindLayout.ts'
import { blendLayoutEntriesOf } from '../../blend/groupLayouts.ts'
import { blendGroupsOf, keptBlendGroup } from '../../blend/identity.ts'
import { reflectionForwardEntries } from '../../lighting/reflections/forwardLayout.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The water's passes drawn over a part of the blend group (group 0): its shading (`fsWater`, `fsWaterFogged`) and its composite
 *  (`fsWaterComposite`). */
export type WaterBlendPass = 'shade' | 'composite'

/** The two atlases' lanes and page tables: the surfaces' textures, which the composite never samples (it reads the surface the shading
 *  wrote, `waterNormals`, `waterSpecular`). */
const ATLAS: ReadonlySet<number> = new Set([
  ...BLEND_BINDINGS.color.lanes,
  BLEND_BINDINGS.color.pages,
  ...BLEND_BINDINGS.data.lanes,
  BLEND_BINDINGS.data.pages,
])

/** What the shading's fragment never reads of the group: the water is lit by the declared lights and the translucency's global illumination, not from the translucent light volume,
 *  and the density volumes lie over it afterwards. The water is laid unfogged (the fog is laid over the image after it,
 *  `encodeAfterWater`): only the sky it shows reads the fog's volume and cubemap, where they fit (`waterFogFits`). The cubemap stays seen by the vertex
 *  stage, which lays a vertex's fog for the other surfaces of the program. */
const UNREAD_BY_SHADE: ReadonlySet<number> = new Set([
  BLEND_BINDINGS.translucentLightVolume,
  BLEND_BINDINGS.volumeCamera,
])

/**
 * The entry of the blend group `entry` as the layout of the water's `pass` holds it, or none where the pass reads it in no stage:
 * the composite all but the atlases and what the blends' vertex stage alone reads (the geometry, the items, the clouds: its own vertex
 * stages, `fullscreen` and `waterTileVertex`, read none of it), the shading all but those the water never reads and, without
 * the fog of its sky, the fog's volume, the cubemap seen by its vertex stage alone. A binding an entry point reads that its layout lacks is a pipeline the device refuses: `waterFit.test.ts` makes
 * every water pipeline on the kit's device, which refuses it.
 */
function waterBlendEntry(
  pass: WaterBlendPass,
  entry: GPUBindGroupLayoutEntry,
  fogged: boolean,
): GPUBindGroupLayoutEntry | undefined {
  if (pass === 'composite')
    return ATLAS.has(entry.binding) || entry.visibility === GPUShaderStage.VERTEX
      ? undefined
      : entry
  if (UNREAD_BY_SHADE.has(entry.binding)) return undefined
  if (fogged) return entry
  if (entry.binding === BLEND_BINDINGS.fogVolume) return undefined
  if (entry.binding !== BLEND_BINDINGS.fogCubemap) return entry
  const visibility = entry.visibility & GPUShaderStage.VERTEX
  return visibility ? { ...entry, visibility } : undefined
}

/** @internal The entries of the layout of the water's `pass` over the blend group's `entries` (`waterBlendEntry`), its shading's with the fog's
 *  textures where `fogged`. */
export const waterBlendEntries = (
  pass: WaterBlendPass,
  entries: readonly GPUBindGroupLayoutEntry[],
  fogged = false,
) =>
  entries.flatMap((entry) => {
    const kept = waterBlendEntry(pass, entry, fogged)
    return kept ? [kept] : []
  })

/** @internal The sampled textures the shading reads past the blend group's and the reflection's: the scene's copy, its depth and the mask, the
 *  table of the exclusion volumes and the ripples' images, whether the world has them or not. */
export const WATER_SHADE_TEXTURES = 5

/** Whether `device` holds the fog's textures in the fragment stage of the water's shading beside all it may read, on the blend layout
 *  `blend`: clear water then shows the sky under its fog (`fsWaterFogged`). WebGPU's sixteen do not, nor some of the
 *  grants up to 26: the sky is shown unfogged there. */
export function waterFogFits(device: GPUDevice, blend: GPUBindGroupLayout) {
  const entries = blendLayoutEntriesOf(blend)
  if (!entries) return false
  const read = [...waterBlendEntries('shade', entries, true), ...reflectionForwardEntries(device)]
  const textures = read.filter((e) => e.texture && e.visibility & GPUShaderStage.FRAGMENT).length
  return textures + WATER_SHADE_TEXTURES <= (device.limits?.maxSampledTexturesPerShaderStage ?? 16)
}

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
    entries: waterBlendEntries(pass, entries, waterFogFits(device, blend)),
  }))
}

/** The blend group of the image on the layout of the water's `pass` (`waterBlendLayout`): the image's own entries but those the layout lacks,
 *  made once an identity slot as the shared group is, and voided with it (`voidStaleBlendGroups`). */
export function waterBlendGroup(rt: WebgpuPagesRuntime, device: GPUDevice, pass: WaterBlendPass) {
  const { identity, waterGroups } = blendGroupsOf(rt)
  return (waterGroups[pass][identity.slot] ??= waterPassGroup(rt, device, pass))
}

/** The group of the water's `pass` over the image's blend layout (`keptBlendGroup`): the image's entries of the bindings its layout
 *  holds, all of them where that layout is the blend layout itself. */
function waterPassGroup(rt: WebgpuPagesRuntime, device: GPUDevice, pass: WaterBlendPass) {
  const blend = rt.vis.blendBindGroupLayout!,
    known = blendLayoutEntriesOf(blend)
  const kept =
    known &&
    new Set(
      waterBlendEntries(pass, known, waterFogFits(device, blend)).map((entry) => entry.binding),
    )
  return keptBlendGroup(
    rt,
    device,
    waterBlendLayout(device, blend, pass),
    (entry) => !kept || kept.has(entry.binding),
    `Trillion3D water ${pass} blend`,
  )
}
