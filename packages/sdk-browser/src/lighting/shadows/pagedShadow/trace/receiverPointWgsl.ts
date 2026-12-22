import { wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../constants.ts'

/**
 * THE POINT A TRACED RECEIVER READS ITS MAPS AT, the one rule of the read (`receiverTraceWgsl.ts`) and of
 * the marking of a translucent or water surface (`../markingWgsl.ts`): `shifted` pushed along `axis`, its
 * shading normal, by the normal bias (`pagedShadowNormalOffsetLength`) at its distance from the eye —
 * along the view axis `viewForward` under an orthographic view (`isOrtho`). `inverseTangent` is that of
 * the half field of view along x, 1 under an orthographic view. The marks and the read thus fall on the
 * same level and page of a light's map.
 */
export const pagedShadowReceiverPoint = wgslFn(
  'pagedShadowReceiverPoint',
  [PAGED_SHADOW_CONSTANTS_WGSL],
  /* wgsl */ `fn pagedShadowReceiverPoint(shifted:vec3f,axis:vec3f,normalBias:f32,shiftedEye:vec3f,isOrtho:bool,viewForward:vec3f,inverseTangent:f32)->vec3f{
 let fromEye=shifted-shiftedEye;
 var distance=length(fromEye);
 if(isOrtho){distance*=distance/dot(fromEye,viewForward);}
 return shifted+axis*pagedShadowNormalOffsetLength(normalBias,distance,inverseTangent);
}`,
)
