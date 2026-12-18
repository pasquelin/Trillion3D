import { DEFERRED_BINDINGS } from '../deferred/bindings.ts'
import {
  PAGED_SHADOW_FORWARD_LAYOUT,
  pagedShadowPoolLoadOf,
} from '../shadows/pagedShadow/resources.ts'

/** Where a blend pass binds the paged shadow maps its fragments' trace samples: the page table,
 *  the projection data, the uniforms and the pool's first slice, one buffer
 *  (`PAGED_SHADOW_FORWARD_LAYOUT`). */
export interface PagedShadowConsumerBindings {
  pageTable: number
  projectionData: number
  uniforms: number
  pool: number
}
/** The bindings as a block name reads them, in their declared order. */
export const pagedShadowBindingsLabel = (b: PagedShadowConsumerBindings) =>
  `${b.pageTable}, ${b.projectionData}, ${b.uniforms}, ${b.pool}`

/** Where a blend pass binds what its fragments trace with past the maps: the projection's
 *  view uniform (`PagedShadowProjectionView`) and its blue noise. Their screen ray marches the depth pyramid
 *  their reflection group holds (`REFLECTION_GROUP`): the very pyramid the projection marches. */
export interface PagedShadowTraceBindings {
  view: number
  noise: number
  /** The blue noise is a read-only storage texture, read by load, not a sampled texture
   *  (`blueNoiseWgsl`). */
  loadOnly?: boolean
  /** The front's traced radiance, whose band of the suns' shadow a fragment of the nearest translucent layer reads its sun's share
   *  from before it traces (`frontShadowWgsl.ts`); absent, every fragment traces. */
  front?: number
}
export const pagedShadowTraceBindingsLabel = (t: PagedShadowTraceBindings) =>
  `${t.view} ${t.noise} ${!!t.loadOnly}${t.front === undefined ? '' : ` front ${t.front}`}`

/** The pool's first slice at `binding` of group `group`, read as the paged shadow map passes read it
 *  (`pagedShadowPoolLoadOf`): the same words, compiled for the layout every pool shares
 *  (`PAGED_SHADOW_FORWARD_LAYOUT`). */
export const forwardPool = (binding: number, group = 0) =>
  pagedShadowPoolLoadOf(
    group,
    [{ resource: 'pagePool', binding, slices: 1 }],
    PAGED_SHADOW_FORWARD_LAYOUT,
  )

/** Where the opaque lit passes bind what the local lights' mask is read with: the shadowed lights' grid a
 *  light's lane is found in (`pagedShadowMaskLaneOf`), and the maps a light with no lane is read from
 *  (`pagedShadowSampleMapLocal`): the shadow data and the projection's view (`DEFERRED_BINDINGS`). */
export interface PagedShadowMaskReadBindings {
  lightGrid: number
  pagedShadow: PagedShadowConsumerBindings
  view: number
}

/** The opaque lit passes' shadow bindings: the local lights' mask and the suns' (`directShadowWgsl`), and
 *  the maps the lights past the mask's lanes are read from (`DEFERRED_BINDINGS`). The projection traced
 *  the lights the masks hold. */
export const CONTRACT_SHADOW_BINDINGS = {
  pagedShadowMask: DEFERRED_BINDINGS.pagedShadowMask,
  pagedShadowSunMask: DEFERRED_BINDINGS.pagedShadowSunMask,
  fallback: {
    lightGrid: DEFERRED_BINDINGS.pagedShadowLightGrid,
    pagedShadow: {
      pageTable: DEFERRED_BINDINGS.pagedShadowPageTable,
      projectionData: DEFERRED_BINDINGS.pagedShadowProjectionData,
      uniforms: DEFERRED_BINDINGS.pagedShadowUniforms,
      pool: DEFERRED_BINDINGS.pagedShadowPool,
    },
    view: DEFERRED_BINDINGS.pagedShadowView,
  } satisfies PagedShadowMaskReadBindings,
}
