import { AMBIENT_SPECULAR_OCCLUSION_WGSL } from '../deferred/ambientOcclusionWgsl.ts'
import { DEFERRED_BINDINGS } from '../deferred/bindings.ts'
import { wgslBlock, wgslStruct, type WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import { DIELECTRIC_F0, envBrdfF90, slabF90 } from '../../../../math/src/wgsl/lighting.ts'
import { SURFACE_F0_WGSL } from '../../materials/surface/surfaceSpecular.ts'
import { bounceApplyWgsl } from '../bounce/applyWgsl.ts'
import { screenIndirectWgsl } from '../bounce/screen/indirectWgsl.ts'
import { REFLECTION_ENVIRONMENT_WGSL, REFLECTION_LOBE_WGSL } from './field.ts'
import { LOBE_AXIS_WGSL, reflectionLobeWgsl } from '../lobeAxisWgsl.ts'
import { ENERGY_TERMS_WGSL } from '../direct/energyTermsWgsl.ts'
import { INDIRECT_DIFFUSE_VIEW_WGSL } from '../direct/indirectDiffuseView.ts'
import { surfaceReflects } from '../../materials/surface/surfaceModel.ts'
import { loadOnlyTarget } from '../../gpu/core/loadOnlyTarget.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { REFLECTION_FIELD_STAGE_WGSL } from './wgsl.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { REFLECTION_SAMPLE_WGSL } from './sampleWgsl.ts'
import { SKY_READ_WGSL } from '../atmosphere/skyReadWgsl.ts'
import { VIEW_PRE_EXPOSED_WGSL } from '../../post/exposure/preWgsl.ts'

/** What a surface's lobes reflect: the base lobe's radiance and the clear coat's. */
const REFLECTED_WGSL = wgslStruct('Reflected', [], 'struct Reflected{base:vec3f,coat:vec3f,}')

/** The look of the light an opaque surface reflects (`reflectionLook`): the light raised to the view's contrast about the mid grey, so that the overall exposure does not
 *  change, and multiplied by the view's scale (`View.reflection`). The opaque resolve alone gives it: the front layer's and the water's
 *  reflections have none. A light is never negative: the floor keeps `pow` off a negative base. */
const REFLECTION_LOOK_WGSL = wgslBlock(
  'REFLECTION_LOOK_WGSL',
  [],
  `const REFLECTION_MID_GREY:f32=0.18;
fn reflectionLook(light:vec3f)->vec3f{
 let lit=max(light,vec3f(0.0));
 if(all(view.reflection.xy==vec2f(1.0))){return lit;}
 return pow(lit*(1.0/REFLECTION_MID_GREY),vec3f(view.reflection.x))*REFLECTION_MID_GREY*view.reflection.y;
}`,
)

/**
 * What a lit surface keeps of the radiance it reflects (`reflectionWeighWgsl`). `reflectionWeight`
 * is the energy terms of its GGX lobe at its roughness as it is and N·V held to [0, 1] (`energyTerms`, in every
 * lighting program; the table's own clamp is the only floor), on its reflectance `f0`: `surfaceF0` of its colour and metalness, a dielectric's on a coat, the water's own,
 * and its grazing value `f90`, by the rule of the pass (`reflectionF90`): the green channel's for the opaque composite (`envBrdfF90`), the greatest
 * channel's for the forward fragments and the sky's own light (`slabF90`).
 * `Reflected` is what its lobes reflect, the radiance of each: the base lobe's and, where the surface
 * carries a clear coat, the coat's. `reflectionShare` is that radiance weighed on a reflectance, the base's weighed under the coat as the clear coat
 * model's layers combine (`hasCoat`), and the coat's added. A program without lobes has no coat and a round lobe. The opaque resolve weighs each
 * pixel here, on its own reflectance, its lobes given their look first (`resolvedWeighed`); the forward programs the front layer's blend, with no
 * look (`forward.ts`).
 */
const REFLECTION_WEIGHT_WGSL = wgslBlock(
  'REFLECTION_WEIGHT_WGSL',
  [ENERGY_TERMS_WGSL],
  `fn reflectionWeight(f0:vec3f,f90:f32,rough:f32,N:vec3f,V:vec3f)->vec3f{
 return energyTerms(f0,f90,rough,saturate(dot(N,V)));
}`,
)
export const reflectionWeighWgsl = (lobes: boolean, f90: 'green' | 'slab' = 'green') =>
  wgslBlock(
    `reflectionWeighWgsl(${lobes}, ${f90})`,
    [REFLECTED_WGSL, REFLECTION_WEIGHT_WGSL, DIELECTRIC_F0, f90 === 'green' ? envBrdfF90 : slabF90],
    `fn reflectionF90(f0:vec3f)->f32{return ${f90 === 'green' ? 'envBrdfF90' : 'slabF90'}(f0);}
${
  lobes
    ? `fn reflectionBaseShare(traced:Reflected,f0:vec3f,rough:f32,N:vec3f,V:vec3f)->vec3f{
 if(!hasCoat()){return traced.base*reflectionWeight(f0,reflectionF90(f0),rough,N,V);}
 // The coat's layers combined: the base's reflection weighed on the coat's reflectance, the grazing part of
 // its energy terms scaled by what the coat leaves, and what the coat lets through (one minus its own).
 let base=energyTerms(f0,reflectionF90(f0)*(1.0-lobes.coat),rough,saturate(dot(N,V)));
 let F=lobes.coat*reflectionWeight(DIELECTRIC_F0,reflectionF90(DIELECTRIC_F0),lobes.coatRough,lobes.coatN,V).x;
 return traced.base*base*(1.0-F);
}
fn reflectionCoatShare(traced:Reflected,V:vec3f)->vec3f{
 if(!hasCoat()){return vec3f(0.0);}
 return traced.coat*lobes.coat*reflectionWeight(DIELECTRIC_F0,reflectionF90(DIELECTRIC_F0),lobes.coatRough,lobes.coatN,V).x;
}`
    : `fn reflectionBaseShare(traced:Reflected,f0:vec3f,rough:f32,N:vec3f,V:vec3f)->vec3f{
 return traced.base*reflectionWeight(f0,reflectionF90(f0),rough,N,V);
}
fn reflectionCoatShare(traced:Reflected,V:vec3f)->vec3f{return vec3f(0.0);}`
}
fn reflectionShare(traced:Reflected,f0:vec3f,rough:f32,N:vec3f,V:vec3f)->vec3f{
 return reflectionBaseShare(traced,f0,rough,N,V)+reflectionCoatShare(traced,V);
}`,
  )

/** The base lobe a surface of normal `N` and roughness `rough` seen from `V` reflects through
 *  (`reflectionBaseLobe`): around its mirror direction, at the narrower width the lights read
 *  (`reflectionAcross`, which its host lists in its lobes' variant). */
const REFLECTION_BASE_LOBE_WGSL = wgslBlock(
  'REFLECTION_BASE_LOBE_WGSL',
  [REFLECTION_LOBE_WGSL, LOBE_AXIS_WGSL],
  `fn reflectionBaseLobe(N:vec3f,V:vec3f,rough:f32)->ReflectionLobe{
 return reflectionLobeOf(reflect(-V,N),reflectionAcross(rough));
}`,
)

/** The lobe a surface traces, laid out (`reflectionTopLobe`): `lobe` its axis in `xyz` (none for a round lobe) and its width along it in `w`,
 *  `across` its width across it. The coat's where the surface carries a clear coat, round but for the material's anisotropy, which stretches it as the base's; the base lobe's elsewhere, anisotropic where the
 *  material is, at the roughness `rough` of the lobe traced. */
export const REFLECTION_TOP_LOBE_WGSL = wgslBlock(
  'REFLECTION_TOP_LOBE_WGSL',
  [LOBE_AXIS_WGSL],
  `struct ReflectionTopLobe{lobe:vec4f,across:f32,coated:bool,}
fn reflectionTopLobe(rough:f32)->ReflectionTopLobe{
 let coated=lobes.on&&lobes.coat>0.0;
 let alpha=lobeAlpha(select(rough,lobes.coatRough,coated));
 // The material's anisotropy stretches the lobe traced, the coat's as the base's, along the same axis, from that lobe's own width: a width the bias narrowed stays stretched, a round lobe stays round.
 if(lobes.on&&lobes.skewed){
  let strength=(lobes.at-lobes.ab)/max(lobes.at+lobes.ab,0.002);
  return ReflectionTopLobe(vec4f(lobes.T,max(alpha*(1.0+strength),0.001)),max(alpha*(1.0-strength),0.001),coated);
 }
 return ReflectionTopLobe(vec4f(0.0,0.0,0.0,alpha),alpha,coated);
}`,
)

/**
 * The ray a surface casts, sampled by `u` (`sampleWgsl.ts`): one a pixel, of the lobe it traces — its
 * top layer, the sharpest lobe it shows —: where the surface carries a clear coat (`lobes.coat`), the coat's own dielectric lobe on
 * its normal and roughness; elsewhere the base lobe: `reflectionTopLobe`
 * picks it, `reflectionTopRay` casts it. The lobe under a coat
 * casts no ray of its own: the coat's ray answers the coat whole and this lobe not at all, its rough light being the view probes' or the environment's (`bilateralWgsl.ts`).
 */
export const REFLECTION_LOBE_RAYS_WGSL = wgslBlock(
  'REFLECTION_LOBE_RAYS_WGSL',
  [REFLECTION_SAMPLE_WGSL, REFLECTION_TOP_LOBE_WGSL],
  `fn reflectionTopRay(N:vec3f,V:vec3f,rough:f32,u:vec2f)->ReflectionLobeRay{
 let top=reflectionTopLobe(rough);
 return reflectionLobeRay(select(N,lobes.coatN,top.coated),V,top.across,top.lobe,u);
}`,
)

/**
 * What a surface's lobes reflect of the environment alone (`reflectionEnvironmentOf`): the radiance around the scene through the base lobe
 * at the narrower width the lights read, held to a ray's ceiling (`reflectionField`), for the base lobe and for the clear coat, whose rough light
 * is the base lobe's. What the front surface reads where its lobe traces nothing in the trace's last pass (`bilateralWgsl.ts`), the rest of each lobe a ray answers in part, and what a forward fragment that is not the front surface of its pixel reflects: the layers behind the front are
 * seen through it, and the traced front is the only one worth a ray.
 */
export const reflectionEnvironmentLobesWgsl = (lobes: boolean) =>
  wgslBlock(
    `reflectionEnvironmentLobesWgsl(${lobes})`,
    [
      REFLECTED_WGSL,
      reflectionLobeWgsl(lobes),
      REFLECTION_BASE_LOBE_WGSL,
      REFLECTION_FIELD_STAGE_WGSL,
      LOBE_AXIS_WGSL,
    ],
    `fn reflectionEnvironmentOf(N:vec3f,V:vec3f,rough:f32)->Reflected{
 let environment=reflectionField(reflectionBaseLobe(N,V,rough));
 return Reflected(environment,environment);
}`,
  )

/** The layers of the reflection target: the rays' answer with the base lobe's share, and, in its alpha alone, the coat's rough share. */
export const REFLECTION_TARGET_LAYERS = 2
/** The reflection target, read by load alone by the opaque resolve, before any weight or look, its light under the image's pre-exposure (every
 *  writer's \`preExposed\`, the resolve's \`unPreExposed\`). Its layer 0 holds what the rays answer, the
 *  radiance of the lobe the ray serves — a bare pixel's base lobe by its share, a coated pixel's coat whole —, with the base lobe's
 *  share in its alpha; its layer 1 the share of the
 *  coat's lobe the rays leave to the rough light in its alpha, written only where the surface has a coat (the one reader, `resolvedCoatLeft`, reads it under `hasCoat`). The rough light, the environment through the base lobe
 *  both lobes share, is sampled where it is blended (`resolvedReflectionRough`), not stored; the view probes' replaces it, in the share the local light leaves (`resolvedLocalCover`), where they read the pixel, each lobe
 *  taking the share of it its own is left (`resolvedIndirect`). The resolve weighs all of it (`resolvedWeighed`). */
export const REFLECTION_TARGET = loadOnlyTarget(
  DEFERRED_BINDINGS.reflection,
  HDR_FORMAT,
  'reflectionTarget',
  REFLECTION_TARGET_LAYERS,
)

/** The reflection target's alpha where the trace's last pass traced no ray for the opaque pixel's base lobe
 *  (`bilateralWgsl.ts`): the whole of the lobe is then the rough light, which the resolve takes from the view probes where they read the
 *  pixel (`resolvedIndirect`). A pixel whose base lobe a ray answers in part
 *  writes that share, in (0, 1]: the rest is the rough light (`reflectionLeftShare`), the
 *  local light's (`resolvedLocalCover`), then in the share it leaves the view probes' or the environment's through the base lobe
 *  (`resolvedReflectionRough`); a target never written, or a pixel that reflects nothing, reads zero. The
 *  colour holds the rays' share of both lobes whatever the alpha. */
const REFLECTION_PROBES_LEFT = -1
export const REFLECTION_PROBES_LEFT_WGSL = wgslBlock(
  'REFLECTION_PROBES_LEFT_WGSL',
  [],
  `const REFLECTION_PROBES_LEFT:f32=${wgslF32(REFLECTION_PROBES_LEFT)};
/** The share of a pixel's base lobe left to the view probes, from the alpha \`alpha\` of its texel: all of it where flagged, what a
 *  ray did not answer where the texel holds the share that did, none where it holds none. */
fn reflectionLeftShare(alpha:f32)->f32{
 if(alpha==REFLECTION_PROBES_LEFT){return 1.0;}
 return select(0.0,1.0-alpha,alpha>0.0);
}`,
)

/** The reads of the reflection target the opaque resolve makes (`reflectionResolveWgsl`): the rays' answer, its light brought back from the
 *  image's pre-exposure, and the coat's rough share, of the closure the pass lights where `layered`. */
const resolvedTexels = (layered: boolean) => `${REFLECTION_TARGET.wgsl}${
  layered
    ? `
/** The closure the pass lights, which the reads take their layers of the target from. */
var<private> reflectionClosure:u32;`
    : ''
}
fn resolvedReflectionTexel(coord:vec2i)->vec4f{
 if(!surfaceReflects(surfaceModel)){return vec4f(0.0);}
 // The target holds its light under the image's pre-exposure; its alpha is a share.
 let held=textureLoad(reflectionTarget,coord,${layered ? `i32(${REFLECTION_TARGET_LAYERS}u*reflectionClosure)` : '0'});
 return vec4f(unPreExposed(held.rgb),held.a);
}
/** The share of the coat's lobe the rays leave to the rough light: none without a coat. */
fn resolvedCoatLeft(coord:vec2i)->f32{
 if(!hasCoat()||!surfaceReflects(surfaceModel)){return 0.0;}
 return textureLoad(reflectionTarget,coord,${layered ? `i32(${REFLECTION_TARGET_LAYERS}u*reflectionClosure+1u)` : '1'}).a;
}`

/**
 * THE OPAQUE RESOLVE'S REFLECTION WORDS over the local light a pass reads (`local`, a block that defines
 * `resolvedLocalCover(N, V, rough)`: the local light of a lobe in `rgb`, the share of it the local light leaves in `a`): the environment
 * the last pass wrote, the sky, which the local light (`NO_LOCAL_LIGHT_WGSL`: none, all left; the cube captures', `capturedLocalLightWgsl`)
 * lays itself over before the lobes are weighed.
 */
export const reflectionResolveWgsl = (
  local: WgslDecl,
  closures = false,
  layered = false,
  diffuseView = false,
) => {
  /** The opaque resolve's reflection: what the rays answer of the surface's lobes, as the compute pass accumulated it for its pixel — its texel with its alpha in
   *  `resolvedReflectionTexel`, zero where the surface reflects nothing —, and the rest of each lobe, the one rough light the lobes share (the environment's through
   *  the base lobe, `resolvedReflectionRough`) times the share each lobe is left (`reflectionLeftShare` for the base lobe, `resolvedCoatLeft` for the coat), under
   *  the occlusion `occluded` (`ambientSpecularOcclusion`, `resolvedReflection`). `resolvedLobes` gives each lobe its light — the rays' answer to the lobe they serve:
   *  a bare pixel's base lobe, a coated pixel's coat, the base lobe under a coat having the rough light alone — and `resolvedWeighed` its look
   *  and its weight, on the pixel's own reflectance (`reflectionShare`): the rays' answer and the rough light blended, given a look, then
   *  weighed. The host lists the lobes' variant of `reflectionWeighWgsl` and of `indirectF0`. With `layered`, a view whose pixels hold several closures: the target holds two layers
   *  a closure (`closureSides.ts`), and the texel of the closure the pass lights (`reflectionClosure`, which the pass sets from its loop, `closureLoop`) is its own pair of layers. */
  const resolvedReflectionWgsl = wgslBlock(
    `resolvedReflectionWgsl(${local.name}${layered ? ', layered' : ''})`,
    [
      surfaceReflects,
      REFLECTED_WGSL,
      REFLECTION_LOOK_WGSL,
      REFLECTION_PROBES_LEFT_WGSL,
      REFLECTION_ENVIRONMENT_WGSL,
      AMBIENT_SPECULAR_OCCLUSION_WGSL,
      SURFACE_F0_WGSL,
      VIEW_PRE_EXPOSED_WGSL,
      local,
    ],
    `${resolvedTexels(layered)}
/** The environment through the base lobe, the rough light the lobes share: the local light (\`resolvedLocalCover\`) over the sky's cube along the reflection of the view about the normal, at the surface's roughness. */
fn resolvedReflectionRough(N:vec3f,V:vec3f,rough:f32)->vec3f{
 let local=resolvedLocalCover(N,V,rough);
 return local.rgb+local.a*reflectionEnvironment(reflect(-V,N),rough);
}
fn resolvedLobes(ray:vec3f,base:vec3f,coat:vec3f)->Reflected{
 let coated=hasCoat();
 return Reflected(select(ray,vec3f(0.0),coated)+base,select(vec3f(0.0),ray,coated)+coat);
}
fn resolvedWeighed(ray:vec3f,base:vec3f,coat:vec3f,rgb:vec3f,metal:f32,rough:f32,N:vec3f,V:vec3f)->vec3f{
 let lit=resolvedLobes(ray,base,coat);
 var looked=Reflected(reflectionLook(lit.base),vec3f(0.0));
 if(hasCoat()){looked.coat=reflectionLook(lit.coat);}
 return reflectionShare(looked,indirectF0(rgb,metal),rough,N,V);
}
fn resolvedReflection(coord:vec2i,rgb:vec3f,metal:f32,occluded:f32,N:vec3f,V:vec3f,rough:f32)->vec3f{
 if(!surfaceReflects(surfaceModel)){return vec3f(0.0);}
 let traced=resolvedReflectionTexel(coord);
 let coatLeft=resolvedCoatLeft(coord);
 let left=reflectionLeftShare(traced.a);
 if(left==0.0&&coatLeft==0.0){return resolvedWeighed(traced.rgb,vec3f(0.0),vec3f(0.0),rgb,metal,rough,N,V);}
 let light=resolvedReflectionRough(N,V,rough)*ambientSpecularOcclusion(occluded,N,V,rough);
 return resolvedWeighed(traced.rgb,left*light,coatLeft*light,rgb,metal,rough,N,V);
}`,
  )

  /**
   * The same under the sky light's field-sky occlusion (`resolvedReflectionOccluded`): what the field alone answers — the
   * environment through the base lobe (`reflectionEnvironment`, the sky light's cube) — is the sky light's specular light, which the bent normal
   * occludes (`skySpecular`, and `skyAdd` the occlusion's tint times what it lost, weighed on the pixel's reflectance as the
   * light it stands for, `reflectionWeight`); what the screen and the trace of the scene answered, hits of the
   * scene and not the sky, is left as it is. Both go under the occlusion of the material and the screen (`ambientSpecularOcclusion`).
   * The tints are added after the look and the weight of the lights: they stand for light the weight has already been applied to.
   * The coat's rough share is the same, under the coat's own pair (`coatSpecular`, `coatAdd`): the coat's sky light is gathered with the coat's reflection
   * direction and roughness, so its sky occlusion and tint are another pair than the base lobe's, the tint weighed by the coat's share of the layers (one minus `coatLayerKeep`).
   */
  const resolvedReflectionOccludedWgsl = wgslBlock(
    `resolvedReflectionOccludedWgsl(${local.name})`,
    [resolvedReflectionWgsl, REFLECTION_WEIGHT_WGSL, slabF90],
    `fn resolvedReflectionOccluded(coord:vec2i,rgb:vec3f,metal:f32,occluded:f32,N:vec3f,V:vec3f,rough:f32,skySpecular:f32,skyAdd:vec3f,coatSpecular:f32,coatAdd:vec3f)->vec3f{
 if(!surfaceReflects(surfaceModel)){return vec3f(0.0);}
 let traced=resolvedReflectionTexel(coord);
 let coatLeft=resolvedCoatLeft(coord);
 let left=reflectionLeftShare(traced.a);
 if(left==0.0&&coatLeft==0.0){return resolvedWeighed(traced.rgb,vec3f(0.0),vec3f(0.0),rgb,metal,rough,N,V);}
 let occlusion=ambientSpecularOcclusion(occluded,N,V,rough);
 let keep=coatLayerKeep();
 let f0=indirectF0(rgb,metal);
 let tint=skyAdd*reflectionWeight(f0,slabF90(f0),rough,N,V)*keep;
 let light=resolvedReflectionRough(N,V,rough)*occlusion;
 let lights=resolvedWeighed(traced.rgb,left*skySpecular*light,coatLeft*coatSpecular*light,rgb,metal,rough,N,V);
 return lights+(left*tint+coatLeft*coatAdd*(1.0-keep))*occlusion;
}`,
  )

  /**
   * The bounce program's indirect light at the pixel `coord` (`resolvedIndirect`): its bounce and its reflection, a column
   * each. The bounce is the view probes' light where they read the pixel (`screenDiffuse`), none where they gather light and did not read it, and
   * the sky light's (`bounceLighting`) under the view probes' occlusion alone (`screenNearOcclusion`) where the level gathers none or they did not run. The reflection is the
   * composition of a pixel's specular light: what the rays answer of its lobes (`resolvedReflectionTexel`, the
   * trace's, whole under a roughness of 0.3 and none past 0.4, `reflectionTraceShare`, for a bare lobe; the whole of a clear coat's and none of the base lobe's under it), plus the rest of each lobe
   * (`reflectionLeftShare` for the base lobe, `resolvedCoatLeft` for the coat: the whole of the base
   * lobe where flagged `REFLECTION_PROBES_LEFT`, no ray being traced for it) times the one rough light the lobes share — the view probes' where they
   * read the pixel (`screenRoughAt`, four points of its lobe in their radiance) under the specular occlusion their bent normal gives
   * (`screenSpecularOcclusion`); the
   * local light (`resolvedLocalCover`, the cube captures) first, then in the share it leaves the environment the last pass wrote where they gather none (`screenOcclusionOnly`) — none at all where they gather and left the pixel unread, as the diffuse —, and, where the probes hold the sky (a sky light shines), the
   * environment's sky giving way to them. Each lobe's light, blended so, is given its look and weighed on its own reflectance, the base lobe's under its coat
   * (`resolvedWeighed`). What the environment gives goes under the occlusion `occluded` (`ambientSpecularOcclusion`);
   * what the probes give is under their own specular occlusion alone. The host lists the lobes' variant of `reflectionWeighWgsl` and of `coatLayerKeep`.
   */
  const RESOLVED_INDIRECT_WGSL = wgslBlock(
    `RESOLVED_INDIRECT_WGSL(${local.name}${closures ? ', closures' : ''}${layered ? ', layered' : ''}${diffuseView ? ', diffuse view' : ''})`,
    [
      resolvedReflectionWgsl,
      SKY_READ_WGSL,
      REFLECTION_PROBES_LEFT_WGSL,
      AMBIENT_SPECULAR_OCCLUSION_WGSL,
      bounceApplyWgsl(closures),
      screenIndirectWgsl(closures),
      ...(diffuseView ? [INDIRECT_DIFFUSE_VIEW_WGSL] : []),
    ],
    `fn resolvedIndirect(coord:vec2i,rgb:vec3f,metal:f32,rough:f32,N:vec3f,V:vec3f,P:vec3f,ao:f32,occluded:f32,foliage:bool)->mat2x3f{
 ${
   diffuseView
     ? ''
     : `let traced=resolvedReflectionTexel(coord);
 let coatLeft=resolvedCoatLeft(coord);
 `
 }// The pixel the view probes read takes their light; where they left none it has none while they gather light, and the
 // sky light's, under their occlusion alone (screenNearOcclusion), where the level gathers none or they did not run (screenOcclusionOnly).
 let seen=screenIndirectAt(coord);
 let screened=screenLights(seen);
 // A cloth's fuzz joins its diffuse colour (\`clothDiffuse\`); the multi-bounce occlusion reads the base colour \`rgb\`.
 let colour=${diffuseView ? 'indirectDiffuseColour' : 'clothDiffuse'}(rgb,metal);
 var diffuse=vec3f(0.0);
 // The material's occlusion is the view probes' integration's (\`spDiffuse\`): it is not taken again here.
 if(screened){diffuse=screenDiffuse(rgb,colour,seen,foliage)+lambertDiffuse(colour.rgb,colour.w,screenNearBounceAt(coord),1.0);}
 else if(screenOcclusionOnly()){diffuse=bounceLighting(colour.rgb,colour.w,N,P,ao)*screenNearOcclusion(rgb,seen,foliage);}
 ${
   diffuseView
     ? `// The view of the indirect diffuse light alone shows no reflection.
 return mat2x3f(diffuse,vec3f(0.0));`
     : `let left=reflectionLeftShare(traced.a);
 // The rays' answer alone: no ray answered no share of the lobes, or a pixel the probes did not read while they gather has no rough light either, as its diffuse.
 if((left==0.0&&coatLeft==0.0)||(!screened&&!screenOcclusionOnly())){
  return mat2x3f(diffuse,resolvedWeighed(traced.rgb,vec3f(0.0),vec3f(0.0),rgb,metal,rough,N,V));
 }
 // No ray answered a share of this pixel's lobes: the rest is their one rough light. The local light (the cube captures) lies over the rest
 // whole, the sharpest light the pixel has; the share it leaves is the environment the last pass wrote and the view probes' where they read the
 // pixel, which holds the sky where a sky light shines, so the environment's sky gives way to it. The probes' never lies over the captures:
 // summed, their few rays' blur would cloud a mirror the captures reflect.
 let local=resolvedLocalCover(N,V,rough);
 var light=vec3f(0.0);
 // The environment is sampled where it is the rough light: not under the probes' where a sky light shines. The material's occlusion is
 // weighed only where the captures or the environment give light: without a capture under a sky light the probes alone are the light.
 let environment=!(screened&&skyLit());
 if(environment||local.a<1.0){
  let ambient=ambientSpecularOcclusion(occluded,N,V,rough);
  light=local.rgb*ambient;
  if(environment){light+=local.a*reflectionEnvironment(reflect(-V,N),rough)*ambient;}
 }
 if(screened){
  // The probes' rough specular is under their own specular occlusion alone (\`screenSpecularOcclusion\`), never under the material's too.
  light+=local.a*screenRoughAt(coord)*screenSpecularOcclusion(coord,N,V,rough);
 }
 return mat2x3f(diffuse,resolvedWeighed(traced.rgb,left*light,coatLeft*light,rgb,metal,rough,N,V));`
 }
}`,
  )
  return { resolvedReflectionWgsl, resolvedReflectionOccludedWgsl, RESOLVED_INDIRECT_WGSL }
}

/** The local light of a pass that reads none: the environment as it is. */
export const NO_LOCAL_LIGHT_WGSL = wgslBlock(
  'NO_LOCAL_LIGHT_WGSL',
  [],
  `fn resolvedLocalCover(N:vec3f,V:vec3f,rough:f32)->vec4f{return vec4f(0.0,0.0,0.0,1.0);}`,
)

/** @internal Read by weight.test.ts, weightLook.test.ts, weightIndirect.test.ts, closureReflections.test.ts and skyShadowing.test.ts. */
export const { resolvedReflectionWgsl, resolvedReflectionOccludedWgsl, RESOLVED_INDIRECT_WGSL } =
  reflectionResolveWgsl(NO_LOCAL_LIGHT_WGSL)
