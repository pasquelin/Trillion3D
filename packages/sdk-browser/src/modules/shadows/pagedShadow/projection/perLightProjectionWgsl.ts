/**
 * THE PER-LIGHT PROJECTION (`perLightPass.ts`), the kernel of the path `shadowOnePassProjection` false
 * takes: one shadowed local light's shadow at each pixel it reaches, the receiver's trace
 * (`../../../../lighting/shadows/pagedShadow/trace/receiverTraceWgsl.ts`) of that light alone, written as the light's mask itself: the square root
 * of the share (a light attenuation buffer's encoding, which gives the darks more of an eight-bit channel) in
 * every channel of the light's layer of the mask. The light is the record of the dispatch
 * (`perLightRecord.ts`: its record in the view uniform, the rectangle of pixels it reaches, over which the groups
 * are laid, and its layer), a pixel of the rectangle that the light does not shade writing 1: the kernel
 * writes the whole rectangle, so no clear precedes it. The pass is the suns' and the one-pass local lights' as
 * to flow: 8×8 groups, pixels in Z-order, every lane
 * tracing its ray count alone. The share is the trace's as it comes: none of the dither the one-pass projection's
 * packed shares take (`pagedShadowFilterShadow`).
 */
import { PAGED_SHADOW_PROJECTION_GROUP_SIZE } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { pagedShadowPixelOfWgsl } from './projectionEntryWgsl.ts'
import { PER_LIGHT_MASK_FORMAT } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { PER_LIGHT_RECORD_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/perLightRecord.ts'
import {
  PAGED_SHADOW_PROJECTION_OPAQUE_WGSL,
  PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
} from './projectionPixelWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_REGION_WGSL,
  PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
} from './projectionRegionWgsl.ts'
import {
  BINDINGS_WGSL,
  HAIR_SHADOW_BINDING_WGSL,
  PROJECTION_VIEW,
  projectionCommon,
  traceDeps,
  PAGED_SHADOW_PROJECTION_BINDING,
} from './projectionWgsl.ts'
import { PAGED_SHADOW_TRACE_KINDS_LOCAL } from '../../../../lighting/shadows/pagedShadow/trace/traceWgsl.ts'

/** The entry point of the kernel. */
export const PAGED_SHADOW_PER_LIGHT_ENTRY = 'pagedShadowProjectPerLight'

/** The pixel of a group, inside the rectangle of the light's record. */
const PER_LIGHT_PIXEL_OF_WGSL = pagedShadowPixelOfWgsl(
  'PAGED_SHADOW_PER_LIGHT_PIXEL_OF_WGSL',
  'pagedShadowPerLight.rect',
)

const entry = (hair: boolean) => /* wgsl */ `
@compute @workgroup_size(${PAGED_SHADOW_PROJECTION_GROUP_SIZE * PAGED_SHADOW_PROJECTION_GROUP_SIZE})
fn ${PAGED_SHADOW_PER_LIGHT_ENTRY}(@builtin(workgroup_id) groupId:vec3u,@builtin(local_invocation_index) groupIndex:u32){
 let pixel=pagedShadowPixelOf(groupId.xy,groupIndex);
 let k=pagedShadowPerLight.record;
 let receiver=pagedShadowReceiverOf(pixel,pixel.info.valid);
 let inLight=pagedShadowLightParticipates(k,pixel.info,pixel.shifted);
 let r=pagedShadowSubsurfaceShadow(pagedShadowTraceLight(pagedShadowView.lights[k],pixel,receiver,inLight),pixel.info);
${
  hair
    ? ` var share=select(1.0,r.shadowFactor,r.rayCount>0u);
 if(i32(k)<i32(textureNumLayers(pagedShadowHairShadow))){share=min(share,textureLoad(pagedShadowHairShadow,pixel.pos,i32(k),0).x);}
 if(pixel.inRect){textureStore(pagedShadowLightMask,pixel.pos,pagedShadowPerLight.layer,vec4f(sqrt(share)));}`
    : ' if(pixel.inRect){textureStore(pagedShadowLightMask,pixel.pos,pagedShadowPerLight.layer,vec4f(sqrt(select(1.0,r.shadowFactor,r.rayCount>0u))));}'
}
}
`

/** The per-light kernel for the pool `layout`. */
export function pagedShadowPerLightProjectionWgsl(layout: PagedShadowLayout, hair = false) {
  return wgslProgram(
    [
      PROJECTION_VIEW,
      BINDINGS_WGSL,
      `@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.mask}) var pagedShadowLightMask:texture_storage_2d_array<${PER_LIGHT_MASK_FORMAT},write>;
@group(1) @binding(${PAGED_SHADOW_PROJECTION_BINDING.perLight}) var<uniform> pagedShadowPerLight:PerLightRecord;${hair ? HAIR_SHADOW_BINDING_WGSL : ''}`,
      PAGED_SHADOW_PROJECTION_PIXEL_WGSL,
      PAGED_SHADOW_PROJECTION_OPAQUE_WGSL,
      PAGED_SHADOW_PROJECTION_REGION_WGSL,
      PAGED_SHADOW_PROJECTION_SUBSURFACE_WGSL,
      entry(hair),
    ].join('\n'),
    [
      ...projectionCommon(layout, PER_LIGHT_PIXEL_OF_WGSL),
      ...traceDeps(layout, PAGED_SHADOW_TRACE_KINDS_LOCAL),
      PER_LIGHT_RECORD_WGSL,
    ],
  )
}
