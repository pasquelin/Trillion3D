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
 * draws in the last slot with the twins that write its key (`../../visibility/passes/slotWalk.ts`).
 */
import { deviceMade } from '../../gpu/core/errorScope.ts'
import { createBinStages, type BinStages } from '../../visibility/bins/bins.ts'
import { visUniformBuffer } from '../../gpu/bind/bindLayout.ts'
import { visUniformSlots } from '../../visibility/passes/uniforms.ts'
import { pendingBuffers } from '../../gpu/core/tableGrowth.ts'
import { stopped } from '../io/lost.ts'
import { dropRaster } from '../io/drops.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { queueTableGrowth } from './growthQueue.ts'
import { depthLayerSlots } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** The grant each session has in flight, and the slots it grants: a request for no more joins it.
 *  One at a time: a flush asks again at each frame entry while a lifted placement lacks its slots
 *  (`flushCoplanarLayers`), a grant the device refused among them. */
const granting = new WeakMap<WebgpuPagesRuntime, { slots: number; granted: Promise<boolean> }>()
/** The bins each session compiled last for slots not granted yet: a request asked again for as many
 *  compiles none anew. Let go once granted or the session stopped (`ended`). */
const compiledBins = new WeakMap<WebgpuPagesRuntime, BinStages>()
/** The sessions whose lasting refusal was said (`coplanar-layers-refused`): once a session. */
const refusalSaid = new WeakSet<WebgpuPagesRuntime>()

/** Whether the session draws every coplanar layer `pages` carry, granting the slots it lacks;
 *  false when the device refuses them, or the session stopped. */
export const grantDepthLayers = (
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  pages: readonly { depthLayer: number }[],
) => grantSlots(rt, device, depthLayerSlots(pages))

/** Whether the session draws `slots` slots, granting them: a request for as many as the grant in
 *  flight joins it; one for fewer waits for it and, once it is refused, asks alone — the device may
 *  hold fewer. */
function grantSlots(rt: WebgpuPagesRuntime, device: GPUDevice, slots: number): Promise<boolean> {
  if (slots <= rt.vis.drawLayerSlots) return Promise.resolve(true)
  if (ended(rt)) return Promise.resolve(false)
  const flying = granting.get(rt)
  if (flying && flying.slots === slots) return flying.granted
  if (flying && flying.slots > slots)
    return flying.granted.then((ok) => ok || grantSlots(rt, device, slots))
  const granted = compiledThenGranted(rt, device, slots).finally(() => {
    if (granting.get(rt)?.granted === granted) granting.delete(rt)
  })
  granting.set(rt, { slots, granted })
  return granted
}

/** The bins for `slots`, compiled off the frames and outside the growth queue, no frame waiting for
 *  them; then the grant, queued — none where the slots came meanwhile or a larger request overtook
 *  it, whose grant brings them (`grantSlots`). A refused compile is left to the frame entry, which
 *  asks them again (`../render/visibleTables.ts`). */
async function compiledThenGranted(rt: WebgpuPagesRuntime, device: GPUDevice, slots: number) {
  const kept = compiledBins.get(rt)
  const stages = kept?.layerSlots === slots ? kept : createBinStages(device, slots, false)
  if (stages !== kept) compiledBins.set(rt, stages)
  await stages.prepare().catch(() => undefined)
  if (ended(rt)) return false
  if (slots <= rt.vis.drawLayerSlots || (granting.get(rt)?.slots ?? 0) > slots)
    return grantSlots(rt, device, slots)
  return queueTableGrowth(rt, () => grant(rt, device, slots, stages))
}

async function grant(rt: WebgpuPagesRuntime, device: GPUDevice, slots: number, stages: BinStages) {
  const { vis, run } = rt
  // Granted meanwhile, by another source's growth ahead of this one in the queue.
  if (slots <= vis.drawLayerSlots) return true
  if (ended(rt)) return false
  const uniform = await deviceMade(device, () => {
    const next = visUniformBuffer(device, visUniformSlots({ drawLayerSlots: slots }))
    return pendingBuffers(device, [next], () => {
      const old = vis.visUniform
      vis.visUniform = next
      return [old]
    })
  })
  // The session was lost or disposed while these were made: nothing is changed.
  if (ended(rt)) {
    uniform?.destroy()
    return false
  }
  if (!uniform) {
    sayRefused(rt, slots)
    return false
  }
  compiledBins.delete(rt)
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

/** Whether the session stopped: the bins it kept let go. */
function ended(rt: WebgpuPagesRuntime) {
  if (!stopped(rt)) return false
  compiledBins.delete(rt)
  return true
}

/** The device refused the uniforms of `slots`: said once a session — layer 0 draws with the twins
 *  that write each row's key, without its early depth rejection, until the slots are granted
 *  (`../../visibility/passes/slotWalk.ts`, `liftedOnLayerZero`), asked again at each frame entry. */
function sayRefused(rt: WebgpuPagesRuntime, slots: number) {
  if (refusalSaid.has(rt)) return
  refusalSaid.add(rt)
  rt.diag.engineDiagnostic(
    'coplanar-layers-refused',
    'The device refused the slots of coplanar layers: the lifted objects draw on the first, its early depth test off, until they are granted',
    { kind: 'warning', layers: slots - 1 },
  )
}
