// What the debug view of the lightmap's samples holds of a runtime (`./visualize.ts`): the viewer's
// block and the two cached groups, and their release, which the baked light module's stop and a
// session's close call. Apart from the view's draw, which reads the temporal pass's matrix
// (`../../post/taa/frame.ts`): the lightmap's frame step gives the block back at a stop, and the
// frame step is what the lit passes read, so the draw behind it would close a ring through them.
import { VOLUMETRIC_LIGHTMAP_VISUALIZE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createCachedGroup } from '../../gpu/bind/cachedGroup.ts'
import { retireOrDestroy } from '../../gpu/core/frameRetire.ts'
import { uniformBlock, type UniformBlock } from '../../gpu/core/uniformBlock.ts'
import { VISUALIZE_VIEWER_WORDS } from './visualizeWgsl.ts'

/** What the spheres hold of a runtime: the viewer block, the two cached bind groups and what they are made from. */
interface VisualizeState {
  readonly block: UniformBlock
  readonly viewerGroup: ReturnType<typeof createCachedGroup>
  readonly lightmapGroup: ReturnType<typeof createCachedGroup>
  readonly viewerResources: readonly unknown[]
  readonly viewerEntries: () => GPUBindGroupEntry[]
  /** The lightmap the group names (the one resource), and its entries. */
  readonly lightmapResources: [Lightmap | undefined]
  readonly lightmapEntries: () => GPUBindGroupEntry[]
  /** The surfaces' base colour and words the spheres are drawn into, written over at each draw. */
  readonly targets: GPUTextureView[]
}
type Lightmap = NonNullable<WebgpuPagesRuntime['volumetricLightmap']>['gpu']
const states = new WeakMap<WebgpuPagesRuntime, VisualizeState>()

/** Gives the spheres' buffer back: retired on `device` where one is given — the baked light module's stop, outside a
 *  frame —, destroyed at once else. */
export function disposeVolumetricLightmapVisualize(rt: WebgpuPagesRuntime, device?: GPUDevice) {
  retireOrDestroy(device, states.get(rt)?.block.buffer)
  states.delete(rt)
}

/** `rt`'s state of the view, made at its first draw on `device` and kept until its release. */
export function visualizeStateOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let state = states.get(rt)
  if (!state) states.set(rt, (state = newState(device)))
  return state
}

function newState(device: GPUDevice): VisualizeState {
  const block = uniformBlock(
    device,
    `${VOLUMETRIC_LIGHTMAP_VISUALIZE_PASS} viewer`,
    VISUALIZE_VIEWER_WORDS * 4,
  )
  const lightmapResources: [Lightmap | undefined] = [undefined]
  return {
    block,
    viewerGroup: createCachedGroup(),
    lightmapGroup: createCachedGroup(),
    viewerResources: [block.buffer],
    viewerEntries: () => [{ binding: 0, resource: { buffer: block.buffer } }],
    lightmapResources,
    lightmapEntries: () => lightmapResources[0]!.entries(0),
    targets: [],
  }
}
