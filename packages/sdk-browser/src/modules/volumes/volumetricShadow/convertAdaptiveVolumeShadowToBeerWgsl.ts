import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { ADAPTIVE_VOLUME_SHADOW_PARAMS_STRUCT } from './adaptiveVolumeShadowParamsWgsl.ts'
import { ADAPTIVE_VOLUME_SHADOW_WGSL } from './adaptiveVolumeShadowWgsl.ts'

/**
 * AN ADAPTIVE VOLUMETRIC SHADOW MAP AS A BEER SHADOW MAP: each texel's list is read from its first sample to its last, and the first and last
 * of them, with the transmittance at each, make the texel (distance and transmittance, near then far; a list of one has its far sample
 * at distance 0 and transmittance 1). The faces lie side by side in the strip.
 *
 * Bindings: 0 the parameters (uniform), 1 the linked lists (storage, read), 2 the Beer strip (storage texture of `format`, written).
 * Dispatch: a group per 8 x 8 texels, the faces along z.
 */
export const adaptiveVolumeShadowConvertToBeerProgram = (format: 'rgba16float' | 'rgba32float') =>
  wgslProgram(
    `${ADAPTIVE_VOLUME_SHADOW_PARAMS_STRUCT}
@group(0) @binding(0) var<uniform> params:AdaptiveVolumeShadowParams;
@group(0) @binding(1) var<storage,read> adaptiveVolumeShadowLists:array<vec2u>;
@group(0) @binding(2) var beerMap:texture_storage_2d<${format},write>;

@compute @workgroup_size(8,8,1)
fn convertVolumeShadowMapToBeerLaw(@builtin(global_invocation_id) id:vec3u){
 let pixel=id.xy;
 if(any(vec2i(pixel)>=params.resolution)){return;}
 let start=i32(adaptiveVolumeShadowLinearIndex(id.z,pixel,params.resolution))*params.maxSampleCount;
 let first=adaptiveVolumeShadowListSample(adaptiveVolumeShadowLists[start]);
 var far=adaptiveVolumeShadowSample(0.0,1.0);
 var link=adaptiveVolumeShadowListNext(adaptiveVolumeShadowLists[start]);
 for(var hops=0;hops<256&&link!=ADAPTIVE_VOLUME_SHADOW_NULL;hops++){
  far=adaptiveVolumeShadowListSample(adaptiveVolumeShadowLists[start+i32(link)]);
  link=adaptiveVolumeShadowListNext(adaptiveVolumeShadowLists[start+i32(link)]);
 }
 textureStore(beerMap,vec2i(vec2u(id.z*u32(params.resolution.x)+pixel.x,pixel.y)),vec4f(first.x,far.x,first.tau,far.tau));
}`,
    [ADAPTIVE_VOLUME_SHADOW_WGSL],
  )
