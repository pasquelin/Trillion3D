import { createWebgpuBindIdentity, type WebgpuBindIdentity } from '../gpu/bind/bindIdentity.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { blendEntries } from './identity.ts'
import { radianceMarkBlendLayout, readByRadianceMark } from './radianceMarkStage.ts'

/** What a runtime keeps of its items group: the device it was made on, the identity of the resources each group was made over — two, as
 *  the resources may take turns —, and the groups by the identity's slot. */
type Kept = {
  device: GPUDevice
  identity: WebgpuBindIdentity
  groups: (GPUBindGroup | undefined)[]
}
const kept = new WeakMap<WebgpuPagesRuntime, Kept>()

/**
 * THE ITEMS GROUP of the image: of the blend group's resources, those a stage that draws the transparent runs and lights nothing reads
 * (`readByRadianceMark`: the geometry, the items' records, the view, the surfaces' records, the atlases and the graph frame), on the
 * layout of those alone (`radianceMarkBlendLayout`), made again when one of them is not the one it was made over. The radiance mark's
 * pass (`radianceMark.ts`) and the front pass (`frontPass.ts`) draw on it: it names no light, so it waits for none, and it leaves their
 * fragment stage room for a group of their own on a device at WebGPU's defaults.
 */
export function blendItemsGroup(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let state = kept.get(rt)
  if (state?.device !== device)
    kept.set(rt, (state = { device, identity: createWebgpuBindIdentity(2), groups: [] }))
  // The material records the item records named go up before a group names their texture.
  rt.vis.materialTable.viewFor(device)
  const { identity } = state
  identity.entries[0] ??= blendEntries(rt).filter(readByRadianceMark)
  const layout = radianceMarkBlendLayout(device)
  if (identity.entriesMoved(layout)) state.groups[identity.slot] = undefined
  return (state.groups[identity.slot] ??= device.createBindGroup({
    label: 'Trillion3D translucent items',
    layout,
    entries: identity.entries[0],
  }))
}
