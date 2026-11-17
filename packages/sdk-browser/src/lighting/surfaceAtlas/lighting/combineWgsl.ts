import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { rand3dPcg16 } from '../../../../../math/src/wgsl/sampling.ts'
import { INVERSE_PI } from '../../../../../math/src/wgsl/constants.ts'
import { ditherLight, packLight, unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import {
  lightAtlasScalar,
  lightLoad,
  lightStoreDeps,
  lightTexel,
  type LightAtlasFormat,
} from '../../../gpu/core/lightAtlasFormat.ts'
import { ENVIRONMENT_IRRADIANCE_WGSL } from '../../direct/environmentIrradianceWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../direct/lightWgsl.ts'
import { indirectWordsWgsl } from '../indirectWords.ts'
import { lightWordsOf } from '../../../gpu/core/lightWords.ts'
import { lightingCommonWgsl } from './commonWgsl.ts'

/**
 * THE FINAL LIGHT OF THE IMPRINTS' TEXELS: a workgroup a tile of a list of the update context, a thread a texel, which
 * holds what the surface sends back (`imprintLight`) — the albedo it is decoded to (`scDecodeAlbedo`: squared, and, under a boost, lifted
 * in luminance) over π times the light it receives, the direct and the indirect — none while the radiosity is off — and the
 * environment's at its normal, plus its emission, none of it under zero or not a number, a texel that is not on the page of an
 * image's work left as it is. The light is kept, as the direct and the indirect are, multiplied by the pre-exposure, and dithered in
 * the last place of its word by a hash of the texel and the image. `combineDirect` follows the direct light, over the direct list;
 * `combineIndirect` follows the radiosity, over its own.
 *
 * Bindings: 0 the parameters, 1 the tables, 2 the context, 3 the albedo (as stored: the square root of the colour), 4 the
 * emission (a layer of words of light, or a float texture where the atlas is compressed), 5 the direct light, 6 the
 * indirect light (words, `indirectWords.ts`), 7 the final light, written; the direct and final light are stored in the format of
 * the atlas's light; 8 the normal (its imprint-space components, as `surfaceTexel` reads them), 9 the lights, for the environment's
 * coefficients.
 */

export const COMBINE_BINDINGS = {
  tables: 1,
  context: 2,
  albedo: 3,
  emissive: 4,
  direct: 5,
  indirect: 6,
  out: 7,
  normal: 8,
  lights: 9,
} as const

export const COMBINE_ENTRIES = ['combineDirect', 'combineIndirect'] as const

/** A light none of whose channels is under zero, an infinity or not a number: such a channel is zero. Every write of
 *  the imprints' final light takes it (`imprintLight`). */
const FINITE_LIGHT_WGSL = wgslBlock(
  'LIGHTING_FINITE_WGSL',
  [],
  `fn finiteLight(v:vec3f)->vec3f{
 let ones=vec3u(0x7f800000u);
 let finite=(bitcast<vec3u>(v)&ones)!=ones;
 return select(vec3f(0.0),max(v,vec3f(0.0)),finite);
}`,
)

/**
 * THE LIGHT AN IMPRINT'S TEXEL SENDS BACK (`imprintLight`), the one law of every write of the imprints' final light — the combine's and
 * the capture's, which starts a page with the light it carries (`lightsProgramOf`, `../copyWgsl.ts`): the albedo `albedo`
 * (decoded) over π times what the texel receives — `received`, its direct and indirect light, and the environment's irradiance
 * at its normal `N` (`environmentIrradiance`, the deferred lighting's own law), both at the pre-exposure `preExposure` the light
 * is kept at — plus its emission `emission`, none of it under zero or not a number (`finiteLight`). The environment's term is the
 * diffuse light the deferred lighting gives the same surface from it (`environmentLightingFrom`), the imprint's albedo standing
 * for its diffuse colour as for every other term of the imprint, under no occlusion: the imprints keep none, their lights' none either
 * but their shadows. A world with no environment adds zero, and the light is the one the direct and the indirect give. The program
 * that lists it names the light buffer (`directLights`).
 */
export const IMPRINT_LIGHT_WGSL = wgslFn(
  'imprintLight',
  [FINITE_LIGHT_WGSL, INVERSE_PI, ENVIRONMENT_IRRADIANCE_WGSL],
  `fn imprintLight(albedo:vec3f,received:vec3f,emission:vec3f,N:vec3f,preExposure:f32)->vec3f{
 return finiteLight((received+environmentIrradiance(N)*preExposure)*albedo*INVERSE_PI+emission);
}`,
)

/** The combine program of an atlas whose emission layer is, or is not, `compressed`, and whose light is stored in `light`. */
export const combineWgsl = (compressed: boolean, light: LightAtlasFormat) => {
  const words = lightWordsOf(light)
  return wgslProgram(
    `@group(0) @binding(${COMBINE_BINDINGS.albedo}) var albedoAtlas:texture_2d<f32>;
@group(0) @binding(${COMBINE_BINDINGS.emissive}) var emissiveAtlas:texture_2d<${compressed ? 'f32' : 'u32'}>;
@group(0) @binding(${COMBINE_BINDINGS.direct}) var directAtlas:texture_2d<${lightAtlasScalar(light)}>;
@group(0) @binding(${COMBINE_BINDINGS.indirect}) var indirectAtlas:texture_2d<u32>;
@group(0) @binding(${COMBINE_BINDINGS.out}) var outFinal:texture_storage_2d<${light},write>;
@group(0) @binding(${COMBINE_BINDINGS.normal}) var normalAtlas:texture_2d<f32>;
@group(0) @binding(${COMBINE_BINDINGS.lights}) var<storage,read> directLights:DirectLights;
fn combine(list:u32,group:vec3u,n:vec3u,at:vec3u){
 let tile=flatGroup(group,n);
 if(tile>=ctxListed(list)){return;}
 let packed=ctxTile(list,tile);
 let page=tilePage(packed);
 let texel=vec2i(pageMin(page)+tileCoordOf(packed)*LG_TILE+at.xy);
 let albedo=scDecodeAlbedo(textureLoad(albedoAtlas,texel,0).xyz);
 let direct=${lightLoad(light, 'directAtlas', 'texel')};
 let indirect=select(vec3f(0.0),${words === 1 ? 'unpackLight(textureLoad(indirectAtlas,texel,0).x)' : 'indirectRead(indirectAtlas,texel)'},lgFlag(FLAG_RADIOSITY));
 let emission=${compressed ? 'textureLoad(emissiveAtlas,texel,0).xyz' : 'unpackLight(textureLoad(emissiveAtlas,texel,0).x)'};
 let N=scDecodeNormal(scImprint(scPageW(page,0u)),textureLoad(normalAtlas,texel,0).xy);
 let light=imprintLight(albedo,direct+indirect,emission,N,lp.preExposure);
 let noise=f32(rand3dPcg16(vec3i(texel.x,texel.y,i32(lp.noiseFrame%8u)+2)).x)/65536.0;
 textureStore(outFinal,texel,${lightTexel(light, 'light', 'noise')});
}
@compute @workgroup_size(8,8,1)
fn combineDirect(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) n:vec3u,@builtin(local_invocation_id) at:vec3u){
 combine(LG_LIST_DIRECT,group,n,at);
}
@compute @workgroup_size(8,8,1)
fn combineIndirect(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) n:vec3u,@builtin(local_invocation_id) at:vec3u){
 combine(LG_LIST_INDIRECT,group,n,at);
}`,
    [
      lightingCommonWgsl({
        tables: COMBINE_BINDINGS.tables,
        context: { binding: COMBINE_BINDINGS.context, access: 'read' },
      }),
      DIRECT_LIGHT_WGSL,
      IMPRINT_LIGHT_WGSL,
      packLight,
      unpackLight,
      ditherLight,
      rand3dPcg16,
      ...lightStoreDeps(light),
      ...(words === 1 ? [] : [indirectWordsWgsl(words)]),
    ],
  )
}
