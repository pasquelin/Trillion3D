import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { luminance } from '../../../../math/src/wgsl/color.ts'
import { unpackLight } from '../../gpu/core/smallFloatWgsl.ts'
import { cubeCapturesWgsl } from '../../lighting/cubeCapture/compositeWgsl.ts'
import { offSpecularPeakDirection } from '../../lighting/deferred/ambientCubemapWgsl.ts'
import {
  REFLECTION_GROUP,
  REFLECTION_SKY_LIGHT,
  reflectionLightViewWgsl,
} from '../../lighting/rays/view/viewLayout.ts'
import { REFLECTION_CLAMP_WGSL, REFLECTION_MISS_WGSL } from '../../lighting/reflections/field.ts'
import { REFLECTION_PIXEL_TRACES_WGSL } from '../../lighting/reflections/reach.ts'
import { REFLECTION_TRACE_BINDINGS as B } from '../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_PROBES_LEFT_WGSL } from '../../lighting/reflections/weight.ts'
import { skyLightCappedWgsl } from '../sky/read/engine.ts'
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

/**
 * WHAT THE SURFACES OF A MIRRORED VIEW REFLECT, a thread a pixel, in the place of the rays such a view does not trace: the reflection target written as the
 * rays' last pass writes it (`REFLECTION_TARGET`), so the lighting weighs both alike. The lobe a ray would answer — a bare surface's by its
 * roughness (`reflectionTraceShare`), a clear coat's whole — takes the cube captures along the reflection, and, in the share they leave, what a ray
 * that meets nothing reaches (`reflectionMiss`: the sky light's prefiltered image at the lobe's roughness, else the background). The rest of a lobe is flagged for the rough light,
 * which the lighting takes from the captures, then from the view probes or the sky. The coat's own layer is left at zero, as made: nothing of a coat is left.
 *
 * The sky's image knows no wall. Where the view probes gathered the light at the pixel, the sky — it alone, never the captures — is dimmed by what they
 * found of it (`planarSkySeen`): the irradiance they give over the one the open sky gives them, a strong sun held as they hold a ray
 * (`skyLightCappedIrradiance`), half of it counting as a whole sky, as a wall over an open ground sees half of it. A metal in a closed room reflects no
 * bright sky. Two rooms still do, a cube capture placed in them the remedy of both: one whose lamps light it as the open sky would, under a weak sky, and
 * any while the global illumination is the screen's, whose mirrored view gathers no light of its own.
 */
export const PLANAR_ENVIRONMENT_CODE = wgslProgram(
  `@group(0) @binding(${E.words}) var indirectWords:texture_2d<u32>;
@group(0) @binding(${E.out}) var planarOut:texture_storage_2d_array<${HDR_FORMAT},write>;
fn planarSkySeen(coord:vec2i,N:vec3f)->f32{
 // Without a sky light, or where the probes gathered no light (the mode's bit 0) or read no light at the pixel, nothing says what hides the sky.
 if(!skyLit()||(u32(view.viewProbes.w)&1u)!=0u){return 1.0;}
 let words=textureLoad(indirectWords,coord,0);
 if(words.w==0u){return 1.0;}
 return saturate(2.0*luminance(unpackLight(words.x))/max(luminance(skyLightCappedIrradiance(N)),1e-6));
}
fn planarEnvironmentAt(coord:vec2i,flags:u32)->vec4f{
 let coated=surfaceCoatedAt(coord,flags);
 let top=surfaceTopAt(coord,flags);
 let share=select(reflectionTraceShare(lobeAlpha(top.w),flags),1.0,coated);
 let left=select(share,REFLECTION_PROBES_LEFT,coated||share<=0.0);
 if(share<=0.0){return vec4f(0.0,0.0,0.0,left);}
 let P=surfacePointAt(0u,coord);
 let R=reflect(-viewToEye(P),top.xyz);
 let rough=clamp(top.w,0.001,1.0);
 let local=cubeCapturesAt(P,top.xyz,offSpecularPeakDirection(top.xyz,R,rough),rough,true,false).specular;
 var light=local.rgb;
 // A share of the captures under a thousandth is none, as they count it.
 if(local.a>=0.001){light+=local.a*planarSkySeen(coord,normalize(surfaceNormalAt(coord).xyz))*reflectionMiss(R,top.w);}
 return vec4f(reflectionClampRay(light)*share,left);
}
@compute @workgroup_size(${PLANAR_ENVIRONMENT_SIDE},${PLANAR_ENVIRONMENT_SIDE})
fn ${PLANAR_ENVIRONMENT_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=reflectionViewport())){return;}
 let coord=vec2i(id.xy);
 let flags=surfaceFlagsAt(coord);
 var seen=vec4f(0.0);
 if(surfaceReflects(flags)&&surfaceDepthAt(0u,coord)>0.0){seen=planarEnvironmentAt(coord,flags);}
 textureStore(planarOut,coord,0,seen);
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
    skyLightCappedWgsl({ ...REFLECTION_SKY_LIGHT, group: REFLECTION_GROUP }),
  ],
)
