import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { PI } from '../../../../../math/src/wgsl/constants.ts'
import { fastAcos } from '../../../../../math/src/wgsl/geometry.ts'
import { lambertDiffuse } from '../../../../../math/src/wgsl/lighting.ts'
import { clampToExtent } from '../../../../../math/src/wgsl/sampling.ts'
import { PIXEL_MODEL } from '../../../materials/surface/pixelModel.ts'
import { SUBSURFACE_FLAG } from '../../../materials/surface/subsurface.ts'
import { unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { DEFERRED_BINDINGS } from '../../deferred/bindings.ts'
import { VIEW_WGSL } from '../../deferred/worldAtWgsl.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../../post/exposure/preWgsl.ts'
import { SP_BENT_WGSL } from './historyWgsl.ts'
import {
  SCREEN_CLOSURES_GATHERED,
  SCREEN_RAYS_OPENNESS,
  VIEW_PROBE_FORMATS as F,
} from './viewProbeLayout.ts'

/** The occlusion an albedo makes of an occlusion `ao` (`bouncedOcclusion`): a surface lit by the light that bounced off the occluders. */
export const BOUNCED_OCCLUSION = wgslBlock(
  'BOUNCED_OCCLUSION',
  [],
  `fn bouncedOcclusion(albedo:vec3f,ao:f32)->vec3f{
 let a=2.0404*albedo-vec3f(0.3324);
 let b=-4.7951*albedo+vec3f(0.6417);
 let c=2.7552*albedo+vec3f(0.6903);
 return max(vec3f(ao),((ao*a+b)*ao+c)*ao);
}`,
)

/**
 * The statement that names whether a lit pixel is foliage for the near occlusion (`foliage`, read by `screenOcclusion`): a thin
 * double-sided sheet (its surface flag, where the class holds thin pixels) or a pixel of the subsurface shading model (where the class
 * holds the shading models a graph picks per pixel). It reads the `surfaceFlag` and `pixelModelId` of `litPixelStatements`.
 */
export const screenFoliageStatement = (cut: { thin: boolean; models: boolean }) =>
  `let foliage=${
    [
      ...(cut.thin ? [`(surfaceFlag&${SUBSURFACE_FLAG}u)!=0u`] : []),
      ...(cut.models ? [`pixelModelId==${PIXEL_MODEL.subsurface}u`] : []),
    ].join('||') || 'false'
  };`

const APPLIED_IN_INTEGRATION = `/** Whether the probes' integration applied the near occlusion to their light and their rough specular (\`viewProbes.w\` bit 2): the lighting applies none. */
fn screenAppliedInIntegration()->bool{return (u32(view.viewProbes.w)&4u)!=0u;}
`
/** The specular occlusion of the probes' rough specular, as the function `signature` opens, `word` naming the pixel's words where it does not take them. */
const specularOcclusionText = (
  signature: string,
  word = '',
) => `/** The share of the cone of angle \`arc0\` that the cone of angle \`arc1\` covers, their axes \`between\` apart (an approximation, smooth). */
fn screenConeIntersection(arc0:f32,arc1:f32,between:f32)->f32{
 let difference=abs(arc0-arc1);
 return smoothstep(0.0,1.0,1.0-saturate((between-difference)/max(arc0+arc1-difference,1e-6)));
}
/** The share of a pixel's specular reflection the open sky leaves it: the cone of the reflection of the view \`V\` about the normal \`N\`
 *  (the width of a lobe of roughness \`rough\` — a tenth at least — times pi) against the cone of the open sky the occlusion found (its
 *  amount times pi, along the bent normal, the angle between their axes taken by \`fastAcos\`), none where the sky is almost shut (the amount under a tenth of a turn, faded in over a fifth). */
fn ${signature},N:vec3f,V:vec3f,rough:f32)->f32{
${word} if(word.w==0u||screenAppliedInIntegration()){return 1.0;}
 let sky=spBentUnpack(word.w);
 let reflection=reflect(-V,N);
 let between=fastAcos(dot(sky.xyz,reflection));
 let unoccluded=sky.w*PI;
 let covered=screenConeIntersection(max(rough,0.1)*PI,unoccluded,between);
 return mix(0.0,covered,saturate((unoccluded-0.1)/0.2));
}
`
/** The lighting's own, from the words a pass read itself: the one that says what a mirrored view reflects. */
export const SCREEN_SPECULAR_OCCLUSION_WGSL = wgslBlock(
  'SCREEN_SPECULAR_OCCLUSION_WGSL',
  [SP_BENT_WGSL, VIEW_WGSL, PI, fastAcos],
  `${APPLIED_IN_INTEGRATION}${specularOcclusionText('screenSpecularOcclusionOf(word:vec4u')}`,
)

const SCREEN_INDIRECT_DEPS = [
  lambertDiffuse,
  clampToExtent,
  unpackLight,
  SP_BENT_WGSL,
  VIEW_WGSL,
  VIEW_PRE_EXPOSED_WGSL,
  PI,
  BOUNCED_OCCLUSION,
  fastAcos,
]

/** The words of the history at a pixel: the single binding's, or, for a closure past the first where the probes gathered it, its layer of the closures'. */
const screenWordsReads = (closures: boolean) =>
  closures
    ? `@group(0) @binding(${DEFERRED_BINDINGS.screenIndirect}) var screenIndirect:texture_2d<u32>;
@group(0) @binding(${DEFERRED_BINDINGS.screenIndirectClosures}) var screenIndirectClosures:texture_2d_array<u32>;
/** The closure the pass lights, which the reads take their layer from. */
var<private> screenClosure:u32;
/** Whether the probes gathered every closure of a pixel (the view's view probes word, bit 3): a closure past the first has its layer. */
fn screenClosuresGathered()->bool{return (u32(view.viewProbes.w)&${SCREEN_CLOSURES_GATHERED}u)!=0u;}
fn screenWordsAt(coord:vec2i)->vec4u{
 if(screenClosure==0u||!screenClosuresGathered()){
  return textureLoad(screenIndirect,clampToExtent(coord,vec2i(textureDimensions(screenIndirect))),0);
 }
 return textureLoad(screenIndirectClosures,clampToExtent(coord,vec2i(textureDimensions(screenIndirectClosures))),screenClosure,0);
}
`
    : `@group(0) @binding(${DEFERRED_BINDINGS.screenIndirect}) var screenIndirect:texture_2d<u32>;
fn screenWordsAt(coord:vec2i)->vec4u{
 return textureLoad(screenIndirect,clampToExtent(coord,vec2i(textureDimensions(screenIndirect))),0);
}
`

/** The short-range illumination at a pixel, in the same two ways. */
const screenNearBounceReads = (closures: boolean) =>
  closures
    ? `fn screenNearBounceAt(coord:vec2i)->vec3f{
 if(screenClosure==0u||!screenClosuresGathered()){
  return unPreExposed(textureLoad(screenNearBounce,clampToExtent(coord,vec2i(textureDimensions(screenNearBounce)))).rgb);
 }
 return unPreExposed(textureLoad(screenNearBounceClosures,clampToExtent(coord,vec2i(textureDimensions(screenNearBounceClosures).xy)),screenClosure,0).rgb);
}
@group(0) @binding(${DEFERRED_BINDINGS.screenNearBounceClosures}) var screenNearBounceClosures:texture_2d_array<f32>;
`
    : `fn screenNearBounceAt(coord:vec2i)->vec3f{
 return unPreExposed(textureLoad(screenNearBounce,clampToExtent(coord,vec2i(textureDimensions(screenNearBounce)))).rgb);
}
`

const screenIndirectText = (
  closures: boolean,
) => `${screenWordsReads(closures)}@group(0) @binding(${DEFERRED_BINDINGS.screenNearBounce}) var screenNearBounce:texture_storage_2d<${F.nearBounce},read>;
/** The short-range global illumination the probes gathered at a pixel: the light the near surfaces of the last image give it, which no occlusion darkens. */
${screenNearBounceReads(closures)}fn screenOcclusionOf(word:vec4u)->f32{return select(0.0,max(spBentUnpack(word.w).w,1.0/255.0),word.w!=0u);}
fn screenIndirectAt(coord:vec2i)->vec4f{
 let word=screenWordsAt(coord);
 return vec4f(unPreExposed(unpackLight(word.x)),screenOcclusionOf(word));
}
fn screenRoughAt(coord:vec2i)->vec3f{return unPreExposed(unpackLight(screenWordsAt(coord).y));}
fn screenBackAt(coord:vec2i)->vec3f{return unPreExposed(unpackLight(screenWordsAt(coord).z));}
${specularOcclusionText('screenSpecularOcclusion(coord:vec2i', ' let word=screenWordsAt(coord);\n')}/** Whether the view's mode is the probes' occlusion alone (\`viewProbes.w\` bit 0). */
fn screenOcclusionOnly()->bool{return (u32(view.viewProbes.w)&1u)!=0u;}
/** Whether the probes gathered the light at the back of a thin surface (\`viewProbes.w\` bit 1 clear). */
fn screenBackGathered()->bool{return (u32(view.viewProbes.w)&2u)==0u;}
${APPLIED_IN_INTEGRATION}/** The occlusion the ambient light (the lights of every direction, a function of the normal alone) goes under at a pixel, \`ao\` the surface's and the
 *  image's: no more than the share of the gathering rays that met no surface, where the view's words hold it (\`viewProbes.w\` bit 4). Each direction
 *  gives one light, the surface's its ray met or the ambient beyond. A pixel no ray left from is under \`ao\` alone. */
fn screenAmbientOpen(coord:vec2i,ao:f32)->f32{
 if((u32(view.viewProbes.w)&${SCREEN_RAYS_OPENNESS}u)==0u){return ao;}
 let word=screenWordsAt(coord);
 return select(ao,min(ao,screenOcclusionOf(word)),word.w!=0u);
}
/** Whether the probes' reading \`seen\` lights the pixel: they left one, and the view's mode is their light. */
fn screenLights(seen:vec4f)->bool{return seen.a>0.0&&!screenOcclusionOnly();}
/** The albedo the multi-bounce reads: the surface's base colour, capped. */
fn screenAlbedo(base:vec3f)->vec3f{return min(base,vec3f(view.viewProbes.y));}
/** The factor the near occlusion \`occlusion\` makes of the light of a surface of base colour \`base\`: its multi-bounce on the albedo, taken at the intensity, then,
 *  where the surface has backface diffuse light (\`foliage\`), at the strength. */
fn screenOcclusion(base:vec3f,occlusion:f32,foliage:bool)->vec3f{
 if(screenAppliedInIntegration()){return vec3f(1.0);}
 let intensity=mix(vec3f(1.0),bouncedOcclusion(screenAlbedo(base),occlusion),view.viewProbes.z);
 return mix(vec3f(1.0),intensity,select(1.0,view.viewProbes.x,foliage));
}
/** The factor of the sky light's irradiance where the view probes left their occlusion alone (\`viewProbes.w\` 1); none elsewhere. */
fn screenNearOcclusion(base:vec3f,seen:vec4f,foliage:bool)->vec3f{
 return select(vec3f(1.0),screenOcclusion(base,seen.a,foliage),seen.a>0.0&&screenOcclusionOnly());
}
/** The diffuse radiance of a pixel the view probes read: their irradiance \`seen.rgb\` (the material's occlusion already in it) on its diffuse colour \`diffuse\` (\`rgb\`, and the metalness in \`w\`)
 *  under their near occlusion \`seen.a\`, taken from its base colour \`base\`. */
fn screenDiffuse(base:vec3f,diffuse:vec4f,seen:vec4f,foliage:bool)->vec3f{
 return lambertDiffuse(diffuse.rgb,diffuse.w,seen.rgb,1.0)*screenOcclusion(base,seen.a,foliage);
}`

/**
 * WHAT THE LIGHTING READS OF THE VIEW PROBES, from the history they keep (`VIEW_PROBE_FORMATS.history`, four words a pixel, at
 * the pixel `coord` the resolve is shading), its light kept under the image's pre-exposure, as every light of the probes' chain is, and
 * taken out of it here (`unPreExposed`), the lighting summing it with lights that are not: the pixel's irradiance in `rgb` and its near occlusion in `a`
 * (`screenIndirectAt`), the light of its rough specular reflection (`screenRoughAt`: the radiance of the probes along four
 * points of its specular lobe, or the diffuse light over pi, accumulated like the irradiance), the irradiance at the back of a
 * thin double-sided sheet that transmits light (`screenBackAt`; zero for any other surface), and the direction of the open sky the
 * occlusion found (the unit bent normal in the fourth word, read by `screenSpecularOcclusion`). The
 * rough specular goes under the specular occlusion the bent normal gives (`screenSpecularOcclusion`: the cone of the reflection
 * against the cone of open sky), and takes the place of the radiance around the scene through the lobe in the reflection of a pixel
 * whose rays are not all traced. An alpha of zero says the
 * view probes left nothing there — the stand-in the lighting binds where they did not run, or a pixel on no lit
 * surface or that read nothing and held nothing: never a lit pixel the probes read, whose occlusion is never under a
 * thirtieth —. Where the view's mode is their light, such a pixel has none (no probe weighs on it); where it is their occlusion alone (a level that
 * gathers no light, or an image they did not run in), the lighting takes the sky light's irradiance instead. How the history is read is the view's
 * `viewProbes` words (`writeViewProbes`): `x` the strength the near occlusion applies at on a pixel with backface diffuse light (`viewProbeOcclusionFoliageStrength`),
 * `y` the albedo the multi-bounce is capped at, `z` the intensity of the near occlusion and `w` the mode — bit 0 set, the
 * probes' occlusion alone, over the sky light's irradiance (`screenNearOcclusion`), else their light (`screenLights`); bit 1 set, a level that
 * gathers no light at the back of a thin surface (`screenBackGathered`); bit 2 set, the probes' integration applied the near occlusion to their light
 * already (`viewProbeNearOcclusionApplyDuringIntegration`), which the lighting then leaves as it is (`screenAppliedInIntegration`); bit 3 set, the probes
 * gathered every closure a pixel holds (`SCREEN_INDIRECT_CLOSURES_WGSL`).
 * The probes' light is under the material's occlusion already, the integration having applied it through `bouncedOcclusion`; the lighting puts it under the
 * near occlusion (`screenOcclusion`), unless the integration did: the multi-bounce of the pixel's base colour on its amount, taken at the intensity, then at the
 * strength on a pixel with backface diffuse light. The specular occlusion reads the amount as it is (`screenSpecularOcclusion`).
 */
const SCREEN_INDIRECT_WGSL = wgslBlock(
  'SCREEN_INDIRECT_WGSL',
  SCREEN_INDIRECT_DEPS,
  screenIndirectText(false),
)

/**
 * The same for a view whose pixels hold several closures (`ContractKey.closures`): the words and the short-range illumination of a closure past the first are
 * read from their layers of the closures' history (`ViewProbeView.indirectClosures`, `nearBounceClosures`), the layer of `screenClosure`, which the
 * pass sets from the closure it lights (`closureLoop`); the first closure's are the single-closure bindings'. Where the probes did not gather every closure
 * (`viewProbes.w` bit 3 clear: they did not run, or another writer gave the words) a closure past the first reads the first's, as it did before the probes
 * kept a history for each. The short-range illumination is a sampled array, no fifth storage texture being bound in the pass.
 */
const SCREEN_INDIRECT_CLOSURES_WGSL = wgslBlock(
  'SCREEN_INDIRECT_CLOSURES_WGSL',
  SCREEN_INDIRECT_DEPS,
  screenIndirectText(true),
)

/** The reads of the lighting of the view probes' history for a view of one closure or of several. */
export const screenIndirectWgsl = (closures: boolean) =>
  closures ? SCREEN_INDIRECT_CLOSURES_WGSL : SCREEN_INDIRECT_WGSL
