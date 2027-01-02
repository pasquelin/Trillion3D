import { frameAround } from '../../../../math/src/wgsl/basis.ts'
import { PI } from '../../../../math/src/wgsl/constants.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { luminance } from '../../../../math/src/wgsl/color.ts'
import { unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import { SCREEN_SPECULAR_OCCLUSION_WGSL } from '../../lighting/bounce/screen/indirectWgsl.ts'
import { cubeCapturesWgsl } from '../../lighting/cubeCapture/compositeWgsl.ts'
import { offSpecularPeakDirection } from '../../lighting/deferred/ambientCubemapWgsl.ts'
import { REFLECTION_GROUP, reflectionLightViewWgsl } from '../../lighting/rays/view/viewLayout.ts'
import { REFLECTION_CLAMP_WGSL, REFLECTION_MISS_WGSL } from '../../lighting/reflections/field.ts'
import { REFLECTION_PIXEL_TRACES_WGSL } from '../../lighting/reflections/reach.ts'
import { REFLECTION_TRACE_BINDINGS as B } from '../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_PROBES_LEFT_WGSL } from '../../lighting/reflections/weight.ts'
import { surfaceReflects } from '../../materials/surface/surfaceModel.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../post/exposure/preWgsl.ts'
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
 * found of it (`planarSkySeen`): the irradiance they give over the open sky's (`planarOpenSky`), two fifths of it counting as a whole sky, as the foot of a wall in its
 * shade sees less than half of it, a fifth as none: the lamps of a closed room give their share too, and a tenth of a daylight sky outshines its walls. What the sky loses is given to the probes' rough light, here: the lighting's holds the captures too, and would count them twice. Four rooms still show the
 * sky, a cube capture placed in them the remedy: one lit over a fifth as strongly as the open sky would, one whose walls and sky both pass the intensity a ray is held to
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
/** In the alpha the share of the sky seen from the pixel, in the colour the probes' rough light in the share hidden, as the lighting reads it. */
fn planarSkySeen(coord:vec2i,V:vec3f)->vec4f{
 // Without a sky light, or where the probes gathered no light (the mode's bit 0) or read no light at the pixel, nothing says what hides the sky.
 if(!skyLit()||(u32(view.viewProbes.w)&1u)!=0u){return vec4f(0.0,0.0,0.0,1.0);}
 let words=textureLoad(indirectWords,coord,0);
 if(words.w==0u){return vec4f(0.0,0.0,0.0,1.0);}
 let surface=surfaceNormalAt(coord);
 let N=normalize(surface.xyz);
 // A sky dark all round the normal has nothing to show, whatever lone direction shines: the lobe is the probes'.
 let open=planarOpenSky(N);
 let seen=select(0.0,smoothstep(0.2,0.4,luminance(unPreExposed(unpackLight(words.x)))/open),open>1e-6);
 return vec4f((1.0-seen)*unPreExposed(unpackLight(words.y))*screenSpecularOcclusionOf(words,N,V,surface.w),seen);
}
/** The light of the pixel's lobe, a coat's or the base's: the captures whole, then, in the share they leave, the sky seen and the probes' light. */
fn planarAnswerAt(coord:vec2i,top:vec4f)->vec3f{
 let P=surfacePointAt(0u,coord);
 let V=viewToEye(P);
 let R=reflect(-V,top.xyz);
 let rough=clamp(top.w,0.001,1.0);
 let local=cubeCapturesAt(P,top.xyz,offSpecularPeakDirection(top.xyz,R,rough),rough,true,false).specular;
 // A share of the captures under a thousandth is none, as they count it.
 if(local.a<0.001){return reflectionClampRay(local.rgb);}
 let seen=planarSkySeen(coord,V);
 return reflectionClampRay(local.rgb+local.a*seen.a*reflectionMiss(R,top.w))+local.a*seen.rgb;
}
@compute @workgroup_size(${PLANAR_ENVIRONMENT_SIDE},${PLANAR_ENVIRONMENT_SIDE})
fn ${PLANAR_ENVIRONMENT_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=reflectionViewport())){return;}
 let coord=vec2i(id.xy);
 let flags=surfaceFlagsAt(coord);
 var texel=vec4f(0.0);
 if(surfaceReflects(flags)&&surfaceDepthAt(0u,coord)>0.0){
  let coated=surfaceCoatedAt(coord,flags);
  let top=surfaceTopAt(coord,flags);
  let share=select(reflectionTraceShare(lobeAlpha(top.w),flags),1.0,coated);
  if(share>0.0){texel=vec4f(preExposed(planarAnswerAt(coord,top)*share),share);}
  if(coated||share<=0.0){texel.a=REFLECTION_PROBES_LEFT;}
 }
 textureStore(planarOut,coord,0,texel);
 // The coat's share left to the rough light: none.
 textureStore(planarOut,coord,1,vec4f(0.0));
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
    VIEW_PRE_EXPOSED_WGSL,
    SCREEN_SPECULAR_OCCLUSION_WGSL,
    frameAround,
    PI,
  ],
)
