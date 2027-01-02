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
 * The slots such a placement lacks are asked by the frame entries (`askLiftedSlots`); refused, they
 * are asked again once the refusal's wait is out (`../../gpu/core/refusal.ts`), a timer waking the
 * gate then, and never meanwhile.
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
import { deviceRefusal, refusalNow, retryDue, type Refusal } from '../../gpu/core/refusal.ts'
import { later } from '../scheduling.ts'
import { liftedOnLayerZero } from '../../visibility/passes/slotWalk.ts'

/** The grant each session has in flight, and the slots it grants: a request for no more joins it. */
const granting = new WeakMap<WebgpuPagesRuntime, { slots: number; granted: Promise<boolean> }>()
/** The bins each session compiled for slots not granted yet, by slot count: a request asked again
 *  for as many compiles none anew, one a larger grant overtook among them. Let go once those slots
 *  stand, once no lifted placement lacks slots (`askLiftedSlots`), and when the session stops
 *  (`ended`). */
const compiledBins = new WeakMap<WebgpuPagesRuntime, Map<number, BinStages>>()
/** The device's last refusal of the slots the lifted placements asked, by session: asked again once
 *  its wait is out (`retryDue`), never at each frame entry. */
const liftRefusals = new WeakMap<WebgpuPagesRuntime, Refusal>()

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
  let kept = compiledBins.get(rt)
  if (!kept) compiledBins.set(rt, (kept = new Map()))
  let stages = kept.get(slots)
  if (!stages) kept.set(slots, (stages = createBinStages(device, slots, false)))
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
  if (!uniform || ended(rt)) {
    uniform?.destroy()
    return false
  }
  vis.drawLayerSlots = slots
  letBinsGo(rt, slots)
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

/**
 * The slots the placements the detector lifted reach — the deepest at `deepest` — asked at a frame's
 * entry (`../../placement/coplanar/sessionCoplanar.ts`, `flushCoplanarLayers`): none while a grant is
 * in flight, none while the device's last refusal of them waits (`retryDue`). A refusal waits the
 * engine's backoff, a timer waking the gate once it is out — a view at rest asks again too —, and
 * is said at the first of a run where the lifted rows draw on layer 0 meanwhile
 * (`liftedOnLayerZero`). Once they lack no slot, the bins kept for any are let go.
 */
export function askLiftedSlots(rt: WebgpuPagesRuntime, device: GPUDevice, deepest: number) {
  const slots = deepest + 1
  if (slots <= rt.vis.drawLayerSlots) {
    liftRefusals.delete(rt)
    compiledBins.delete(rt)
    return
  }
  if (granting.has(rt) || ended(rt)) return
  const last = liftRefusals.get(rt)
  if (last && !retryDue(last, 0, refusalNow())) return
  void grantSlots(rt, device, slots).then((granted) => {
    if (granted || ended(rt)) return void liftRefusals.delete(rt)
    const refusal = deviceRefusal(refusalNow(), liftRefusals.get(rt))
    liftRefusals.set(rt, refusal)
    later(() => {
      if (!stopped(rt)) rt.run.gate.resourcesChanged(CAUSE.layersRetried)
    }, refusal.wait)
    if (refusal.refusals === 1 && liftedOnLayerZero(rt)) sayRefused(rt, slots)
  })
}

/** Whether a grant of coplanar slots is under way: the rows it lifts draw on layer 0 meanwhile,
 *  where coplanar surfaces still fight, so a still view keeps drawing till it ends
 *  (`coplanarPending`, `../loop/unsettled.ts`). */
export const layersGranting = (rt: WebgpuPagesRuntime) => granting.has(rt)

/** The bins kept for `slots` slots or fewer let go: those slots stand. */
function letBinsGo(rt: WebgpuPagesRuntime, slots: number) {
  const kept = compiledBins.get(rt)
  if (kept) for (const count of kept.keys()) if (count <= slots) kept.delete(count)
}

/** @internal What the session's grants hold now, for the tests: the grant in flight, and the slot
 *  counts whose compiled bins are kept, in order. */
export const layerGrowthHeld = (rt: WebgpuPagesRuntime) => ({
  granted: granting.get(rt)?.granted,
  kept: [...(compiledBins.get(rt)?.keys() ?? [])].sort((a, b) => a - b),
})

/** Whether the session stopped: the bins it kept let go. */
function ended(rt: WebgpuPagesRuntime) {
  if (!stopped(rt)) return false
  compiledBins.delete(rt)
  return true
}

/** The device refused the uniforms of the `slots` slots the lifted placements asked, while their
 *  rows draw on layer 0 (`liftedOnLayerZero`): said at the first refusal of a run — layer 0 draws
 *  with the twins that write each row's key, without its early depth rejection, until the slots
 *  are granted (`askLiftedSlots`). */
function sayRefused(rt: WebgpuPagesRuntime, slots: number) {
  rt.diag.engineDiagnostic(
    'coplanar-layers-refused',
    'The device refused the slots of coplanar layers: the lifted objects draw on the first, its early depth test off, until they are granted',
    { kind: 'warning', layers: slots - 1 },
  )
}
