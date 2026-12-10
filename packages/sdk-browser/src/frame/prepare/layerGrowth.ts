/**
 * THE COPLANAR LAYERS A SOURCE BRINGS ARE GRANTED IN PLACE. A session draws one set of indirect
 * slots for each coplanar layer its pages carry (`depthLayerSlots`, the open's rule): the bins are
 * made for that many (`createBinStages`), the visibility uniforms hold a slot for each; every
 * layer draws with the same pipelines, its clusters carrying their layer's depth units in their
 * records (`page.depthBias`, `visWriteWgsl`). A source whose pages stack deeper than the session's
 * slots — a model compiled with coplanar surfaces, joining a world opened on none — is granted the
 * slots it needs by the open's own functions: the uniforms are made beside the running ones, and
 * put in place in one step between two images with the bins made for the new slots, compiled before
 * that step: the frame after the grant asks no compile, so none is held on one (`heldOnAnswer`) and
 * a mesh that joins meanwhile is in its image. The bins compile before the grant is queued behind
 * the growths of the lanes (`queueTableGrowth`): a texture's growth or a capture queued meanwhile
 * waits for no compile. Until the slots are in place, a placement the detector lifted past them
 * draws in the last slot with its own depth (`../../visibility/passes/slotWalk.ts`).
 */
import { deviceMade } from '../../gpu/core/errorScope.ts'
import { createBinStages } from '../../visibility/bins/bins.ts'
import { visUniformBuffer } from '../../gpu/bind/bindLayout.ts'
import { visUniformSlots } from '../../visibility/passes/uniforms.ts'
import { pendingBuffers } from '../../gpu/core/tableGrowth.ts'
import { stopped } from '../io/lost.ts'
import { dropRaster } from '../io/drops.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { queueTableGrowth } from './growthQueue.ts'
import { depthLayerSlots } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** The grant each session has in flight, and the slots it grants: a flush that asks no more joins it
 *  (`flushCoplanarLayers` asks at each frame entry until the slots are in place). */
const granting = new WeakMap<WebgpuPagesRuntime, { slots: number; granted: Promise<boolean> }>()

/** Whether the session draws every coplanar layer `pages` carry, granting the slots it lacks;
 *  false when the device refuses them. */
export function grantDepthLayers(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pages: readonly { depthLayer: number }[],
) {
  const slots = depthLayerSlots(pages)
  if (slots <= rt.vis.drawLayerSlots) return Promise.resolve(true)
  const flying = granting.get(rt)
  if (flying && flying.slots >= slots) return flying.granted
  const granted = compiledThenGranted(rt, device, slots).finally(() => {
    if (granting.get(rt)?.granted === granted) granting.delete(rt)
  })
  granting.set(rt, { slots, granted })
  return granted
}

/** The bins for `slots`, compiled off the frames and outside the growth queue, no frame waiting for
 *  them; then the grant, queued. A refused compile is left to the frame entry, which asks them again
 *  (`../render/visibleTables.ts`). */
async function compiledThenGranted(rt: WebgpuPagesRuntime, device: GPUDevice, slots: number) {
  const stages = createBinStages(device, slots, false)
  await stages.prepare().catch(() => undefined)
  if (stopped(rt)) return false
  return queueTableGrowth(rt, () => grant(rt, device, slots, stages))
}

async function grant(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  slots: number,
  stages: ReturnType<typeof createBinStages>,
) {
  const { vis, run } = rt
  // Granted meanwhile, by another source's growth ahead of this one in the queue.
  if (slots <= vis.drawLayerSlots) return true
  if (run.lost) return false
  const uniform = await deviceMade(device, () => {
    const next = visUniformBuffer(device, visUniformSlots({ drawLayerSlots: slots }))
    return pendingBuffers(device, [next], () => {
      const old = vis.visUniform
      vis.visUniform = next
      return [old]
    })
  })
  // The session was lost or disposed while these were made: nothing is changed.
  if (!uniform || stopped(rt)) {
    uniform?.destroy()
    return false
  }
  vis.drawLayerSlots = slots
  if (stages.ready) vis.binStages = stages
  uniform.commit()
  dropRaster(rt)
  // Origin of the resource change: the slots and the uniforms were replaced.
  run.gate.resourcesChanged(CAUSE.layersGrown)
  rt.diag.engineDiagnostic('coplanar-layers-grown', 'Coplanar layers granted in place', {
    layers: slots - 1,
  })
  return true
}
