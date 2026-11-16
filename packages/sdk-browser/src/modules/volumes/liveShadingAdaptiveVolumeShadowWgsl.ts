import { wgslBlock, wgslStruct } from '../../../../math/src/wgsl/decl.ts'
import { BEER_BUILD_WGSL } from './beerShadowMapWgsl.ts'
import { ADAPTIVE_VOLUME_SHADOW_LIST_EDIT_WGSL } from './volumetricShadow/adaptiveVolumeShadowListEditWgsl.ts'
import { ADAPTIVE_VOLUME_SHADOW_WGSL } from './volumetricShadow/adaptiveVolumeShadowWgsl.ts'

/** The bytes of the adaptive map's parameters (`AdaptiveVolumeShadowBuildParams`). */
export const ADAPTIVE_VOLUME_SHADOW_BUILD_PARAMS_BYTES = 16

/** What the build of the adaptive map keeps of the settings: the samples a texel holds at most, whether the samples are compressed as they are made,
 *  and the absolute and relative errors under which one is dropped. */
const ADAPTIVE_VOLUME_SHADOW_BUILD_PARAMS = wgslStruct(
  'AdaptiveVolumeShadowBuildParams',
  [],
  `struct AdaptiveVolumeShadowBuildParams{maxSampleCount:i32,compress:i32,absoluteError:f32,relativeError:f32,}`,
)

/**
 * THE BUILDING OF THE ADAPTIVE VOLUMETRIC SHADOW MAP BY ONE VOLUME (RenderVolumetricShadowMapForLightWithLiveShadingCS, the adaptive type,
 * DensityVolumesLiveShadingShadows.usf:324-647): a thread a texel of a face, the ray of the light through it marched through the volume
 * with the volume's shadow step like the beer map's, and a sample (the distance, the luminance of the transmittance) added to the texel's linked
 * list whenever the transmittance leaves the line the last sample's extinction would have kept it on by more than both errors. A list ends with
 * the transmittance at the last place with extinction; a ray that meets the volume nowhere is a list of one sample at distance 0. The program
 * declares adaptiveVolumeShadowList (the read-write storage array of two-word entries, a run of maxSampleCount entries a texel), adaptiveVolumeShadowParams (a uniform of
 * AdaptiveVolumeShadowBuildParams) and what the beer map's build declares.
 */
export const ADAPTIVE_VOLUME_SHADOW_BUILD_WGSL = wgslBlock(
  'ADAPTIVE_VOLUME_SHADOW_BUILD_WGSL',
  [
    ADAPTIVE_VOLUME_SHADOW_BUILD_PARAMS,
    ADAPTIVE_VOLUME_SHADOW_WGSL,
    ADAPTIVE_VOLUME_SHADOW_LIST_EDIT_WGSL,
    BEER_BUILD_WGSL,
  ],
  `
@compute @workgroup_size(8,8,1)
fn dvAdaptiveVolumeShadowMain(@builtin(global_invocation_id) id:vec3u){
 dvInit();
 if(id.x>=dvShadow.info.z||id.y>=dvShadow.info.z||id.z>=dvShadow.info.x){return;}
 let face=id.z;
 let resolution=vec2i(i32(dvShadow.info.z));
 let pixel=i32(adaptiveVolumeShadowLinearIndex(face,id.xy,resolution))*adaptiveVolumeShadowParams.maxSampleCount;
 let uv=(vec2f(id.xy)+vec2f(0.5))/vec2f(f32(dvShadow.info.z));
 let ray=beerRayOf(face,uv);
 let worldOrigin=ray[0];
 let worldDirection=ray[1];
 let worldEnd=worldOrigin+worldDirection*dv.limits.x;
 let localOrigin=(dv.worldToLocal*vec4f(worldOrigin,1.0)).xyz;
 let localEnd=(dv.worldToLocal*vec4f(worldEnd,1.0)).xyz;
 var localDirection=localEnd-localOrigin;
 let localLength=length(localDirection);
 localDirection/=localLength;
 let span=dvIntersectAabb(localOrigin,localDirection,0.0,localLength,dv.boundsOrigin.xyz-dv.boundsExtent.xyz,dv.boundsOrigin.xyz+dv.boundsExtent.xyz);
 if(span.y-span.x<=0.0){
  var only=adaptiveVolumeShadowListSetSample(vec2u(0u),adaptiveVolumeShadowSample(0.0,1.0));
  only=adaptiveVolumeShadowListSetPrev(only,ADAPTIVE_VOLUME_SHADOW_NULL);
  adaptiveVolumeShadowList[pixel]=adaptiveVolumeShadowListSetNext(only,ADAPTIVE_VOLUME_SHADOW_NULL);
  return;
 }
 let jitter=select(0.0,dvBlueNoise(id.xy),dv.limits.w>0.5);
 var marching=dvMakeRay(localOrigin,localDirection,span.x,span.y,worldOrigin,worldDirection,jitter,dvShadowStepSize(localDirection),u32(dv.limits.z),false,false);
 let count=dvStepCount(&marching);
 var step=marching.stepSize;
 let jitterSize=step*jitter;
 let compress=adaptiveVolumeShadowParams.compress!=0;
 var transmittance=vec3f(1.0);
 var expectedExtinction=vec3f(0.0);
 var expectedTransmittance=vec3f(1.0);
 var prevElement=i32(ADAPTIVE_VOLUME_SHADOW_NULL);
 var element=0;
 var lastWorldT=span.x*marching.toWorldScale;
 for(var i=0u;i<count;i++){
  let localT=min(span.x+marching.stepSize*(jitter+f32(i)),span.y);
  if(i==count-1u){step=span.y-(localT-jitterSize);}
  let worldT=localT*marching.toWorldScale;
  let extinction=dvSampleExtinction(localOrigin+localDirection*localT,worldOrigin+worldDirection*worldT);
  transmittance*=exp(-extinction*step);
  if(any(extinction>vec3f(0.0))){
   lastWorldT=worldT;
   let grey=dot(transmittance,vec3f(0.2126,0.7152,0.0722));
   if(element==0){
    adaptiveVolumeShadowAddSample(adaptiveVolumeShadowSample(worldT,grey),pixel,&prevElement,&element);
    expectedExtinction=extinction;
    expectedTransmittance=transmittance;
   }else{
    // A sample is kept when the transmittance has left the line the last sample's extinction would have followed.
    expectedTransmittance*=exp(-expectedExtinction*step);
    let absoluteError=length(transmittance-expectedTransmittance);
    let relativeError=length((transmittance-expectedTransmittance)/expectedTransmittance);
    if(absoluteError>adaptiveVolumeShadowParams.absoluteError&&relativeError>adaptiveVolumeShadowParams.relativeError){
     adaptiveVolumeShadowAddOrReplaceSample(adaptiveVolumeShadowSample(worldT,grey),pixel,adaptiveVolumeShadowParams.maxSampleCount,compress,&prevElement,&element);
     expectedExtinction=extinction;
     expectedTransmittance=transmittance;
    }
   }
  }
  if(all(transmittance<vec3f(1.0e-7))){transmittance=vec3f(0.0);break;}
 }
 // Stitch up the previous entry and end the list with the transmittance at the last place with extinction.
 if(prevElement!=i32(ADAPTIVE_VOLUME_SHADOW_NULL)){
  adaptiveVolumeShadowList[pixel+prevElement]=adaptiveVolumeShadowListSetNext(adaptiveVolumeShadowList[pixel+prevElement],u32(element));
 }
 var last=adaptiveVolumeShadowListSetSample(vec2u(0u),adaptiveVolumeShadowSample(lastWorldT,dot(transmittance,vec3f(0.2126,0.7152,0.0722))));
 last=adaptiveVolumeShadowListSetPrev(last,u32(prevElement));
 adaptiveVolumeShadowList[pixel+element]=adaptiveVolumeShadowListSetNext(last,ADAPTIVE_VOLUME_SHADOW_NULL);
}
`,
)
