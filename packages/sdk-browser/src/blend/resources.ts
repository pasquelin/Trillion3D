import { BLEND_VIEW_SIZE } from './viewLayout.ts'
import { REDUCED_WORDS_BYTES } from './reducedView.ts'
import { blendItemWords } from './items.ts'
import { refreshBlendScene } from './sceneRefresh.ts'
import { buildBlendStatics, needsMoreBlocks, needsMoreSides } from './statics.ts'
import { mountBlendExpand } from './expand/expand.ts'
import { compileBlendExpand, EXPANSION_REFUSED } from './expand/expandKernels.ts'
import { validated } from '../gpu/core/errorScope.ts'
import { planWords, scratchWords, slotCapacity } from './plan/planLayout.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { VIEW_COUNT } from './expand/expansionViews.ts'
import { instanceBlocks } from './expand/viewRoom.ts'
import { uniformStride } from '../session/memory/pools.ts'
import { sizedBuffer } from '../gpu/core/sizedBuffer.ts'

/**
 * Everything the transparent pass holds of the SCENE, mounted at the open (`mountBlendResources`):
 * the item records, the view uniform, the indirect arguments and the GPU frustum that writes them.
 *
 * Nothing here depends on the camera. What depends on the scene — matrices, materials — is redone
 * by `refreshBlendScene`, and only when the scene has moved.
 */
export async function prepareBlendResources(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { blendState } = rt
  if (!blendState.blendGpu.length) return
  await prepareBlendKernels(rt, device)
  // The device refuses what it cannot hold by name, as it refuses the kernels.
  const mounted = await validated(device, () => (mountBlendResources(rt, device), true))
  if (mounted) return
  disposeBlendResources(blendState)
  throw new Error(EXPANSION_REFUSED)
}

/** The kernels of the transparent pass, compiled once for the session's life. */
export async function prepareBlendKernels(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { blendState } = rt
  blendState.kernels ??= await compileBlendExpand(device)
}

/**
 * The scene buffers of the blended items the session holds, mounted on the compiled kernels. The
 * open mounts them once; a session that gains blended items mounts them again over all of its
 * items (`growBlend`): the expansion is made again, and each scene buffer is the one held where it
 * holds the items, else grown by the engine's one rule (`sizedBuffer`), the old one retired; the
 * groups that cited a buffer replaced are voided by their identity at the next pass.
 */
export function mountBlendResources(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { blendState, vis } = rt,
    items = blendState.blendGpu
  blendState.parkedUnmounted = false
  blendState.expand?.dispose()
  blendState.expand = undefined
  // An item without quantized pages reads the float pool, the very same as the opaque pass: its
  // first vertex there is the block of its source geometry.
  for (const item of items)
    item.vertexBase = vis.geometryBlocks.get(item.sourceGeometry.attributes)?.vertexBase ?? 0
  // The order's step words are laid at the device's alignment, as the kernels' buffers.
  buildBlendStatics(blendState, uniformStride(device.limits))
  // The scene's transparent list IS the draw list: what an image takes out of it, it takes out
  // with a zero instance count, and the readbacks keep naming the scene's items.
  blendState.visibleBlend.length = 0
  for (const item of items) blendState.visibleBlend.push(item)
  allocateBlendRecords(blendState, device, blendItemWords(vis.blendPipelines?.copies))
  // The two outputs of expansion: the instance list the shader reads at the rank the vertex index
  // gives it, and one indirect argument per slot, for each view (`expansionViews.ts`). They belong to the scene.
  const entries = blendState.maxPlanEntries
  // The verdict's buffers are new: no count read back before holds for them.
  blendState.verdictEpoch++
  refreshBlendScene(rt, device)
  blendState.instanceBlocks = instanceBlocks(blendState)
  blendState.expandedBuffer = sizedBuffer(
    device,
    blendState.expandedBuffer,
    blendState.instanceCapacity * blendState.instanceBlocks * 8,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    'Trillion3D blend expanded instances',
  )
  blendState.argsBuffer = sizedBuffer(
    device,
    blendState.argsBuffer,
    slotCapacity(entries) * 16 * VIEW_COUNT,
    GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST,
    'Trillion3D blend indirect arguments',
  )
  blendState.expand = mountBlendExpand(
    device,
    blendState.kernels!,
    {
      items: items.length,
      entries,
      planWords: planWords(entries),
      scratchWords: scratchWords(entries),
    },
    {
      counts: blendState.compaction?.indirectBuffer,
      clusters: blendState.compaction?.instanceBuffer,
    },
    { expanded: blendState.expandedBuffer, args: blendState.argsBuffer },
  )
  blendState.expand.uploadDraws(blendState.drawsPacked)
}

/**
 * The records and plan written again after a change of what the items read, the scene buffers
 * mounted again where the change asks more room than they hold: a surface that came to ask two
 * passes needs the second plan entry the statics did not reserve (never planned past the room), and
 * one that came to fall in another pass, or to mark the responsiveness, a block of the instance
 * list more.
 */
export function followBlendScene(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { blendState } = rt
  if (needsMoreSides(blendState.blendGpu) && blendState.itemBuffer) {
    mountBlendResources(rt, device)
    return
  }
  refreshBlendScene(rt, device)
  if (needsMoreBlocks(blendState) && blendState.itemBuffer) mountBlendResources(rt, device)
}

/** Whether the item records are laid out for another record than the programs in place read
 *  (`BlendModePipelines.copies`, `blendItemWords`): they are then laid out again, whole. */
export const followsItemLayout = ({ blendState, vis }: WebgpuPagesRuntime) =>
  !!blendState.itemBuffer &&
  !!vis.blendPipelines &&
  blendState.itemWords !== blendItemWords(vis.blendPipelines.copies)

/** The item records, `words` each (the programs in place's, `blendItemWords`), host side and on the
 *  device, and the view uniform: one scene buffer, one frame buffer. */
function allocateBlendRecords(
  blendState: WebgpuPagesRuntime['blendState'],
  device: GPUDevice,
  words: number,
) {
  const count = blendState.blendGpu.length
  blendState.itemWords = words
  blendState.itemPacked = new Float32Array(count * words)
  blendState.itemInts = new Uint32Array(blendState.itemPacked.buffer)
  blendState.itemBuffer = sizedBuffer(
    device,
    blendState.itemBuffer,
    count * words * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    'Trillion3D blend item records',
  )
  blendState.viewBuffer = sizedBuffer(
    device,
    blendState.viewBuffer,
    BLEND_VIEW_SIZE,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    'Trillion3D blend view uniform',
  )
  blendState.reducedBuffer = sizedBuffer(
    device,
    blendState.reducedBuffer,
    REDUCED_WORDS_BYTES,
    GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    'Trillion3D blend view reduced words',
  )
}

/** Releases the transparent pass's scene buffers, at the session's end or a refused mount; the
 *  groups that cited them are voided by their identity at the next pass. */
export function disposeBlendResources(blendState: WebgpuPagesRuntime['blendState']) {
  blendState.expand?.dispose()
  blendState.expand = undefined
  for (const buffer of [
    'expandedBuffer',
    'argsBuffer',
    'itemBuffer',
    'viewBuffer',
    'reducedBuffer',
  ] as const) {
    blendState[buffer]?.destroy()
    blendState[buffer] = undefined
  }
}
