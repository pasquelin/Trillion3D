import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { PI } from '../../../../math/src/wgsl/constants.ts'
import { offSpecularPeakDirection } from '../deferred/ambientCubemapWgsl.ts'
import { ENVIRONMENT_LIGHTING_WGSL } from '../direct/lightingWgsl.ts'
import { cubeCapturesWgsl, type CubeCaptureBindings } from './compositeWgsl.ts'

/**
 * THE LOCAL LIGHT OF A PASS THAT READS THE CUBE CAPTURES, over the bindings `b`: the two hooks the indirect pass's reflection and ambient light
 * take (`reflectionResolveWgsl`, `capturedAmbient`), with the pixel's point (`capturePoint`, which the pass sets from its pixel before it lights it).
 * - `resolvedLocalCover(N, V, rough)`: the captures' light of a lobe in `rgb` and the share of it they leave in `a`, read along the
 *   reflection drawn toward the normal as the roughness widens the lobe (`offSpecularPeakDirection`). The share they leave is the sky's,
 *   or the view probes' where they read the pixel (`resolvedIndirect`), never summed over the captures;
 * - `capturedAmbient(sky, rgb, metal, N, ao)`: with the captures' diffuse light on (the block's flag), the sky light's diffuse light given
 *   way to by the share the captures cover, and theirs added — the captures' light along the normal, as the irradiance of the environment's sum
 *   (`environmentLightingFrom`), under the occlusion `ao`; else the sky light's as it is.
 */
export const capturedLocalLightWgsl = (b: CubeCaptureBindings) =>
  wgslBlock(
    `CAPTURED_LOCAL_LIGHT_WGSL(${b.group}, ${b.cube})`,
    [cubeCapturesWgsl(b), offSpecularPeakDirection, ENVIRONMENT_LIGHTING_WGSL, PI],
    `var<private> capturePoint:vec3f;
fn resolvedLocalCover(N:vec3f,V:vec3f,rough:f32)->vec4f{
 let safe=clamp(rough,0.001,1.0);
 return cubeCapturesAt(capturePoint,N,offSpecularPeakDirection(N,reflect(-V,N),safe),safe,true,false).specular;
}
fn capturedAmbient(sky:vec3f,rgb:vec3f,metal:f32,N:vec3f,ao:f32)->vec3f{
 if(captures.header.z<=0.0){return sky;}
 let local=cubeCapturesAt(capturePoint,N,N,1.0,false,true).diffuse;
 return sky*local.a+environmentLightingFrom(rgb,metal,PI*local.rgb,ao);
}`,
  )
