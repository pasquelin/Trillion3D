/**
 * The shadow of one light at one receiver, through the paged shadow maps: the one estimator every
 * lit surface reads. The receiver is pushed along its shading normal by the normal bias, then traced
 * (`traceWgsl.ts`): its rays' screen segment, then their march over the light's map.
 *
 * Two hosts evaluate it, on the same view uniform (`PagedShadowProjectionView`, `../projection/projectionView.ts`), the same
 * blue noise and the same maps:
 * - the projection pass (`../../../../modules/shadows/pagedShadow/projection/projectionWgsl.ts`), on the opaque pixels, 64 a workgroup;
 * - the translucent surfaces at quality 1 (`shadowTranslucentQuality` 1; its default 0
 *   reads one sample, `../sampleLightWgsl.ts`), a fragment each (`../../../direct/shadowWgsl.ts`),
 *   `lone`: it reads its ray count from the light's own kind.
 * Either way every lane traces exactly its ray count: no vote between lanes stops rays early.
 *
 * The host declares `pagedShadowView` and `pagedShadow` (`PagedShadowUniforms`) and gives what the trace reads
 * (`PagedShadowTraceHost`).
 */
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../constants.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from '../projection/projectionDataWgsl.ts'
import {
  type PagedShadowTraceHost,
  pagedShadowTraceLightWgsl,
  pagedShadowTraceWgsl,
} from './traceWgsl.ts'
import { PAGED_SHADOW_TRACE_RESULT_WGSL } from './traceCommonWgsl.ts'

/**
 * THE NORMAL BIAS OF A RECEIVER, the one reading of its length: the projection's trace and a blend
 * fragment's push a receiver along its shading normal by the same length. Its inverse tangent is the
 * projection's own (`inverseHalfFovTangent`, 1 under an orthographic view), its distance along the view
 * axis under an orthographic view. The host declares `pagedShadowView` and `pagedShadow`.
 */
export const PAGED_SHADOW_NORMAL_OFFSET_WGSL = wgslBlock(
  'PAGED_SHADOW_NORMAL_OFFSET_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL],
  /* wgsl */ `
/** The distance to the camera from a view vector (along the view axis for an orthographic view). */
fn pagedShadowCameraDistance(v:vec3f)->f32{
 var d=length(v);
 if(pagedShadowView.isOrtho!=0u){d*=d/dot(v,pagedShadowView.viewForward);}
 return d;
}
/** The normal bias length of a receiver fromEye from the eye (0.02 cm floor =
 *  PAGED_SHADOW_NORMAL_OFFSET_FLOOR). */
fn pagedShadowNormalOffset(fromEye:vec3f)->f32{
 return pagedShadowNormalOffsetLength(pagedShadow.normalBias,pagedShadowCameraDistance(fromEye),pagedShadowView.inverseHalfFovTangent);
}
`,
)

/** The trace of one light at one receiver, every host's (`PagedShadowTraceHost`): the projection's 64
 *  pixels a group, a translucent surface's fragment alone. */
export const pagedShadowReceiverTraceWgsl = (host: PagedShadowTraceHost) =>
  wgslBlock(
    `pagedShadowReceiverTraceWgsl(${host.hiz.join(', ')}, ${host.lone}, ${host.kinds}${host.input === 'strands' ? ', strands' : ''}${host.rays === undefined ? '' : `, ${host.rays} rays`}${host.classic ? ', classic' : ''}${host.visualize ? ', visualize' : ''}${host.edge ? ', edge' : ''}${host.disk ? ', disk' : ''})`,
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_NORMAL_OFFSET_WGSL,
      pagedShadowTraceLightWgsl(host.kinds),
      PAGED_SHADOW_TRACE_RESULT_WGSL,
      pagedShadowTraceWgsl(host),
    ],
    /* wgsl */ `
/** worldNormal: the shading normal, which the receiver's biases follow (normal bias,
 *  receiver-plane depth slope); hair: the pixel is a hair strand's, whose receiver plane faces the
 *  light (the slope reads the direction to the light in place of the normal; a hair pixel is a
 *  subsurface one, which the normal bias does not move); opacity: a subsurface receiver's, at most 0.99, which sets how much
 *  light its shadow lets through (pagedShadowSubsurfaceShadow) and how wide a sun's disk is for it; −1 for a
 *  receiver that has none; toon: the pixel is a toon one, whose shadow lets through the light that survives its profile's extinction (per
 *  centimetre) over the occluder distance, its opacity 0; coated: the pixel wears a clear coat (a coat weight above zero, merged or a
 *  lobe), which the back-face cull spares; firstPerson: the pixel is a first-person object's, which the suns'
 *  first-person clipmaps do not shadow. */
struct PagedShadowSurfaceInfo{valid:bool,subsurface:bool,coated:bool,hair:bool,worldNormal:vec3f,opacity:f32,firstPerson:bool,toon:bool,extinction:f32,}
/** What a receiver brings to its lights: its pixel, whether it is in the view rect and its shading
 *  info; where a light can shade it (info.valid), its view depth, its shifted point, its screen
 *  ray length and its blue noise — zero elsewhere, where no light reads them (the projection's
 *  pagedShadowLightParticipates, the traces' participating). */
struct PagedShadowPixel{pos:vec2u,inRect:bool,info:PagedShadowSurfaceInfo,deviceZ:f32,sceneDepth:f32,shifted:vec3f,screenRayWorld:f32,noise:f32,}
/** What a receiver brings to every light, read once (pagedShadowReceiverOf): its point P, pushed
 *  along its shading normal by the normal bias (a thin-subsurface one is not), and, where it has a
 *  screen segment, what that segment reads there (pagedShadowScreenRayStart). Set where
 *  participating. */
struct PagedShadowReceiver{P:vec3f,screen:PagedShadowScreenStart,}
fn pagedShadowReceiverOf(pixel:PagedShadowPixel,participating:bool)->PagedShadowReceiver{
 var r:PagedShadowReceiver;
 r.P=pixel.shifted;
 if(participating&&!pixel.info.subsurface){
  r.P+=pixel.info.worldNormal*pagedShadowNormalOffset(r.P-pagedShadowView.shiftedEye);
  if(pixel.screenRayWorld>0.0){r.screen=pagedShadowScreenRayStart(r.P);}
 }
 return r;
}
/** Light k's shadow at a receiver (pagedShadowView.lights[k]), a fragment's: its receiver
 *  (pagedShadowReceiverOf), traced (pagedShadowTraceLight). */
fn pagedShadowProjectLight(k:u32,pixel:PagedShadowPixel,participating:bool)->PagedShadowTraceResult{
 return pagedShadowTraceLight(pagedShadowView.lights[k],pixel,pagedShadowReceiverOf(pixel,participating),participating);
}
`,
  )
