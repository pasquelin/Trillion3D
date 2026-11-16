import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { DENSITY_VOLUME_RAY_MARCH_WGSL } from './liveShadingWgsl.ts'

/**
 * THE BAKE OF A VOLUME'S MATERIAL (`DensityVolumesBakeMaterialCS`): for each voxel of the texture dvCacheOut, the volume's material evaluated at a
 * point of the voxel, written as one of its three outputs, chosen by the view's first word (0 extinction, 1 albedo, 2 emission). The point is the
 * voxel's centre, or a place in it drawn from the blue noise where the jitter is on (the limits' last word); the view's second word is the pixel
 * format (0 keeps the red channel alone).
 */
export const DENSITY_VOLUME_BAKE_WGSL = wgslBlock(
  'DENSITY_VOLUME_BAKE_WGSL',
  [DENSITY_VOLUME_RAY_MARCH_WGSL],
  `
@compute @workgroup_size(4,4,4)
fn dvBakeMain(@builtin(global_invocation_id) voxel:vec3u){
 dvInit();
 let size=textureDimensions(dvCacheOut);
 if(any(voxel>=size)){return;}
 var jitter=vec3f(0.5);
 if(dv.limits.w>0.5){
  let at=vec2u(voxel.y*size.x+voxel.x,voxel.z);
  jitter=vec3f(blueNoiseVec2(at,dvView.flags.z%8u),blueNoiseScalar(at,dvView.flags.z%8u));
 }
 let uvw=clamp((vec3f(voxel)+jitter)/vec3f(size),vec3f(0.0),vec3f(1.0));
 let local=uvw*2.0*dv.boundsExtent.xyz+dv.boundsOrigin.xyz-dv.boundsExtent.xyz;
 let world=(dv.localToWorld*vec4f(local,1.0)).xyz;
 var value:vec3f;
 if(dvView.svt0.x==0u){value=dvSampleExtinction(local,world);}
 else if(dvView.svt0.x==1u){value=dvSampleAlbedo(local,world);}
 else{value=dvSampleEmission(local,world);}
 if(dvView.svt0.y==0u){value=vec3f(value.x,0.0,0.0);}
 textureStore(dvCacheOut,vec3i(voxel),vec4f(value,1.0));
}
`,
)
