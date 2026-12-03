import { smallBindEntries, type SmallBindResources } from '../../gpu/bind/bindEntries.ts'
import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { liveResources, resourceEntry } from '../../gpu/bind/liveEntries.ts'
import { RASTER_FINAL_DEPTH } from './contract.ts'
import { computeBufferEntry } from '../../gpu/core/computeBindings.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import type { GpuRasterInput } from './types.ts'

/** The hardware raster's second group, on a device with the 64-bit atomic maximum: the visibility
 *  buffer its fragments write (`../shader/visWgsl.ts`), one a device, every visibility pipeline's
 *  (`../passes/pipelines.ts`). */
export const hardwareWorkLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    entries: [computeBufferEntry(0, 'storage', GPUShaderStage.FRAGMENT)],
  }),
)

/** A layout of the software raster's group and the entries it was made of
 *  (`rasterLayoutEntries`): the group a raster binds over it names those bindings and no other. */
export type RasterLayout = {
  readonly layout: GPUBindGroupLayout
  readonly entries: readonly GPUBindGroupLayoutEntry[]
}

/** The software raster's entries over the image `current()` reads, `work` and the pass lists
 *  `lists`, those of the bindings `held` holds: a program that does not read the image's final depth,
 *  the pyramid's level 0 — the imprints' raster, the camera's on a device with the 64-bit word —, has no
 *  binding of it in its layout, and a group naming one is refused by the device. */
const rasterEntries = (
  held: readonly GPUBindGroupLayoutEntry[],
  current: () => GpuRasterInput,
  work: GPUBuffer,
  lists: () => GPUBuffer,
) => {
  const every = [
    ...smallBindEntries(
      liveResources<SmallBindResources>({
        indices: () => current().indices,
        positions: () => current().positions,
        pages: () => current().pages,
        uniform: () => current().uniform,
        uvs: () => current().uvs,
        textures: () => current().textures,
        sampler: () => current().sampler,
        work: () => work,
        lists,
        material: () => current().material,
        normals: () => current().normals,
        frame: () => current().frame,
        noise: () => current().noise,
      }),
    ),
    resourceEntry(RASTER_FINAL_DEPTH, () => current().hizView),
  ]
  return every.filter(({ binding }) => held.some((entry) => entry.binding === binding))
}

/**
 * The raster's groups, each made again when a resource it names moved: the software raster's
 * (`raster`) over the layout `software`, binding what it holds, over the visibility buffer `work`
 * and the lists `lists()` reads live, and, on a device with the 64-bit atomic maximum (`wide`), the
 * hardware raster's group over `work` (`hardware`).
 */
export function createRasterBindings(
  device: GPUDevice,
  software: RasterLayout,
  work: GPUBuffer,
  lists: () => GPUBuffer,
  wide: boolean,
) {
  const rasterIdentity = createWebgpuBindIdentity()
  let rasterGroup: GPUBindGroup | undefined
  let current: GpuRasterInput
  const read = () => current
  const { layout, entries: held } = software
  const hardware = wide
    ? device.createBindGroup({
        layout: hardwareWorkLayout(device),
        entries: [{ binding: 0, resource: { buffer: work } }],
      })
    : undefined
  return {
    hardware,
    raster(input: GpuRasterInput) {
      current = input
      const entries = (rasterIdentity.entries[0] ??= rasterEntries(held, read, work, lists))
      if (rasterIdentity.entriesMoved(layout)) rasterGroup = undefined
      return (rasterGroup ??= device.createBindGroup({ layout, entries }))
    },
  }
}
