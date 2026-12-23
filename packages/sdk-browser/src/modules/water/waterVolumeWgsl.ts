import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { INVERSE_PI } from '../../../../math/src/wgsl/constants.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'
import { WATER_REFLECTION_CODE } from './waterLayout.ts'

/**
 * THE WATER'S VOLUME: the light a body of water gives toward the eye, seen from above through one
 * layer, integrated analytically along the view ray between the surface and what lies behind it.
 * Depths are metres in the world, centimetres in the law (`WATER_CM`): the coefficients are per
 * centimetre.
 *
 * `waterVolume` takes the surface's point and normal, its depth and the slope of it across the pixel,
 * its specular (the refraction's index follows from its reflectance, or the graph's own), the
 * volume's scattering and absorption coefficients, the phase function's anisotropy and the colour
 * scale of what lies behind, the sun (`WaterSun`: its illuminance, its direction toward it and its
 * shadow), the ambient illuminance, the surface's environment reflectance `fresnel` and the
 * `visibility` the base material leaves it (one minus its coverage), and `separate` whether the sun's in-scattering is kept apart
 * (`sunLuminance`) from the rest, and gives:
 *  - the refracted read of what lies behind, twice: at the pixel, and where the ray the surface's normal bends
 *    (`waterRefract`, its waves included) meets the bed (`waterBend`). The bed is taken level about the pixel, at the
 *    height the first read finds: the ray falls that far, and its end is projected in the view. It moves nothing at the
 *    shore, for an index of one, nor where no bed lies behind the pixel, and is held inside the view (`waterHeld`). An object before the
 *    water hides the bed past its edge: the read turns back there (`waterBeside`). The second read stands where its bilateral weights are not all zero;
 *  - the water's depth, the way of the light through it along that ray (its depth over the view's part of
 *    the ray, never under `WATER_SLANT`), the optical depth of the extinction over it, the transmittance of it, and the
 *    transmittance toward the light sources of the point behind (the fall from the scene to the
 *    surface's height, straight up), which also dims what lies behind it;
 *  - the sun's in-scattering, its phase function taken in the refracted direction of the view
 *    (zero under a total internal reflection), and the ambient's isotropic one, over the share of
 *    the light the volume scatters before it is absorbed;
 *  - the Fresnel of the surface taken off the scattered light (and the sun's, apart) and off what lies
 *    behind: the light reflected is not let in. Off the second, by the share of the reflection the
 *    composite adds (`shore`; none with `thinWaterReflection: 'disabled'`).
 * `luminance` is the visibility times the in-scattering plus the transmittance times what enters of what lies
 * behind (un-exposed, then times the colour scale), `toScene` the transmittance, `toSceneToLight`
 * that and the one toward the light.
 */
export const WATER_VOLUME_WGSL = wgslBlock(
  'WATER_VOLUME_WGSL',
  [WATER_COMMON_WGSL, INVERSE_PI],
  `// The least part of a ray that goes along the view: one nearly across it would have a path without end.
const WATER_SLANT=0.05;
struct WaterSun{illuminance:vec3f,toward:vec3f,shadow:f32,color:vec3f,}
struct WaterVolume{luminance:vec3f,toScene:vec3f,toSceneToLight:vec3f,depth:f32,shore:f32,sunLuminance:vec3f,}
// The depth from which nothing lies behind the water, in metres: under it by far is the least share a texel with no surface (\`WATER_FAR\`) weighs in a read.
const WATER_NO_BED=1e20;
// The bent ray \`r\` as far as the bed the eye's own ray meets a metre past the surface. No longer than the most slanted one under still water.
fn waterBentRay(V:vec3f,r:vec4f,ior:f32)->vec3f{return r.xyz*(V.y/max(-r.y,max(sqrt(max(0.0,1.0-1.0/(ior*ior))),1e-4)));}
// How far in the view, a fraction of it, the ray \`ray\` ends from the surface's point \`P\` of the pixel.
fn waterBend(pixel:vec2f,size:vec2f,P:vec3f,ray:vec3f)->vec2f{
 let moved=uni.viewProj*vec4f(ray,0.0);
 let w=dot(uni.clipW,vec4f(P,1.0))+moved.w;
 if(w<=0.0){return vec2f(0.0);}
 return (moved.xy-waterNdc(pixel,size)*moved.w)/w*vec2f(0.5,-0.5);
}
// \`offset\` held inside the view: whole up to half the room left toward the edge, then ever less, up to three quarters of it. The place read
// still moves on with the pixel, up to the edge.
fn waterHeld(uv:vec2f,offset:vec2f)->vec2f{
 let room=select(uv-water.bounds.xy,water.bounds.zw-uv,offset>vec2f(0.0));
 let share=min(abs(offset)/max(room,vec2f(1e-6)),vec2f(1e6));
 let over=max(share-0.5,vec2f(0.0))*4.0;
 return sign(offset)*room*(min(share,vec2f(0.5))+0.25*over/(1.0+over));
}
// \`held\` where an object before the water hides the place it ends at: the last place before that object, then back over the bed by half
// of what is left. On the pixel's side of the object the bed goes on up to it: no read can give the bed it hides. Where another object
// hides that place too, the last one before the first.
fn waterBeside(uv:vec2f,held:vec2f,surfaceDepth:f32,slope:f32)->vec2f{
 var free=0.0;
 for(var stride=0.5;stride>0.005;stride*=0.5){
  if(any(waterBehind(uv+held*(free+stride),surfaceDepth,slope).weights!=vec4f(0.0))){free+=stride;}
 }
 let back=clamp(uv+held*(1.5*free-0.5),water.bounds.xy,water.bounds.zw)-uv;
 return select(held*free,back,any(waterBehind(uv+back,surfaceDepth,slope).weights!=vec4f(0.0)));
}
fn waterVolume(in:VSOut,surfaceDepth:f32,slope:f32,N:vec3f,V:vec3f,specular:f32,graphIor:f32,scatter:vec3f,absorb:vec3f,phaseG:f32,colorScale:vec3f,sun:WaterSun,ambient:vec3f,fresnel:vec3f,visibility:f32,separate:bool)->WaterVolume{
 var out=WaterVolume(vec3f(0.0),vec3f(1.0),vec3f(1.0),0.0,0.0,vec3f(0.0));
 if(visibility<=0.0){return out;}
 let size=uni.viewport;
 let ior=select(waterIor(0.08*specular),graphIor,graphIor>0.0);
 let uv0=clamp(in.position.xy/size,water.bounds.xy,water.bounds.zw);
 let pixel=waterBehind(uv0,surfaceDepth,slope);
 let below=pixel.depth-surfaceDepth;
 out.shore=saturate(below*WATER_CM*0.02);
 // A wave's normal that turns its back to the eye above the water is brought to the plane the eye sees edge on,
 // a hair on its side: on the plane itself the refraction would take either side.
 let away=min(dot(V,N)-1e-4,0.0)*select(0.0,1.0,V.y>0.0);
 let facing=N-V*away;
 let r=waterRefract(V,facing/max(length(facing),1e-4),1.0/ior);
 let straight=max(dot(water.depthRow.xyz,-V),WATER_SLANT);
 // The read at the pixel, but where the bent ray meets a bed.
 var uv1=uv0;
 var moved=pixel;
 var toward=-V;
 if(r.w>0.5&&r.y<0.0&&V.y>0.0&&below>0.0&&pixel.depth<WATER_NO_BED){
  let bent=waterBentRay(V,r,ior);
  let offset=waterBend(in.position.xy,size,in.view,bent*(below/straight));
  var held=waterHeld(uv0,offset);
  moved=waterBehind(uv0+held,surfaceDepth,slope);
  if(!any(moved.weights!=vec4f(0.0))){
   held=waterBeside(uv0,held,surfaceDepth,slope);
   moved=waterBehind(uv0+held,surfaceDepth,slope);
  }
  uv1=uv0+held;
  // The way to what is read: between the eye's own ray and the bent one, by the share of the offset kept.
  toward=mix(-V,bent,max(dot(held,offset),0.0)/max(dot(offset,offset),1e-20));
 }
 let weightsMoved=moved.weights*moved.mask;
 let useMoved=any(moved.weights!=vec4f(0.0));
 let behindDepth=select(pixel.depth,moved.depth,useMoved);
 let behindUv=select(uv0,uv1,useMoved);
 let behindWeights=select(pixel.weights*pixel.mask,weightsMoved,useMoved);
 // The water's path along the way to what was read: the eye's own where the moved read found nothing.
 let onward=select(straight,max(dot(water.depthRow.xyz,normalize(toward)),WATER_SLANT),useMoved);
 let volumeDepth=max(0.0,behindDepth-surfaceDepth)/onward*WATER_CM;
 let extinction=scatter+absorb;
 let scaleBehind=mix(vec3f(1.0),colorScale,saturate(volumeDepth*0.02));
 let extinctionSafe=max(extinction,vec3f(1e-5));
 var phaseValue=0.0;
 if(r.w>0.5){phaseValue=waterPhase(phaseG,dot(sun.toward*-1.0,r.xyz));}
 let behind=waterWorldAt(behindUv*size,size,behindDepth);
 let fall=max(0.0,(in.view.y-behind.y)*WATER_CM);
 let toLight=exp(-fall*extinction);
 let behindLuminance=waterBehindColor(behindUv,behindWeights)*toLight/uni.preExposure;
 let sunScattered=phaseValue*sun.illuminance;
 let ambientScattered=ambient*(0.25*INVERSE_PI);
 let optical=extinction*volumeDepth;
 let transmittance=exp(-optical);
 let sunTerm=sunScattered*sun.shadow;
 let incoming=ambientScattered+select(sunTerm,vec3f(0.0),separate);
 let share=saturate(scatter*(vec3f(1.0)-transmittance)/extinctionSafe);
 let scattered=incoming*share*(vec3f(1.0)-fresnel);
 // The light the surface reflects is not let in: the share the composite adds, faded in from the shore as there, is taken off
 // what lies behind. With no reflection nothing is added, and nothing taken.
 let entering=vec3f(1.0)-fresnel*select(out.shore,0.0,water.modes.x==${WATER_REFLECTION_CODE.disabled}u);
 out.luminance=visibility*(scattered+transmittance*entering*(behindLuminance*scaleBehind));
 out.toScene=transmittance;
 out.toSceneToLight=transmittance*toLight;
 // The sun's in-scattering kept apart (the separated sun), faded by the Fresnel and the visibility as the rest is.
 out.sunLuminance=select(vec3f(0.0),sunTerm*share*(vec3f(1.0)-fresnel)*visibility,separate);
 out.depth=volumeDepth;
 return out;
}
`,
)
