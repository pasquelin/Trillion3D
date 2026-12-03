import { pagedShadowProjectionSampleWgsl } from '../shadows/pagedShadow/projection/projectionSampleWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_UNIFORMS_WGSL } from '../shadows/pagedShadow/uniforms.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_PAGE_LOOKUP_WGSL,
  PAGED_SHADOW_STRUCTS_WGSL,
} from '../shadows/pagedShadow/pageTableWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from '../shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { PAGED_SHADOW_NORMAL_OFFSET_WGSL } from '../shadows/pagedShadow/trace/receiverTraceWgsl.ts'
import { perspectiveDivide } from '../../../../math/src/wgsl/projection.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import {
  forwardPool,
  pagedShadowBindingsLabel,
  type PagedShadowConsumerBindings,
} from './shadowBindings.ts'

/**
 * The paged shadow maps a blend pass's fragments trace (`pagedShadowTraceFactor`): the page table, the
 * projection data, the uniforms and the pool's first slice (`forwardPool`), sampled as the
 * projection samples them (`pagedShadowProjectionSampleWgsl`). The host declares the projection's view
 * `pagedShadowView` (`pagedShadowTraceViewWgsl`). They are bound in group `group`, the blend pass's group 0 unless
 * a compute pass binds them in a group of its own.
 */
export const pagedShadowConsumerWgsl = (b: PagedShadowConsumerBindings, group = 0) =>
  wgslBlock(
    `pagedShadowConsumerWgsl(${pagedShadowBindingsLabel(b)}, ${group})`,
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_UNIFORMS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_STRUCTS_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_NORMAL_OFFSET_WGSL,
      PAGED_SHADOW_PAGE_LOOKUP_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      pagedShadowProjectionSampleWgsl(forwardPool(b.pool, group)),
      perspectiveDivide,
    ],
    `
@group(${group}) @binding(${b.uniforms}) var<uniform> pagedShadow:PagedShadowUniforms;
@group(${group}) @binding(${b.pageTable}) var<storage,read> pagedShadowPageTable:array<u32>;
fn pagedShadowPageTableLoad(i:u32)->u32{return pagedShadowPageTable[i];}
@group(${group}) @binding(${b.projectionData}) var<storage,read> pagedShadowProjectionData:array<PagedShadowProjectionRecord>;`,
  )
