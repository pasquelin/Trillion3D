import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { INVERSE_PI } from '../../../../math/src/wgsl/constants.ts'
import { LIT_VIEW } from '../../lighting/direct/litViewWgsl.ts'
import { WATER_REFLECTION_CODE } from './waterLayout.ts'
import { WATER_WAY_WGSL } from './waterWayWgsl.ts'

const WATER_VOLUME_TEXT = `struct WaterSun{illuminance:vec3f,toward:vec3f,shadow:f32,color:vec3f,}
// Whether the shading tells the temporal pass of the bed it shows, for an image drawn smaller than its display: a variant.
override WATER_STEADY_BED:bool=false;
// Whether the shading writes the sky's share of its colour, for the fog the image draws into textures of its own: a variant.
override WATER_SKY_SHARE:bool=false;
// What the water shows of it (\`waterShownBed\`): its colour, the index where it is most of what the pixel shows, 0 elsewhere, and where the colour was read, off the pixel.
struct WaterSeen{color:vec3f,bend:f32,place:vec2f,}
const WATER_NOT_SEEN=WaterSeen(vec3f(0.0),0.0,vec2f(0.0));
struct WaterVolume{luminance:vec3f,toScene:vec3f,toSceneToLight:vec3f,depth:f32,shore:f32,sunLuminance:vec3f,seen:WaterSeen,skyShare:vec3f,}
// What lies behind the water where the bent ray \`bent\` meets it (\`waterRefract\`): the water's way to it and its fall under the surface, in centimetres,
// how far the pixel lies from the shore, 0 to 1, the index it is seen through, 0 where no bed lies there; its place in the scene's copy (\`at\`) and the texels read there;
// how far ripples bring apart what two pixels beside each other read (\`waterSole\`); its colour, read at once where nothing is told of it: a card keeps the texels' weights out of its registers else; the way along which what hides it stands (\`waterAcross\`);
// and the share of the read that is the sky, where no surface lies there.
struct WaterBed{way:f32,bent:vec4f,fall:f32,shore:f32,bend:f32,at:vec2f,behind:WaterBehind,spread:f32,color:vec3f,across:vec2f,sky:f32,}
const WATER_NO_READ=WaterBed(0.0,vec4f(0.0),0.0,0.0,0.0,vec2f(0.0),WaterBehind(0.0,vec4f(0.0),false),0.0,vec3f(0.0),vec2f(0.0),0.0);
// The light the surface reflects is not let in: the share the composite adds, faded in from the shore as there, is taken off
// what lies behind. Where nothing is added, no reflection or the view of the indirect diffuse light, nothing is taken.
fn waterEntering(fresnel:vec3f,shore:f32)->vec3f{
 return vec3f(1.0)-fresnel*select(shore,0.0,water.modes.x==${WATER_REFLECTION_CODE.disabled}u||uni.lightView==${LIT_VIEW.indirectDiffuse}u);
}
fn waterBed(in:VSOut,surfaceDepth:f32,slope:f32,N:vec3f,V:vec3f,specular:f32,graphIor:f32)->WaterBed{
 let size=uni.viewport;
 let ior=select(waterIor(0.08*specular),graphIor,graphIor>0.0);
 let uv0=clamp(in.position.xy/size,water.bounds.xy,water.bounds.zw);
 var pixel=waterBehind(uv0,surfaceDepth,slope);
 let below=pixel.depth-surfaceDepth;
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
  let met=waterMet(WaterEye(in.position.xy,uv0,size,in.view,V,surfaceDepth,slope,straight),waterBentRay(V,r,ior),pixel);
  moved=met.behind;
  uv1=uv0+met.offset;
  toward=met.toward;
 }
 let useMoved=moved.found;
 let behindDepth=select(pixel.depth,moved.depth,useMoved);
 let behindUv=select(uv0,uv1,useMoved);
 // The water's path along the way to what was read: the eye's own where the moved read found nothing.
 let onward=select(straight,max(dot(water.depthRow.xyz,normalize(toward)),WATER_SLANT),useMoved);
 let volumeDepth=max(0.0,behindDepth-surfaceDepth)/onward*WATER_CM;
 let behind=waterWorldAt(behindUv*size,size,behindDepth);
 let fall=max(0.0,(in.view.y-behind.y)*WATER_CM);
 let shore=saturate(below*WATER_CM*0.02);
 // The quad is asked whatever this pixel shows. Where the temporal pass does not take the bed where it is read, it is read between four texels.
 var spread=1e9;
 if(WATER_STEADY_BED&&water.refraction.w==1.0){spread=waterTurned(N.xz,in.view.xz)*(1.0-1.0/ior)*fall/WATER_CM;}
 if(useMoved){pixel=moved;}
 var color=vec3f(0.0);
 if(!WATER_STEADY_BED){color=waterBehindColor(behindUv,pixel.weights);}
 // A read is as deep as the share of its texels with no surface; none over a bed.
 var sky=0.0;
 if(WATER_SKY_SHARE){sky=select(0.0,saturate(behindDepth/WATER_FAR),behindDepth>=WATER_NO_BED);}
 return WaterBed(volumeDepth,r,fall,shore,select(0.0,ior,behindDepth<WATER_NO_BED),behindUv,pixel,spread,color,waterAcross,sky);
}
// The bed read, where the share \`passed\` of its light comes to the eye.
fn waterShownBed(bed:WaterBed,passed:vec3f)->WaterSeen{
 if(!WATER_STEADY_BED){return WaterSeen(bed.color,0.0,vec2f(0.0));}
 // The bed is most of what the pixel shows where more than half of its light comes to the eye. There one texel of it is read, as far
 // as \`waterSole\` says, and its place said.
 let most=bed.bend>0.0&&passed.x+passed.y+passed.z>1.5;
 var sole=0.0;
 if(most){sole=waterSole(bed.spread);}
 let read=waterBedColor(bed.at,bed.behind,sole);
 // Beside what hides the bed, the pixels of a row all read the one place at its edge: a shift of the pixel along that row shows the same. The
 // image's own shift is taken out along it, or each column of the display would keep the images shifted its way, and stand apart from the next.
 let place=read.place+bed.across*(select(0.0,dot(bed.across,water.jitter.xy),water.refraction.w==1.0)-dot(bed.across,read.place));
 return WaterSeen(read.color,select(0.0,bed.bend,most),place);
}
fn waterVolume(bed:WaterBed,scatter:vec3f,absorb:vec3f,phaseG:f32,colorScale:vec3f,sun:WaterSun,ambient:vec3f,fresnel:vec3f,visibility:f32,separate:bool)->WaterVolume{
 var out=WaterVolume(vec3f(0.0),vec3f(1.0),vec3f(1.0),0.0,0.0,vec3f(0.0),WATER_NOT_SEEN,vec3f(0.0));
 if(visibility<=0.0){return out;}
 out.shore=bed.shore;
 let extinction=scatter+absorb;
 let scaleBehind=mix(vec3f(1.0),colorScale,saturate(bed.way*0.02));
 let extinctionSafe=max(extinction,vec3f(1e-5));
 var phaseValue=0.0;
 if(bed.bent.w>0.5){phaseValue=waterPhase(phaseG,dot(sun.toward*-1.0,bed.bent.xyz));}
 let toLight=exp(-bed.fall*extinction);
 let sunScattered=phaseValue*sun.illuminance;
 let ambientScattered=ambient*(0.25*INVERSE_PI);
 let optical=extinction*bed.way;
 let transmittance=exp(-optical);
 let sunTerm=sunScattered*sun.shadow;
 let incoming=ambientScattered+select(sunTerm,vec3f(0.0),separate);
 let share=saturate(scatter*(vec3f(1.0)-transmittance)/extinctionSafe);
 let scattered=incoming*share*(vec3f(1.0)-fresnel);
 let entering=waterEntering(fresnel,out.shore);
 out.seen=waterShownBed(bed,visibility*transmittance*entering);
 let behindLuminance=out.seen.color*toLight/uni.preExposure;
 out.luminance=visibility*(scattered+transmittance*entering*(behindLuminance*scaleBehind));
 if(WATER_SKY_SHARE){out.skyShare=visibility*transmittance*entering*scaleBehind*bed.sky;}
 out.toScene=transmittance;
 out.toSceneToLight=transmittance*toLight;
 // The sun's in-scattering kept apart (the separated sun), faded by the Fresnel and the visibility as the rest is.
 out.sunLuminance=select(vec3f(0.0),sunTerm*share*(vec3f(1.0)-fresnel)*visibility,separate);
 out.depth=bed.way;
 return out;
}
`

/**
 * THE WATER'S VOLUME: the light a body of water gives toward the eye, seen from above through one
 * layer, integrated analytically along the view ray between the surface and what lies behind it.
 * Depths are metres in the world, centimetres in the law (`WATER_CM`): the coefficients are per
 * centimetre.
 *
 * `waterBed` takes the surface's point and normal, its depth and the slope of it across the pixel and its specular (the
 * refraction's index follows from its reflectance, or the graph's own) and finds what lies behind. The fragment asks it before it lights
 * anything: a card keeps what is alive across that search out of its registers. `waterVolume` takes the bed found, the
 * volume's scattering and absorption coefficients, the phase function's anisotropy and the colour
 * scale of what lies behind, the sun (`WaterSun`: its illuminance, its direction toward it and its
 * shadow), the ambient illuminance, the surface's environment reflectance `fresnel` and the
 * `visibility` the base material leaves it (one minus its coverage), and `separate` whether the sun's in-scattering is kept apart
 * (`sunLuminance`) from the rest, and gives:
 *  - the refracted read of what lies behind, twice: at the pixel, and where the ray the surface's normal bends
 *    (`waterRefract`, its waves included) meets the scene (`waterMet`, `waterWayWgsl.ts`). It moves nothing at the shore, for an
 *    index of one, nor where no bed lies behind the pixel. The second read stands where its bilateral weights are not all zero;
 *  - the water's depth, the way of the light through it along that ray (its depth over the view's part of
 *    the ray, never under `WATER_SLANT`), the optical depth of the extinction over it, the transmittance of it, and the
 *    transmittance toward the light sources of the point behind (the fall from the scene to the
 *    surface's height, straight up), which also dims what lies behind it;
 *  - the sun's in-scattering, its phase function taken in the refracted direction of the view
 *    (zero under a total internal reflection), and the ambient's isotropic one, over the share of
 *    the light the volume scatters before it is absorbed;
 *  - the Fresnel of the surface taken off the scattered light (and the sun's, apart) and off what lies
 *    behind: the light reflected is not let in. Off the second, by the share of the reflection the
 *    composite adds (`shore`; none with `thinWaterReflection: 'disabled'`, nor in the view of the indirect diffuse light).
 * `seen` is what the water shows of the bed (`waterShownBed`): `bend` is the index it is seen through where more than half of its light
 * reaches the eye, 0 elsewhere: what the surface reflects, the water scatters or a coverage hides is then the most of the pixel.
 * `luminance` is the visibility times the in-scattering plus the transmittance times what enters of what lies
 * behind (un-exposed, then times the colour scale), `toScene` the transmittance, `toSceneToLight`
 * that and the one toward the light, `skyShare` the share of the luminance what lies behind has where that is the sky, none over a bed.
 */
export const WATER_VOLUME_WGSL = (pyramid: boolean) =>
  wgslBlock(
    `WATER_VOLUME_WGSL(${pyramid})`,
    [WATER_WAY_WGSL(pyramid), INVERSE_PI],
    WATER_VOLUME_TEXT,
  )
