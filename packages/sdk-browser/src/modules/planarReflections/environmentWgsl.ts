import { frameAround } from '../../../../math/src/wgsl/basis.ts'
import { PI } from '../../../../math/src/wgsl/constants.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { luminance } from '../../../../math/src/wgsl/color.ts'
import { unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import { cubeCapturesWgsl } from '../../lighting/cubeCapture/compositeWgsl.ts'
import { offSpecularPeakDirection } from '../../lighting/deferred/ambientCubemapWgsl.ts'
import { REFLECTION_GROUP, reflectionLightViewWgsl } from '../../lighting/rays/view/viewLayout.ts'
import { REFLECTION_CLAMP_WGSL, REFLECTION_MISS_WGSL } from '../../lighting/reflections/field.ts'
import { REFLECTION_PIXEL_TRACES_WGSL } from '../../lighting/reflections/reach.ts'
import { REFLECTION_TRACE_BINDINGS as B } from '../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_PROBES_LEFT_WGSL } from '../../lighting/reflections/weight.ts'
import { surfaceReflects } from '../../materials/surface/surfaceModel.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'

/** The entry of the pass and the side of its workgroups, in pixels. */
export const PLANAR_ENVIRONMENT_ENTRY = 'planarEnvironment'
export const PLANAR_ENVIRONMENT_SIDE = 8

/** The bindings of the pass's own group (0): the surface at the trace's own numbers (`REFLECTION_SURFACES_WGSL` declares it), the words of the
 *  pixels' indirect light, the reflection target. Group 1 is the reflection's (`reflectionLayout`). */
export const PLANAR_ENVIRONMENT_BINDINGS = {
  flags: B.flags,
  normals: B.normals,
  lobes: B.lobes,
  words: 1,
  out: B.target,
} as const
const E = PLANAR_ENVIRONMENT_BINDINGS

/** The bindings of the cube captures, a group of their own. */
export const PLANAR_ENVIRONMENT_CAPTURES = {
  group: 2,
  cube: 0,
  distance: 1,
  distanceSampler: 2,
  sampler: 3,
  block: 4,
} as const

/** The roughness the open sky is read at, and the sine of the 60 degrees its six directions lean: found by a sweep under suns up to fifty times the sky's
 *  irradiance, over skies even, brighter at the zenith or the horizon, black below it, lit from one side. Four directions leave a normal a little under the
 *  horizon one lit direction at times, taken for a sun. */
const SKY_ROUGHNESS = 0.1
const LEAN_SINE = 0.866

/**
 * WHAT THE SURFACES OF A MIRRORED VIEW REFLECT, a thread a pixel, in the place of the rays such a view does not trace: the reflection target written as the
 * rays' last pass writes it (`REFLECTION_TARGET`), so the lighting weighs both alike. The lobe a ray would answer — a bare surface's by its
 * roughness (`reflectionTraceShare`), a clear coat's whole — takes the cube captures along the reflection, and, in the share they leave, what a ray
 * that meets nothing reaches (`reflectionMiss`: the sky light's prefiltered image at the lobe's roughness, else the background). The rest of a lobe is left to the rough light,
 * which the lighting takes from the captures, then from the view probes or the sky.
 *
 * The sky's image knows no wall. Where the view probes gathered the light at the pixel, the sky — it alone, never the captures — is weighed by what they
 * found of it (`planarSkySeen`): the irradiance they give over the open sky's (`planarOpenSky`), half of it counting as a whole sky, as a wall over an open
 * ground sees half of it. What the sky loses is left to the rough light, so a metal in a closed room reflects its walls' light. Four rooms still show the
 * sky, a cube capture placed in them the remedy: one lit as strongly as the open sky would, one whose walls and sky both pass the intensity a ray is held to
 * (a world in real lux), one under a sky lit from one side, on the few normals turned from it, and any while the global illumination is the screen's.
 */
export const PLANAR_ENVIRONMENT_CODE = wgslProgram(
  `@group(0) @binding(${E.words}) var indirectWords:texture_2d<u32>;
@group(0) @binding(${E.out}) var planarOut:texture_storage_2d_array<${HDR_FORMAT},write>;
// The open sky's irradiance about \`N\`, as the probes' rays, which miss a small sun, gather it: the sky's image along the normal and six directions
// leant round it, the brightest, a sun at most, left out. The image is read sharp: blurred, a strong sun would reach the seven. Each is held
// to the intensity the probes hold a ray to (\`ReflectionView.taps.w\`): a sky in real lux, brighter than it, else loses its share outdoors.
fn planarOpenSky(N:vec3f)->f32{
 let frame=frameAround(N);
 let bar=bitcast<f32>(reflectionView.taps.w)/view.preExposure.x;
 var sum=0.0;
 var most=0.0;
 for(var i=0u;i<7u;i++){
  let turn=f32(i)*PI/3.0;
  let side=(frame.x*cos(turn)+frame.y*sin(turn))*${LEAN_SINE};
  let seen=skyLightReflection(select(N*0.5+side,N,i==0u),${SKY_ROUGHNESS});
  let strongest=max(seen.x,max(seen.y,seen.z));
  let light=luminance(seen)*select(1.0,bar/strongest,strongest>bar);
  sum+=light;
  most=max(most,light);
 }
 return PI*max(sum-most,0.0)/6.0;
}
fn planarSkySeen(coord:vec2i,N:vec3f)->f32{
 // Without a sky light, or where the probes gathered no light (the mode's bit 0) or read no light at the pixel, nothing says what hides the sky.
 if(!skyLit()||(u32(view.viewProbes.w)&1u)!=0u){return 1.0;}
 let words=textureLoad(indirectWords,coord,0);
 if(words.w==0u){return 1.0;}
 // A sky dark all round the normal has nothing to show, whatever lone direction shines: the lobe is the probes'.
 let open=planarOpenSky(N);
 return select(0.0,saturate(2.0*luminance(unpackLight(words.x))/open),open>1e-6);
}
/** What the pixel's lobe answers, a coat's or the base's, and in the alpha the share of it answered. The rough light the rest takes holds the captures too: a
 *  bare lobe leaves them their part in what the sky loses, so they count once. A coat keeps them, since the rough light is blurred as its base is. */
fn planarAnswerAt(coord:vec2i,top:vec4f,share:f32,coated:bool)->vec4f{
 if(share<=0.0){return vec4f(0.0);}
 let P=surfacePointAt(0u,coord);
 let R=reflect(-viewToEye(P),top.xyz);
 let rough=clamp(top.w,0.001,1.0);
 let local=cubeCapturesAt(P,top.xyz,offSpecularPeakDirection(top.xyz,R,rough),rough,true,false).specular;
 // A share of the captures under a thousandth is none, as they count it.
 if(local.a<0.001){return vec4f(reflectionClampRay(local.rgb),1.0)*share;}
 let seen=planarSkySeen(coord,normalize(surfaceNormalAt(coord).xyz));
 let kept=select(seen,1.0-local.a*(1.0-seen),coated);
 return vec4f(reflectionClampRay(local.rgb*kept+local.a*seen*reflectionMiss(R,top.w)),kept)*share;
}
@compute @workgroup_size(${PLANAR_ENVIRONMENT_SIDE},${PLANAR_ENVIRONMENT_SIDE})
fn ${PLANAR_ENVIRONMENT_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=reflectionViewport())){return;}
 let coord=vec2i(id.xy);
 let flags=surfaceFlagsAt(coord);
 var texel=vec4f(0.0);
 var coatLeft=0.0;
 if(surfaceReflects(flags)&&surfaceDepthAt(0u,coord)>0.0){
  let coated=surfaceCoatedAt(coord,flags);
  let top=surfaceTopAt(coord,flags);
  let answer=planarAnswerAt(coord,top,select(reflectionTraceShare(lobeAlpha(top.w),flags),1.0,coated),coated);
  texel=vec4f(answer.rgb,select(answer.a,REFLECTION_PROBES_LEFT,coated||answer.a<=0.0));
  coatLeft=1.0-answer.a;
 }
 textureStore(planarOut,coord,0,texel);
 // The coat's share left to the rough light, read under a coat alone.
 textureStore(planarOut,coord,1,vec4f(0.0,0.0,0.0,coatLeft));
}`,
  [
    reflectionLightViewWgsl(REFLECTION_GROUP),
    REFLECTION_PIXEL_TRACES_WGSL,
    REFLECTION_PROBES_LEFT_WGSL,
    REFLECTION_MISS_WGSL,
    REFLECTION_CLAMP_WGSL,
    cubeCapturesWgsl(PLANAR_ENVIRONMENT_CAPTURES),
    offSpecularPeakDirection,
    surfaceReflects,
    luminance,
    unpackLight,
    frameAround,
    PI,
  ],
)
