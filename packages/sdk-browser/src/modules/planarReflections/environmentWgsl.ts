import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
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

/** The roughness the sky is read at to stand beside the view probes' light: about the width of one of their four samples of a lobe. */
const PROBE_LOBE_ROUGHNESS = 0.45

/**
 * WHAT THE SURFACES OF A MIRRORED VIEW REFLECT, a thread a pixel, in the place of the rays such a view does not trace: the reflection target written as the
 * rays' last pass writes it (`REFLECTION_TARGET`), so the lighting weighs both alike. The lobe a ray would answer — a bare surface's by its
 * roughness (`planarAnswered`, the share the main view's rays take), a clear coat's whole — takes the cube captures along the reflection, and, in the share they leave, what a ray
 * that meets nothing reaches (`reflectionMiss`: the sky light's prefiltered image at the lobe's roughness, else the background). The rest of a lobe is left to the rough light,
 * which the lighting takes from the captures, then from the view probes or the sky, as the main view's.
 *
 * The sky's image knows no wall. Where the view probes gathered the light at the pixel, their light along the reflection — walls, lamps and sky as their rays met
 * them — says whether the sky is what stands there (`planarSkySeen`): alike in every channel, the sky's sharp image is answered; else the lobe is left to the
 * rough light, so a metal in a closed room reflects its walls, whatever lamp lights them. The amount of open sky the words hold is no such witness: it is
 * searched a few tens of pixels around, and a wall some metres away leaves it open.
 */
export const PLANAR_ENVIRONMENT_CODE = wgslProgram(
  `@group(0) @binding(${E.words}) var indirectWords:texture_2d<u32>;
@group(0) @binding(${E.out}) var planarOut:texture_storage_2d_array<${HDR_FORMAT},write>;
struct PlanarAnswer{texel:vec4f,coatLeft:f32,}
fn planarAnswered(rough:f32,flags:u32)->f32{
 let most=bitcast<f32>(select(reflectionView.taps.w,reflectionView.front.w,reflectionFoliage(flags)));
 return saturate((most-sqrt(lobeAlpha(rough)))/reflectionView.lobe.y);
}
fn planarSkySeen(coord:vec2i,R:vec3f,rough:f32)->f32{
 // Without a sky light, or where the probes gathered no light (the mode's bit 0) or read no light at the pixel, nothing says what hides the sky.
 if(!skyLit()||(u32(view.viewProbes.w)&1u)!=0u){return 1.0;}
 let words=textureLoad(indirectWords,coord,0);
 if(words.w==0u){return 1.0;}
 let met=unpackLight(words.y);
 let sky=reflectionMiss(R,max(rough,${PROBE_LOBE_ROUGHNESS}));
 let least=0.02*max(max(max(met.x,met.y),met.z),max(max(sky.x,sky.y),max(sky.z,1e-6)));
 let alike=(min(met,sky)+vec3f(least))/(max(met,sky)+vec3f(least));
 return smoothstep(0.5,0.8,min(alike.x,min(alike.y,alike.z)));
}
fn planarEnvironmentAt(coord:vec2i,flags:u32)->PlanarAnswer{
 let coated=surfaceCoatedAt(coord,flags);
 let top=surfaceTopAt(coord,flags);
 var share=select(planarAnswered(top.w,flags),1.0,coated);
 var light=vec3f(0.0);
 if(share>0.0){
  let P=surfacePointAt(0u,coord);
  let R=reflect(-viewToEye(P),top.xyz);
  let rough=clamp(top.w,0.001,1.0);
  let local=cubeCapturesAt(P,top.xyz,offSpecularPeakDirection(top.xyz,R,rough),rough,true,false).specular;
  light=local.rgb;
  if(local.a>0.0){
   light+=local.a*reflectionMiss(R,top.w);
   share*=planarSkySeen(coord,R,rough);
  }
 }
 return PlanarAnswer(vec4f(reflectionClampRay(light)*share,select(share,REFLECTION_PROBES_LEFT,coated||share<=0.0)),1.0-share);
}
@compute @workgroup_size(${PLANAR_ENVIRONMENT_SIDE},${PLANAR_ENVIRONMENT_SIDE})
fn ${PLANAR_ENVIRONMENT_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=reflectionViewport())){return;}
 let coord=vec2i(id.xy);
 let flags=surfaceFlagsAt(coord);
 var seen=PlanarAnswer(vec4f(0.0),0.0);
 if(surfaceReflects(flags)&&surfaceDepthAt(0u,coord)>0.0){seen=planarEnvironmentAt(coord,flags);}
 textureStore(planarOut,coord,0,seen.texel);
 // The coat's share left to the rough light, read under a coat alone.
 textureStore(planarOut,coord,1,vec4f(0.0,0.0,0.0,seen.coatLeft));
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
    unpackLight,
  ],
)
