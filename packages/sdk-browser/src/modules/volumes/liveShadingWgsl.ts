import { wgslBlock, wgslStruct } from '../../../../math/src/wgsl/decl.ts'
import { DENSITY_VOLUME_INTERSECT_AABB } from './intersectAabbWgsl.ts'

/**
 * THE LIVE SHADING OF A DENSITY VOLUME: the pipeline the volumes take by default
 * ( is 0, the branch at
 * `:1252-1297`). The volume's material is evaluated at each step of the march, never baked into a
 * grid first. A pass marches the ray of each pixel of the (downsampled) image through the volume's
 * bounds, from the camera to the opaque surface, adding the volume's emission and the light it
 * scatters toward the eye, and keeping the transmittance (
 * `RenderSingleScatteringWithLiveShading`; the march,
 * `RayMarchSingleScattering`). Before it, a pass fills the lighting cache: for each voxel of a 3D
 * texture over the bounds, the light the lights give the voxel's centre, shadowed by the scene and
 * by the volume itself (`RenderLightingCacheWithLiveShadingCS`, `ComputeInscattering`), so that the
 * march reads the in-scattered light with one fetch a step (the default `LightingCache` 2).
 *
 * The program that includes these declares what the volume and the frame provide:
 *
 * - `dv`, a uniform of `DvVolume`;
 * - `dvSampleExtinction`, `dvSampleAlbedo`, `dvSampleEmission(local, world)->vec3f`, the volume
 *   material's three outputs at a point (`subsurfaceColor`, `baseColor`, `emissive`;
 *`SampleExtinctionCoefficients` held to
 *   [0, 65000], the emission the same, the albedo to [0, 1]);
 * - `dvSampleLightingCache(uvw)->vec3f` (the cache, filtered), `dvFog(cameraRelative, rayT)->vec4f`
 *   (the height and volumetric fog at a point of the ray: radiance in rgb, transmittance in alpha;
 *   one when the fog is off), `dvPreExposure()`;
 * - `dvPixelRay(viewPixel)->DvPixelRay` (the camera's ray and the opaque depth of a pixel),
 *   `dvLoadLighting(pixel)` and `dvStoreLighting(pixel, value)` (the radiance image and its alpha,
 *   the transmittance so far), `dvDownsample()`, `dvFrameIndex()`, `dvBlueNoise(pixel)->f32`.
 */

/** What a volume gives the pass, in the order the buffer holds it (`DvVolume`). Vectors are padded to four. */
const DENSITY_VOLUME_UNIFORM = wgslStruct(
  'DvVolume',
  [],
  `struct DvVolume{
 localToWorld:mat4x4f,
 worldToLocal:mat4x4f,
 boundsOrigin:vec4f,
 boundsExtent:vec4f,
 resolution:vec4f,
 cacheResolution:vec4f,
 step:vec4f,
 limits:vec4f,
 flags:vec4u,
 light:vec4u,
}`,
)

/** The camera's ray of a pixel: its origin and unit direction in the world, the opaque depth along the
 *  view (metres) and the ray's length per unit of that depth. */
export const DENSITY_VOLUME_PIXEL_RAY = wgslStruct(
  'DvPixelRay',
  [],
  `struct DvPixelRay{origin:vec3f,direction:vec3f,depth:f32,perDepth:f32,}`,
)

/** The march of one ray and the end of it. */
const DENSITY_VOLUME_RAY = wgslStruct(
  'DvRay',
  [],
  `struct DvRay{
 localOrigin:vec3f,
 localDirection:vec3f,
 tMin:f32,
 tMax:f32,
 worldOrigin:vec3f,
 worldDirection:vec3f,
 toWorldScale:f32,
 jitter:f32,
 stepSize:f32,
 maxSteps:u32,
 emission:bool,
 direct:bool,
}`,
)

/** The ray marching: the box, the step, and the single scattering. `dv.step` holds the step size, the
 *  step factor, the shadow step size and the shadow step factor; `dv.limits` the farthest view ray,
 *  the farthest shadow ray, the most steps and the jitter switch; `dv.flags` whether emission and
 *  transmittance are applied, whether direct lighting is, whether shadow transmittance is, and the
 *  mode of the fog's in-scattering (0 none, 1 reference, 2 linear approximation); dv.light.x the one light a pass
 *  of the transmittance cache is for (4294967295 for all); with mode 1 only the last pass applies the emission and sets the
 *  transmittance (dv.flags.x). */
export const DENSITY_VOLUME_RAY_MARCH_WGSL = wgslBlock(
  'DENSITY_VOLUME_RAY_MARCH_WGSL',
  [
    DENSITY_VOLUME_UNIFORM,
    DENSITY_VOLUME_PIXEL_RAY,
    DENSITY_VOLUME_RAY,
    DENSITY_VOLUME_INTERSECT_AABB,
  ],
  `
/** The step along a local ray: the step size where it is set, else the smallest distance across a
 *  voxel along the ray times the step factor; held at 0.01 or more. */
fn dvStepSize(direction:vec3f,size:f32,factor:f32)->f32{
 var step=size;
 if(step<=0.0){
  let voxel=dv.boundsExtent.xyz/dv.resolution.xyz;
  let along=abs(voxel/direction);
  step=min(along.x,min(along.y,along.z))*factor;
 }
 return max(step,0.01);
}
/** The step of the view ray. */
fn dvViewStepSize(direction:vec3f)->f32{return dvStepSize(direction,dv.step.x,dv.step.y);}
/** The step of a shadow ray. */
fn dvShadowStepSize(direction:vec3f)->f32{return dvStepSize(direction,dv.step.z,dv.step.w);}
/** The step lengthened where the box's diagonal would take more than the most steps. */
fn dvRecalculateStepSize(ray:DvRay)->f32{
 let diagonal=length(2.0*dv.boundsExtent.xyz);
 let count=u32(max(diagonal/ray.stepSize,1.0));
 return select(ray.stepSize,diagonal/f32(ray.maxSteps),count>ray.maxSteps);
}
/** The march of a ray: the steps it takes between its ends at its step (set in ray). */
fn dvStepCount(ray:ptr<function,DvRay>)->u32{
 (*ray).stepSize=dvRecalculateStepSize(*ray);
 return u32(max(ceil(abs((*ray).tMax-(*ray).tMin)/(*ray).stepSize),1.0));
}
/** A ray from localOrigin to localDirection inside the box, its scale to the world's the world length of its
 *  end over its local one. */
fn dvMakeRay(localOrigin:vec3f,localDirection:vec3f,tMin:f32,tMax:f32,worldOrigin:vec3f,worldDirection:vec3f,jitter:f32,stepSize:f32,maxSteps:u32,emission:bool,direct:bool)->DvRay{
 var ray:DvRay;
 ray.localOrigin=localOrigin;ray.localDirection=localDirection;ray.tMin=tMin;ray.tMax=tMax;
 ray.worldOrigin=worldOrigin;ray.worldDirection=worldDirection;
 let end=(dv.localToWorld*vec4f(localOrigin+localDirection*tMax,1.0)).xyz;
 ray.toWorldScale=length(end-worldOrigin)/tMax;
 ray.jitter=jitter;ray.stepSize=stepSize;ray.maxSteps=maxSteps;ray.emission=emission;ray.direct=direct;
 return ray;
}
/** The transmittance of a ray through the box with no lighting: the extinction summed over the steps. */
fn dvComputeTransmittance(worldOrigin:vec3f,toLight:vec3f,maxSteps:u32)->vec3f{
 let worldEnd=worldOrigin+toLight;
 let worldDirection=normalize(toLight);
 let localOrigin=(dv.worldToLocal*vec4f(worldOrigin,1.0)).xyz;
 let localEnd=(dv.worldToLocal*vec4f(worldEnd,1.0)).xyz;
 var localDirection=localEnd-localOrigin;
 let tMax=length(localDirection);
 localDirection/=tMax;
 var ray=dvMakeRay(localOrigin,localDirection,0.0,tMax,worldOrigin,worldDirection,0.5,dvShadowStepSize(localDirection),maxSteps,false,false);
 let span=dvIntersectAabb(ray.localOrigin,ray.localDirection,ray.tMin,ray.tMax,dv.boundsOrigin.xyz-dv.boundsExtent.xyz,dv.boundsOrigin.xyz+dv.boundsExtent.xyz);
 var transmittance=vec3f(1.0);
 if(span.y-span.x>0.0){
  ray.tMin=span.x;ray.tMax=span.y;
  let count=dvStepCount(&ray);
  for(var i=0u;i<count;i++){
   let t=ray.tMin+ray.stepSize*(ray.jitter+f32(i));
   let local=ray.localOrigin+ray.localDirection*t;
   let world=ray.worldOrigin+ray.worldDirection*t*ray.toWorldScale;
   transmittance*=exp(-dvSampleExtinction(local,world)*ray.stepSize);
   if(all(transmittance<vec3f(1.0e-7))){return vec3f(0.0);}
  }
 }
 return transmittance;
}
/** The world distance a cache voxel is biased by along the light: its diagonal times the voxel bias
 *  (GetLightingCacheVoxelBias); none where the volume has no cache. */
fn dvShadowBias()->f32{
 if(!all(dv.cacheResolution.xyz>vec3f(0.0))){return 0.0;}
 let voxel=2.0*dv.boundsExtent.xyz/dv.cacheResolution.xyz;
 return length((dv.localToWorld*vec4f(voxel,0.0)).xyz)*dv.cacheResolution.w;
}
/** The light a lit voxel keeps once the volume shadows it: radiance the light's colour times its
 *  attenuation and the scene's shadow at world, shadowed by the volume toward the light when the
 *  volume casts on itself (ComputeInscattering, without the light's own terms). */
fn dvShadowedInscattering(world:vec3f,radiance:vec3f,toLight:vec3f,bias:f32,applyShadow:bool)->vec3f{
 var result=radiance;
 if(any(result>vec3f(0.0))&&applyShadow){
  let direction=normalize(toLight);
  let biased=world+direction*bias;
  if(dv.flags.z==1u){
   // The transmittance toward the light, cached (mode 1, DIM_USE_TRANSMITTANCE_VOLUME): one fetch.
   let local=(dv.worldToLocal*vec4f(biased,1.0)).xyz;
   result*=dvSampleLightingCache(saturate((local-(dv.boundsOrigin.xyz-dv.boundsExtent.xyz))/(2.0*dv.boundsExtent.xyz)));
  }else{
   result*=dvComputeTransmittance(biased,toLight,u32(dv.limits.z));
  }
 }
 return result;
}
/** The march of a ray through the volume: the emission and the light scattered toward the eye, from the lighting cache, added to radiance, and the
 *  transmittance through it, held in transmittance (RayMarchSingleScattering, the in-scattering volume and the fog's linear approximation or reference). Gives
 *  the local distance of the first step with extinction (the ray's end where none has) and, in atFirst, the transmittance there. */
fn dvRayMarch(ray:DvRay,count:u32,radiance:ptr<function,vec3f>,transmittance:ptr<function,vec3f>,atFirst:ptr<function,vec3f>)->f32{
 var scatterTMin=ray.tMax;
 var fogRadiance=vec3f(0.0);
 let startTransmittance=*transmittance;
 var previousTransmittance=*transmittance;
 var previousFog=vec4f(0.0);
 let fogMode=dv.flags.w;
 let worldFogT=array<f32,2>(ray.tMin*ray.toWorldScale,ray.tMax*ray.toWorldScale);
 var fogAtEnds=array<vec4f,2>(vec4f(0.0),vec4f(0.0));
 if(fogMode==2u){
  for(var i=0;i<2;i++){fogAtEnds[i]=dvFog(ray.worldDirection*worldFogT[i],worldFogT[i]);}
 }
 var step=ray.stepSize;
 let jitterSize=step*ray.jitter;
 let boundsMin=dv.boundsOrigin.xyz-dv.boundsExtent.xyz;
 for(var i=0u;i<count;i++){
  var localT=ray.tMin+ray.stepSize*(ray.jitter+f32(i));
  if(i==count-1u){step=ray.tMax-(localT-jitterSize);}
  let worldT=localT*ray.toWorldScale;
  let local=ray.localOrigin+ray.localDirection*localT;
  let world=ray.worldOrigin+ray.worldDirection*worldT;
  let extinction=dvSampleExtinction(local,world);
  if(ray.emission){
   *radiance=*radiance+dvSampleEmission(local,world)*step*(*transmittance);
   if(dv.light.y==2u){
    *radiance=*radiance+dvIndirectInscattering(world)*(dvSampleAlbedo(local,world)*extinction)*(*transmittance)*step;
   }
  }
  if(ray.direct&&any(extinction>vec3f(0.0))){
   var scatter=vec3f(0.0);
   let albedo=dvSampleAlbedo(local,world);
   if(any(albedo>vec3f(0.0))){
    let uvw=saturate((local-boundsMin)/(2.0*dv.boundsExtent.xyz));
    // The cache of the in-scattered light (mode 2), else the lights at each step
    var inscattering:vec3f;
    if(dv.flags.z==2u){inscattering=dvSampleLightingCache(uvw)/dvPreExposure();}
    else{inscattering=dvInscatteringAt(world,dvShadowBias());}
    scatter=inscattering*(albedo*extinction)*(1.0/(4.0*3.14159265358979))*(*transmittance)*step;
   }
   if(fogMode==1u||fogMode==2u){
    var fog:vec4f;
    if(fogMode==1u){fog=dvFog(ray.worldDirection*worldT,worldT);}
    else{fog=mix(fogAtEnds[0],fogAtEnds[1],saturate((worldT-worldFogT[0])/(worldFogT[1]-worldFogT[0])));}
    scatter*=fog.a;
    let delta=clamp((*transmittance)/previousTransmittance,vec3f(0.0),vec3f(1.0));
    fogRadiance+=(fog.rgb-previousFog.rgb)*delta;
    previousFog=fog;
   }
   *radiance=*radiance+scatter;
  }
  if(any(extinction>vec3f(0.0))){
   if(scatterTMin==ray.tMax){scatterTMin=localT;*atFirst=*transmittance;}
  }
  *transmittance=*transmittance*exp(-extinction*step);
  if(all((*transmittance)<vec3f(1.0e-7))){*transmittance=vec3f(0.0);break;}
 }
 if(fogMode!=0u){
  *radiance=*radiance+fogRadiance*clamp(startTransmittance-(*transmittance),vec3f(0.0),vec3f(1.0));
 }
 return scatterTMin;
}
`,
)
