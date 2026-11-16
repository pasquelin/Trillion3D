// What the lighting and the other shadow reads take from this frame's shadow maps, or nothing.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { DeferredPlaceholders } from '../../../deferred/setup.ts'
import type { VsmResources } from '../resources.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** What every non-mask read of the maps binds — the translucent layers, the fog, the volumes, the
 *  air and the clouds —: the maps, the pool's first slice and the projection's view and noise. */
type VsmConsumer = {
  pageTable: GPUBuffer
  projectionData: GPUBuffer
  uniforms: GPUBuffer
  pool: GPUBuffer
  view: GPUBuffer
  noise: GPUTextureView
}

const consumer = frameRecord(
  {} as VsmConsumer & {
    /** The pool's edge bounds (`../edgeBoundsWgsl.ts`): read by the blends' trace alone, where their
     *  layout holds them (`vsmEdgesOrStandIn`); never copied into what the other reads bind. */
    edges: GPUBuffer
  },
)

/** The view uniform and the blue noise the projection of `res` reads: what a blended surface's
 *  trace reads too (`vsmTraceFactor`), the same view and noise. None before the set's
 *  first reservation. */
function vsmProjectionShared(res: VsmResources) {
  const state = res.projection
  return state?.uniform && state.blueNoiseView
    ? { view: state.uniform, noise: state.blueNoiseView }
    : undefined
}

/** The engine's maps when this frame projects some, else none. */
function projectedVsm(rt: WebgpuPagesRuntime) {
  const vsm = rt.lights.vsm
  return vsm?.plan && vsm.plan.projectionCount > 0 ? vsm : undefined
}

/** This frame's resources a non-mask read takes (the translucent layers): the maps, the pool's first
 *  slice — one buffer (`VSM_FORWARD_LAYOUT`) — and the projection's view and noise its fragments
 *  trace with (`vsmTraceFactor`), with the pool's edge bounds the blends alone bind, or none. */
export function vsmConsumerResources(rt: WebgpuPagesRuntime) {
  const vsm = projectedVsm(rt)
  const shared = vsm && vsmProjectionShared(vsm.res)
  if (!vsm || !shared) return undefined
  consumer.pageTable = vsm.res.current.pageTable
  consumer.projectionData = vsm.res.current.projectionData
  consumer.uniforms = vsm.res.current.uniforms
  consumer.pool = vsm.res.pagePool[0]
  consumer.view = shared.view
  consumer.noise = shared.noise
  consumer.edges = vsm.res.edgeBounds
  return consumer
}

const standIns = frameRecord({} as VsmConsumer)

/** What a pass that reads the maps whether or not this frame projects some binds: the resources
 *  `vsm` holds (`vsmConsumerResources`), each its stand-in where there are none — the edge bounds
 *  never. One object, rewritten at each call. */
export function vsmOrStandIns(
  vsm: VsmConsumer | undefined,
  placeholders: DeferredPlaceholders,
): VsmConsumer {
  standIns.pageTable = vsm?.pageTable ?? placeholders.vsmPageTable
  standIns.projectionData = vsm?.projectionData ?? placeholders.vsmProjectionData
  standIns.uniforms = vsm?.uniforms ?? placeholders.vsmUniforms
  standIns.pool = vsm?.pool ?? placeholders.vsmPool
  standIns.view = vsm?.view ?? placeholders.vsmProjectionView
  standIns.noise = vsm?.noise ?? placeholders.vsmBlueNoise
  return standIns
}

/** The pool's edge bounds of the maps `vsm` names (`vsmConsumerResources`): taken from the record the pool
 *  is taken from, so they are always the bound pool's own. Where it names none, the pool's stand-in, any
 *  storage buffer — no map projected, no window is read. What a blended surface's group binds where its
 *  layout holds the bounds (`holdsShadowEdges`, `../../../../blend/groupLayouts.ts`), and nothing else. */
export const vsmEdgesOrStandIn = (
  vsm: { readonly edges: GPUBuffer } | undefined,
  placeholders: DeferredPlaceholders,
) => vsm?.edges ?? placeholders.vsmPool

/** The local lights' mask the lighting pass reads (`vsmLocalFactor`), or none this frame. */
export const vsmShadowMask = (rt: WebgpuPagesRuntime) => projectedVsm(rt)?.mask?.localsView
/** The shadowed lights' grid the lighting pass finds a light's lane of the local lights' mask in
 *  (`vsmMaskLaneOf`), or none this frame. */
export const vsmShadowedLightGrid = (rt: WebgpuPagesRuntime) =>
  projectedVsm(rt)?.res.projection?.lightGrid
/** The shadowed local lights the lighting lights one by one this frame (`shadowOnePassProjection`
 *  false, `perLightPass.ts`), or none. */
export const vsmPerLight = (rt: WebgpuPagesRuntime) =>
  projectedVsm(rt)?.res.projection?.perLight?.frame
/** The suns' mask the lighting pass reads with it (a layer a sun), or none this frame. */
export const vsmSunShadowMask = (rt: WebgpuPagesRuntime) => projectedVsm(rt)?.mask?.sunsView
