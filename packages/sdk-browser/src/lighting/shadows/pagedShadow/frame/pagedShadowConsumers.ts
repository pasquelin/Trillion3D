// What the lighting and the other shadow reads take from this frame's shadow maps, or nothing.
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { DeferredPlaceholders } from '../../../deferred/setup.ts'
import type { PagedShadowResources } from '../resources.ts'
import { frameRecord } from '../../../../frame/frameRecord.ts'

/** What every non-mask read of the maps binds — the translucent layers, the fog, the volumes, the
 *  air and the clouds —: the maps, the pool's first slice and the projection's view and noise. */
type PagedShadowConsumer = {
  pageTable: GPUBuffer
  projectionData: GPUBuffer
  uniforms: GPUBuffer
  pool: GPUBuffer
  view: GPUBuffer
  noise: GPUTextureView
}

const consumer = frameRecord(
  {} as PagedShadowConsumer & {
    /** The pool's edge bounds (`../edgeBoundsWgsl.ts`): read by the blends' trace alone, where their
     *  layout holds them (`pagedShadowEdgesOrStandIn`); never copied into what the other reads bind. */
    edges: GPUBuffer
  },
)

/** The view uniform and the blue noise the projection of `res` reads: what a blended surface's
 *  trace reads too (`pagedShadowTraceFactor`), the same view and noise. None before the set's
 *  first reservation. */
function pagedShadowProjectionShared(res: PagedShadowResources) {
  const state = res.projection
  return state?.uniform && state.blueNoiseView
    ? { view: state.uniform, noise: state.blueNoiseView }
    : undefined
}

/** The engine's maps when this frame projects some, else none. */
function projectedPagedShadow(rt: WebgpuPagesRuntime) {
  const pagedShadow = rt.lights.pagedShadow
  return pagedShadow?.plan && pagedShadow.plan.projectionCount > 0 ? pagedShadow : undefined
}

/** This frame's resources a non-mask read takes (the translucent layers): the maps, the pool's first
 *  slice — one buffer (`PAGED_SHADOW_FORWARD_LAYOUT`) — and the projection's view and noise its fragments
 *  trace with (`pagedShadowTraceFactor`), with the pool's edge bounds the blends alone bind, or none. */
export function pagedShadowConsumerResources(rt: WebgpuPagesRuntime) {
  const pagedShadow = projectedPagedShadow(rt)
  const shared = pagedShadow && pagedShadowProjectionShared(pagedShadow.res)
  if (!pagedShadow || !shared) return undefined
  consumer.pageTable = pagedShadow.res.current.pageTable
  consumer.projectionData = pagedShadow.res.current.projectionData
  consumer.uniforms = pagedShadow.res.current.uniforms
  consumer.pool = pagedShadow.res.pagePool[0]
  consumer.view = shared.view
  consumer.noise = shared.noise
  consumer.edges = pagedShadow.res.edgeBounds
  return consumer
}

const standIns = frameRecord({} as PagedShadowConsumer)

/** What a pass that reads the maps whether or not this frame projects some binds: the resources
 *  `pagedShadow` holds (`pagedShadowConsumerResources`), each its stand-in where there are none — the edge bounds
 *  never. One object, rewritten at each call. */
export function pagedShadowOrStandIns(
  pagedShadow: PagedShadowConsumer | undefined,
  placeholders: DeferredPlaceholders,
): PagedShadowConsumer {
  standIns.pageTable = pagedShadow?.pageTable ?? placeholders.pagedShadowPageTable
  standIns.projectionData = pagedShadow?.projectionData ?? placeholders.pagedShadowProjectionData
  standIns.uniforms = pagedShadow?.uniforms ?? placeholders.pagedShadowUniforms
  standIns.pool = pagedShadow?.pool ?? placeholders.pagedShadowPool
  standIns.view = pagedShadow?.view ?? placeholders.pagedShadowProjectionView
  standIns.noise = pagedShadow?.noise ?? placeholders.pagedShadowBlueNoise
  return standIns
}

/** The pool's edge bounds of the maps `pagedShadow` names (`pagedShadowConsumerResources`): taken from the record the pool
 *  is taken from, so they are always the bound pool's own. Where it names none, the pool's stand-in, any
 *  storage buffer — no map projected, no window is read. What a blended surface's group binds where its
 *  layout holds the bounds (`holdsShadowEdges`, `../../../../blend/groupLayouts.ts`), and nothing else. */
export const pagedShadowEdgesOrStandIn = (
  pagedShadow: { readonly edges: GPUBuffer } | undefined,
  placeholders: DeferredPlaceholders,
) => pagedShadow?.edges ?? placeholders.pagedShadowPool

/** The local lights' mask the lighting pass reads (`pagedShadowLocalFactor`), or none this frame. */
export const pagedShadowMapMask = (rt: WebgpuPagesRuntime) => projectedPagedShadow(rt)?.mask?.localsView
/** The shadowed lights' grid the lighting pass finds a light's lane of the local lights' mask in
 *  (`pagedShadowMaskLaneOf`), or none this frame. */
export const pagedMapShadowedLightGrid = (rt: WebgpuPagesRuntime) =>
  projectedPagedShadow(rt)?.res.projection?.lightGrid
/** The shadowed local lights the lighting lights one by one this frame (`shadowOnePassProjection`
 *  false, `perLightPass.ts`), or none. */
export const pagedShadowPerLight = (rt: WebgpuPagesRuntime) =>
  projectedPagedShadow(rt)?.res.projection?.perLight?.frame
/** The suns' mask the lighting pass reads with it (a layer a sun), or none this frame. */
export const pagedShadowSunShadowMask = (rt: WebgpuPagesRuntime) => projectedPagedShadow(rt)?.mask?.sunsView
