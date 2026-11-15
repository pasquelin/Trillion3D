import { wgslBlock, wgslVariants } from '../../../../../math/src/wgsl/decl.ts'
import { ATMOSPHERE_SLOT } from '../../../../../sdk-core/src/scene/core/atmospherePack.ts'
import { CLOUD_MATERIAL_WGSL } from './materialWgsl.ts'

/**
 * THE MATERIAL AT A POINT of the cloud layer, for the programs that read it along a ray from the
 * eye: the view tracing and the shadow map's. The program that includes it declares the air's
 * frame (`frame`), the material (`cloudMaterialBindings`) and calls `cloudPointStart` once
 * for the pass's thread, with its layer (the base altitude and the thickness in kilometres and the
 * time in seconds) and the planet's radius in kilometres (`cloudPlanetKm`).
 *
 * A march reads a point in two steps, as the material's conservative density asks: `cloudProbeAt`
 * gives its altitude in the layer and its layout, `cloudProbeDense` tells whether the density bound
 * is above 0, and only then `cloudPointOf` reads the rest of the material. A point whose bound is
 * zero costs the layout's reads and the distortion's (`cloudSiteAt`), which the rest waits on.
 */
export const CLOUD_POINT_WGSL = wgslBlock(
  'CLOUD_POINT_WGSL',
  [CLOUD_MATERIAL_WGSL],
  `
var<private> cloudOrigin:vec3f;
var<private> cloudSceneEye:vec3f;
var<private> cloudPlanetEye:vec3f;
var<private> cloudBottomCm:f32;
var<private> cloudToNorm:f32;
var<private> cloudTime:f32;
/** The planet's radius, kilometres: the air's where the air is present, else the part's. */
fn cloudPlanetKm(airPresent:bool,partKm:f32)->f32{return select(partKm,bottomRadius(),airPresent);}
/** The eye in the scene and from the planet's centre (the origin the points are given from, until
 *  \`cloudMoveOrigin\` moves it), the layer's bottom over a planet of radius \`planetKm\` and the scale of
 *  its altitude, the time, and the material's own (\`cloudMaterialStart\`). */
fn cloudPointStart(layer:vec3f,planetKm:f32){
 cloudOrigin=frame.eye.xyz;
 cloudSceneEye=frame.eye.xyz*CLOUD_M_TO_CM;
 cloudPlanetEye=frame.camera.xyz*CM_PER_KM;
 cloudBottomCm=(planetKm+layer.x)*CM_PER_KM;
 cloudToNorm=1.0/(layer.y*CM_PER_KM);
 cloudTime=layer.z;
 cloudMaterialStart(layer.z);
}
/** Moves the origin the points are given from to \`origin\`, metres in the scene: the ray of a pixel
 *  of an orthographic view starts at the pixel's own point, not at the eye. */
fn cloudMoveOrigin(origin:vec3f){
 cloudPlanetEye+=(origin-cloudOrigin)*CLOUD_M_TO_CM;
 cloudSceneEye=origin*CLOUD_M_TO_CM;
 cloudOrigin=origin;
}
struct CloudPoint{spot:CloudSample,norm:f32,}
/** A point of the layer before its material is read: its altitude in the layer and its layout,
 *  what the conservative density is worked out from. */
struct CloudProbe{site:CloudSite,norm:f32,}
/** The point \`rel\` centimetres from the eye, probed: its altitude in the layer and its layout. */
fn cloudProbeAt(rel:vec3f)->CloudProbe{
 var p:CloudProbe;
 p.norm=saturate((length(cloudPlanetEye+rel)-cloudBottomCm)*cloudToNorm);
 let at=cloudSceneEye+rel;
 p.site=cloudSiteAt(vec3f(at.x,at.z,at.y));
 return p;
}
/** Whether the conservative density of a probed point is above 0: a medium may be there. A march
 *  skips the point, and its material, where it is not. */
fn cloudProbeDense(p:CloudProbe)->bool{return cloudConservativeDensity(p.site)>0.0;}
/** The material of the probed point \`p\` at \`rel\` centimetres from the eye, with its altitude
 *  in the layer. */
fn cloudPointOf(p:CloudProbe,rel:vec3f)->CloudPoint{
 var q:CloudPoint;
 q.norm=p.norm;
 q.spot=cloudMaterialAt(p.norm,rel,cloudTime,p.site);
 return q;
}
/** The material at the point \`rel\` centimetres from the eye, with its altitude in the layer, for
 *  a reader that has no density bound to test first. */
fn cloudPointAt(rel:vec3f)->CloudPoint{return cloudPointOf(cloudProbeAt(rel),rel);}`,
)

/** The cloud's own shadow toward a light, marched through the material (the material's
 *  `rayMarchVolumeShadow`, the default): the extinction of the material along `toward`. */
const SHADOW_MARCH = `/** What the cloud lets through toward a light from the point \`rel\`, an order a channel: the extinction
 *  of the material marched along \`toward\`, its samples spread by their square. The material's extinction is grey: one sum serves every order.
 *  Each sample reads the probe of the sample after it (\`ahead\`) before its own material, the next
 *  point and segment worked out first: a probe asks its point alone, so its reads are in flight while
 *  the sample's material reads, and a sample waits on one read in a row, not two. The last sample
 *  reads none past it. */
fn cloudShadow(rel:vec3f,toward:vec3f,o:CloudOctaves)->vec3f{
 var depth=0.0;
 let reach=cloudTrace.samples.z;
 let each=cloudShadowEach;
 var before=0.0;
 var s=each;
 var after=s*s;
 var share=after-before;
 var at=rel+toward*(reach*(before+share*CLOUD_SHADOW_JITTER));
 var ahead=cloudProbeAt(at);
 loop{
  if(!(s<=1.00001)){break;}
  let probe=ahead;
  let probed=at;
  let part=share;
  s+=each;
  before=after;
  after=s*s;
  share=after-before;
  at=rel+toward*(reach*(before+share*CLOUD_SHADOW_JITTER));
  if(s<=1.00001){ahead=cloudProbeAt(at);}
  if(!cloudProbeDense(probe)){continue;}
  if(probe.norm<=0.0||probe.norm>=1.0){break;}
  depth+=cloudPointOf(probe,probed).spot.extinction.x*part;
 }
 return exp(-depth*(reach*CLOUD_CM_TO_M)*o.extinction);
}`
/** What the sample takes of the cloud's shadow toward each light, in the march's form and in the
 *  form that reads the clouds' shadow map (`cloudMapShadow`, `traceExtraWgsl.ts`). */
const SHADOW_OF_FIRST = 'cloudShadow(rel,lights.first.toward,o)'
const SHADOW_OF_SECOND = 'cloudShadow(rel,lights.second.toward,o)'
const FIRST_FROM_MAP = 'cloudMapShadow(rel,0u,o)'
const SECOND_FROM_MAP = 'cloudMapShadow(rel,1u,o)'
/** The sample's lamps, which a program of no lamp holds no line of: an array by order, that a
 *  register cannot hold. */
const LAMPS_READ = ' let lamps=cloudLocalLights(rel,o);\n'
const LAMPS_TERM = '+lamps[m]'

const LIGHT = `
/** The shadow ray's samples sit mid-segment. */
const CLOUD_SHADOW_JITTER:f32=0.5;
/** The smallest extinction an integral divides by. */
const CLOUD_SAFE_EXTINCTION:f32=0.000001;
var<private> cloudShadowEach:f32;
/** The pass's point (\`cloudPointStart\`), the shadow samples' step, once for the pass's thread. */
fn cloudStart(){
 cloudPointStart(cloudTrace.layer.xyz,cloudPlanetKm(cloudTrace.counts.w==1u,cloudTrace.sky.x));
 cloudShadowEach=1.0/floor(cloudTrace.samples.y);
}
/** The orders of multiple scattering, one a channel: for each, its share of the scattering, of the
 *  extinction and of the phase's lobe against the uniform phase. */
struct CloudOctaves{count:u32,scatter:vec3f,extinction:vec3f,lobe:vec3f,}
fn cloudOctaves()->CloudOctaves{
 let ms=cloudMaterial.multiScatter;
 var o:CloudOctaves;
 o.count=1u+u32(ms.w);
 o.scatter.x=1.0;
 o.extinction.x=1.0;
 o.lobe.x=1.0;
 var s=saturate(ms.x);
 var e=saturate(ms.y);
 var l=saturate(ms.z);
 for(var k=1u;k<o.count;k++){
  o.scatter[k]=o.scatter[k-1u]*s;
  o.extinction[k]=o.extinction[k-1u]*e;
  o.lobe[k]=l;
  s*=s;
  e*=e;
  l*=l;
 }
 return o;
}
/** The phase of the two lobes blended, for a ray that makes \`cosTheta\` with the light. */
fn cloudPhase(cosTheta:f32)->f32{
 let p=cloudMaterial.phase;
 let first=hgPhase(clamp(p.x,-0.999,0.999),-cosTheta);
 let second=hgPhase(clamp(p.y,-0.999,0.999),-cosTheta);
 return first+clamp(p.z,0.0,1.0)*(second-first);
}
/** A light of the air: the direction toward it, its illuminance before the cloud's scale (\`raw\`, what
 *  the ground bounces) and after it, the phase toward the ray. */
struct CloudLight{toward:vec3f,raw:vec3f,illuminance:vec3f,phase:f32,}
/** The air's one or two lights, named and not listed: a sample reads them many times along a ray, and what a
 *  runtime index reaches stands in memory, not in registers. */
struct CloudLights{first:CloudLight,second:CloudLight,count:u32,sky:vec3f,}
/** The light \`toward\`, its illuminance \`outer\` outside the air, \`ground\` the air's transmittance
 *  toward it at the ground, \`scale\` the cloud's, for a ray along \`dir\`. */
fn cloudLightOf(toward:vec3f,outer:vec3f,ground:vec3f,scale:vec3f,dir:vec3f)->CloudLight{
 var l:CloudLight;
 l.toward=toward;
 l.raw=select(outer*ground,outer,cloudTrace.sizes.y==1u);
 l.illuminance=l.raw*scale*f32(cloudTrace.switches.w);
 l.phase=cloudPhase(dot(toward,dir));
 return l;
}
/** The lights of the air for a ray along \`dir\`, and the sky light. */
fn cloudLights(dir:vec3f)->CloudLights{
 let suns=airSuns();
 var l:CloudLights;
 l.count=suns.count;
 l.first=cloudLightOf(suns.list[0].toward,atmo(${ATMOSPHERE_SLOT.sunIlluminance}u).xyz,atmo(${ATMOSPHERE_SLOT.sunTransmittance}u).xyz,cloudTrace.lightScale0.xyz,dir);
 if(suns.count>1u){l.second=cloudLightOf(suns.list[1].toward,atmo(${ATMOSPHERE_SLOT.secondIlluminance}u).xyz,atmo(${ATMOSPHERE_SLOT.secondTransmittance}u).xyz,cloudTrace.lightScale1.xyz,dir);}
 l.sky=cloudDistantSky()*f32(cloudTrace.switches.z);
 return l;
}
${SHADOW_MARCH}
/** A ray's running sums: the light gathered, what it still lets through, and the sums that give
 *  the mean distance of the cloud it met, weighted by what it let through. */
struct CloudAccum{luminance:vec3f,transmittance:vec3f,tapSum:f32,tapWeights:f32,}
/** What a ray gathers: all the samples (\`seen\`), and those before the nearest surface of the pixel's
 *  block (\`nearest\`). */
struct CloudMarched{seen:CloudAccum,nearest:CloudAccum,}
/** Something of each light, named as \`CloudLights\` names them. */
struct CloudEach{first:vec3f,second:vec3f,}
/** The air's transmittance toward each light from the planet-relative point \`planetKm\`: one where
 *  the tint is taken once per ray. */
fn cloudAirToLights(planetKm:vec3f,lights:CloudLights)->CloudEach{
 var air=CloudEach(vec3f(1.0),vec3f(1.0));
 if(cloudTrace.sizes.y!=1u){return air;}
 air.first=transmittanceToward(planetKm,lights.first.toward);
 if(lights.count>1u){air.second=transmittanceToward(planetKm,lights.second.toward);}
 return air;
}
/** The share of each light that reaches the sample, an order a channel, the air's transmittance apart: the
 *  sun's shadow in the opaque scene (the first light alone), and the cloud's own shadow toward each light. */
fn cloudShadowsToLights(rel:vec3f,lights:CloudLights,o:CloudOctaves)->CloudEach{
 var shade=CloudEach(cloudOpaqueShadow(rel)*${SHADOW_OF_FIRST},vec3f(1.0));
 if(lights.count>1u){shade.second=${SHADOW_OF_SECOND};}
 return shade;
}
/** The sample counted in the sums that give the ray's mean distance, weighted by what it lets through. */
fn cloudTapSums(t:f32,contributes:bool,extinction:vec3f,march:ptr<function,CloudMarched>){
 if(!any(extinction>vec3f(0.0))){return;}
 let tr=(*march).seen.transmittance;
 let weight=min(min(tr.x,tr.y),tr.z);
 (*march).seen.tapSum+=t*weight;
 (*march).seen.tapWeights+=weight;
 if(contributes){
  (*march).nearest.tapSum+=t*weight;
  (*march).nearest.tapWeights+=weight;
 }
}
/**
 * One sample's contribution, \`dtMeters\` long at \`t\`, at altitude \`norm\` in the layer: the light of each order, from the most
 * scattered down to the first, integrated against the extinction over the step, added to \`seen\`
 * with what the ray still lets through; the first order lessens that. \`nearest\` gathers the same for
 * the samples before \`closestCm\`, the nearest surface of the pixel's block: a sample at \`closestCm\`
 * is counted in its sums and its light, not in what it still lets through. The ground's bounce
 * (the material's choice) joins the sky light of the first order, while the ray still lets some
 * light through; the lamps' light joins every order.
 */
fn cloudSampleStep(rel:vec3f,t:f32,norm:f32,spot:CloudSample,lights:CloudLights,o:CloudOctaves,dtMeters:f32,closestCm:f32,march:ptr<function,CloudMarched>){
 // No medium here: no light is gathered, whatever reaches the point, and the ray passes through it at the floor of the extinction.
 if(!any(spot.extinction>vec3f(0.0))&&!any(spot.emissive!=vec3f(0.0))){
  let kept=vec3f(exp(-CLOUD_SAFE_EXTINCTION*dtMeters));
  (*march).seen.transmittance*=kept;
  if(closestCm>t){(*march).nearest.transmittance*=kept;}
  return;
 }
 let contributes=t<=closestCm;
 let planetKm=(cloudPlanetEye+rel)/CM_PER_KM;
 let scattering=spot.albedo*spot.extinction;
 let air=cloudAirToLights(planetKm,lights);
 var shade=CloudEach(vec3f(1.0),vec3f(1.0));
 var sky=lights.sky*spot.ambientOcclusion;
 if(any(scattering>vec3f(0.0))){
  let seen=(*march).seen.transmittance;
  if(cloudMaterial.ground.x>0.5&&max(max(seen.x,seen.y),seen.z)>0.01){sky+=cloudGroundLight(rel,air,lights);}
  shade=cloudShadowsToLights(rel,lights,o);
 }
 cloudTapSums(t,contributes,spot.extinction,march);
 let lamps=cloudLocalLights(rel,o);
 // The extinction is grey: what each order keeps over the step is one number of a channel.
 let extinctions=max(spot.extinction.x*o.extinction,vec3f(CLOUD_SAFE_EXTINCTION));
 let keeps=exp(-extinctions*dtMeters);
 for(var j=0u;j<o.count;j++){
  let m=o.count-1u-j;
  var light=select(vec3f(0.0),sky,m==0u)+lamps[m]+air.first*shade.first[m]*lights.first.illuminance*mix(UNIFORM_PHASE,lights.first.phase,o.lobe[m]);
  if(lights.count>1u){light+=air.second*shade.second[m]*lights.second.illuminance*mix(UNIFORM_PHASE,lights.second.phase,o.lobe[m]);}
  let scattered=light*(scattering*o.scatter[m])+spot.emissive;
  let extinction=extinctions[m];
  let kept=keeps[m];
  let gathered=(*march).seen.transmittance*((scattered-scattered*kept)/extinction);
  (*march).seen.luminance+=gathered;
  if(contributes){(*march).nearest.luminance+=gathered;}
  if(m==0u){
   (*march).seen.transmittance*=kept;
   if(closestCm>t){(*march).nearest.transmittance*=kept;}
  }
 }
}
`

/** What a debug view of the tracing (\`CLOUD_DEBUG_VIEW\`) lights the cloud with, as the reference's debug march
 *  does: the first light of the air alone, its illuminance outside the air with the tint of the air
 *  taken at no sample. Each is the plain text and its replacement. */
const DEBUG_LIGHT: readonly (readonly [string, string])[] = [
  ['l.count=suns.count;', 'l.count=min(suns.count,1u);'],
  ['outer,cloudTrace.sizes.y==1u);', 'outer,true);'],
  ['if(cloudTrace.sizes.y!=1u){return air;}', 'return air;'],
]

/** The light's text for a trace that marches the cloud's shadow or reads the clouds' shadow maps,
 *  for a debug view of the tracing or not, and for a program that holds lamps or not. */
const lightWgsl = (fromMap: boolean, debug: boolean, lamps: boolean) => {
  let text = fromMap
    ? LIGHT.replace(SHADOW_MARCH, '')
        .replace(SHADOW_OF_FIRST, FIRST_FROM_MAP)
        .replace(SHADOW_OF_SECOND, SECOND_FROM_MAP)
    : LIGHT
  if (!lamps) text = text.replace(LAMPS_READ, '').replace(LAMPS_TERM, '')
  if (debug) for (const [plain, debugged] of DEBUG_LIGHT) text = text.replace(plain, debugged)
  return wgslBlock('CLOUD_LIGHT_WGSL', [CLOUD_POINT_WGSL], text)
}

const LIGHTS = wgslVariants((fromMap) =>
  wgslVariants((debug) => wgslVariants((lamps) => lightWgsl(fromMap, debug, lamps))),
)

/**
 * THE LIGHT OF ONE SAMPLE of the view tracing: what the lights of the air and the sky give the
 * point of the cloud a ray has reached, and what the point does to the ray.
 *
 * Lengths are centimetres, as the tracing works; the material's extinction is per metre. The
 * program that includes it declares the trace block (`cloudTrace`, `traceLayout.ts`), the air's
 * buffer and frame (`frame`, `directLights`), the material (`cloudMaterialBindings`) and the
 * transmittance table.
 *
 * - The scene's points are given as `rel`, centimetres from the eye along the scene's axes; the
 *   planet's centre is where the air puts it, so a point's altitude in the layer is its distance
 *   from that centre less the layer's bottom radius. The material reads the point with the scene's
 *   height as its third axis.
 * - A light is lit by the air's block: its illuminance outside the air, times the air's
 *   transmittance toward it at the ground, or, with the tint taken at each sample, outside the air
 *   and the air's transmittance toward it at the point; times the light's scattered luminance
 *   scale, nothing where the air's lights do not light the cloud. With no air the block holds the
 *   light's own illuminance and a transmittance of one.
 * - The sky light, where the distant sky light lights the cloud, is the mean radiance of the sky
 *   the air keeps for the haze (with no air, the sky light's own diffuse light: `cloudDistantSky`,
 *   `traceExtraWgsl.ts`), times the material's occlusion (`ambientOcclusion`), which the cloud
 *   material always gives.
 * - Multiple scattering takes `count` orders; the order after another has its scattering, its
 *   extinction and its phase's share of the lobe each squared once more than the one before.
 * - The shadow toward a light is marched through the material from the point, its samples spread
 *   by their square along the ray; it ends where the ray leaves the layer. Where the material's
 *   `rayMarchVolumeShadow` is off, nothing is marched: the shade is read from the clouds' shadow map
 *   of the light (`cloudMapShadow`, `traceExtraWgsl.ts`); the program is made for the one or the
 *   other (`fromMap`).
 * - A debug view of the tracing (`debug`) is lit by the first light alone, with no air's tint.
 */
export const cloudLightWgsl = (fromMap: boolean, debug = false, lamps = true) =>
  LIGHTS(fromMap)(debug)(lamps)
