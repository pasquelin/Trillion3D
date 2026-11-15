import { DEFAULT_IOR } from '../../../../sdk-core/src/world/material/defaults.ts'
import { LOBE_AXIS_WGSL } from '../../lighting/lobeAxisWgsl.ts'
import { LAYER_COVER_WGSL, SURFACE_F0_WGSL } from '../../materials/surface/surfaceSpecular.ts'
import { LIT_VIEW, LIT_VIEW_WGSL } from '../../lighting/direct/litViewWgsl.ts'
import { FLAG_UNLIT_VIEW } from '../../visibility/types.ts'
import { fogFreeFlag, MASKED_MODEL_BIT } from '../../materials/surface/surfaceModelWord.ts'
import { BLEND_TO_EYE_WGSL } from '../shaderSurface.ts'
import { GRAPH_FLAG } from '../graphWgsl.ts'
import { FACING_MATERIAL_MASK } from '../facing.ts'
import { WORDS } from '../vertexReadsWgsl.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { stageLabel, stageLobes, type StageOptions } from '../stageOptions.ts'
import { fresnelSchlick, ndotvClamped, slabF90 } from '../../../../math/src/wgsl/lighting.ts'
import { clipToFramebuffer } from '../../../../math/src/wgsl/projection.ts'
import { WORLD_AT_WGSL } from '../../lighting/deferred/worldAtWgsl.ts'
import { hizDepthWgsl } from '../../visibility/hiz/gpu/pyramidTexture.ts'
import {
  REFLECTION_DEPTH_BINDING,
  REFLECTION_GROUP,
} from '../../lighting/reflections/viewLayout.ts'

/**
 * Where a layer's volume ends: the opaque scene behind the point `P` of the layer, measured across it (along its normal `N`), from
 * the opaque depth the pass binds (level 0 of the depth pyramid, `hizOpaqueDepth`, read at the pixel `P` projects to through the
 * deferred view, whatever size the layers are drawn at): the path along the ray the pixel sees, across the layer, which the thin
 * layer's slant then lengthens again. Past any thickness where nothing opaque lies behind (the sky, zero); none where the opaque
 * scene meets the layer or lies before it (reverse-Z, not the smaller: a shore, where the layer's depth and the scene's round apart).
 * A volume declared deeper than the scene behind it absorbs only down to it.
 */
const OPAQUE_BEHIND_WGSL = wgslBlock(
  'OPAQUE_BEHIND_WGSL',
  [hizDepthWgsl(REFLECTION_GROUP, REFLECTION_DEPTH_BINDING), WORLD_AT_WGSL, clipToFramebuffer],
  `/** No end: the volume behind a layer where nothing opaque lies, or that a stage binds no depth to read. */
const NO_OPAQUE_BEHIND:f32=3.4e38;
fn opaqueBehind(P:vec3f,N:vec3f)->f32{
 let at=clipToFramebuffer(view.viewProjection*vec4f(P,1.0),view.viewport.xy);
 let pixel=vec2i(at.xy);
 let z=hizOpaqueDepth(pixel);
 if(z<=0.0){return NO_OPAQUE_BEHIND;}
 if(z>=at.z){return 0.0;}
 return abs(dot(worldAt(vec2f(pixel)+0.5,z)-P,N));
}`,
)

/** The layer's record and what the blends read of it, and its entries over its body (`thinLayerOf`, `thinLayerWgsl`): the stages
 *  that bind the opaque depth end its volume at the scene behind it (`thinLayer`), the alpha holdout's, which binds none, never
 *  (`thinLayerUnbound`). */
const THIN_LAYER_ENDS_WGSL = wgslBlock(
  'THIN_LAYER_ENDS_WGSL',
  [OPAQUE_BEHIND_WGSL],
  `struct Thin{N:vec3f,V:vec3f,rough:f32,metal:f32,top:f32,specularColor:vec3f,transmittance:vec3f,fog:vec4f,coverage:f32,unlit:bool,}
// What the destination is multiplied by: the transmittance faded to one by the surface
// coverage, and dimmed by the fog.
fn thinMul(l:Thin)->vec3f{return mix(vec3f(1.0),l.fog.a*l.transmittance,l.coverage);}
// The fallback without dual-source blending: the multiply as one grey coverage.
fn greyCoverage(mul:vec3f)->f32{return saturate(1.0-dot(mul,vec3f(1.0/3.0)));}
/** The material of the fragment's layer. */
fn thinMaterial(in:VSOut)->Material{return materialAt(in.${WORDS.material}&${FACING_MATERIAL_MASK}u);}
/** The layer of a stage that binds the opaque depth: its volume ends at the opaque scene behind it, read only for a layer with a
 *  volume (a thickness and an attenuation: another absorbs nothing whatever its end). */
fn thinLayer(in:VSOut,k:TransmitIn)->Thin{
 let m=thinMaterial(in);
 var behind=NO_OPAQUE_BEHIND;
 if(m.thickness>0.0&&any(m.attenuation!=vec3f(0.0))){behind=opaqueBehind(in.view,k.s.N);}
 return thinLayerOf(in,k,m,behind);
}
/** The layer of a stage that binds no depth (the alpha holdout's): its volume never ends before its thickness. */
fn thinLayerUnbound(in:VSOut,k:TransmitIn)->Thin{return thinLayerOf(in,k,thinMaterial(in),NO_OPAQUE_BEHIND);}`,
)

/** Whether the graph of the fragment's grads `g` wires a refraction: an index of zero says none. */
export const graphRefracts = (g: string) =>
  `(${g}.graph.flags&${GRAPH_FLAG.refraction}u)!=0u&&${g}.graph.refraction!=0.0`

/** The text of `thinLayerOf`, the layer of a material over the stage's options (`thinLayerWgsl`). */
const thinLayerOfText = (o: StageOptions) => {
  const { graphs, layer, shade } = o,
    lobes = stageLobes(o)
  return `/** The layer of material \`m\`, its volume ending \`behind\` across it at most (\`THIN_LAYER_ENDS_WGSL\`). */
fn thinLayerOf(in:VSOut,k:TransmitIn,m:Material,behind:f32)->Thin{
 let s=k.s;
 let flags=in.ids.y;
 let V=blendToEye(in);
 // The normal of the side we look from: a single-sided surface, or a mesh with no normal
 // attribute, can arrive turned the wrong way, and Fresnel would turn black.
 let N=faceForward(s.N,-V,s.N);
 let metal=clamp(s.metal,0.0,1.0);
 let unlit=(flags&${FLAG_UNLIT_VIEW}u)!=0u;
 // A view of the lit image: one word of the view, the same for every fragment.
 let viewed=uni.lightView!=0u;
 let t=clamp(m.transmission,0.0,1.0);
 // The glTF transmission mapped on the thin layer: the lit layer covers by
 // max(1-t, metallic, roughness) — a metal transmits nothing, a rough surface scatters —, what it
 // leaves is tinted by the base colour, and the surface coverage is one. A material of alpha mode mask
 // is clear where its base map's alpha reaches a third: the layer there
 // covers nothing, transmits all and has no specular, and the base colour tints it where it does not.
 let masked=(m.model&${MASKED_MODEL_BIT}u)!=0u${layer ? `&&(k.g.graph.flags&${GRAPH_FLAG.layer}u)==0u` : ''};
 let cut=select(0.0,1.0,masked&&k.mapAlpha>=0.333);
 var top=(1.0-cut)*layerCover(t,metal,s.rough);
 var tint=mix(s.rgb,vec3f(1.0),cut);
 // The volume's absorption over the layer's thickness, down to the opaque scene behind at most, its constant per channel,
 // volumeAttenuation: the transmittance the layer keeps there, as its colour does; the slant below lengthens the path.
 tint=tint*exp2(m.attenuation*min(m.thickness,behind));
 var coverage=1.0;
${layer ? ` if((k.g.graph.flags&${GRAPH_FLAG.layer}u)!=0u){top=clamp(s.alpha,0.0,1.0);tint=k.g.graph.layer;coverage=k.g.graph.coverage;}` : ''}
 // The view of the probes' irradiance, which no layer holds: the layer covers nothing, adds nothing and lets everything through.
 if(viewed&&uni.lightView==${LIT_VIEW.bounce}u){coverage=0.0;}
 // Thin translucency: N·V of either side; the colour absorbed over the path of the ray bent into
 // the sheet (Snell, a surface that declares no ior being glass), which a grazing look lengthens by
 // a third at most; Fresnel at entry and again at exit (Schlick 1994, its grazing value occluded
 // under 2% specular) on the surface's specular colour (\`surfaceF0\`), which follows its base colour and metal.
 let NoV=ndotvClamped(N,V);
 ${graphs ? 'surfaceSpecular=s.specular;\n ' : ''}${lobes ? 'if(physicalOn&&blendLobeValues.specular>=0.0){surfaceSpecular=blendLobeValues.specular;}\n ' : ''}if(masked){surfaceSpecular=1.0-cut;}
 var specularColor=surfaceF0(s.rgb,metal);
 // Under the lighting view no specular (\`litViewSurface\`, \`litViewSpecular\`): no reflection, no Fresnel off what it transmits, its tint its own.
 if(viewed){surfaceSpecular=litViewSpecular(uni.lightView,surfaceSpecular);let lit=litViewSurface(uni.lightView,s.rgb,metal);specularColor=surfaceF0(lit.rgb,lit.w);}
 let F=fresnelSchlick(specularColor,slabF90(specularColor),NoV);
 var inside=m.invIor;
${graphs ? ` if(${graphRefracts('k.g')}){inside=1.0/k.g.graph.refraction;}\n` : ''} inside=select(inside,${1 / DEFAULT_IOR},abs(inside)>=1.0);
 let absorbed=pow(max(tint,vec3f(1e-6)),vec3f(inverseSqrt(1.0-(1.0-NoV*NoV)*inside*inside)));
 // The fog between the eye and the surface; a fog-free material, the unlit view or a view of the lit image takes none.
 let fogFree=unlit||viewed||${fogFreeFlag('flags')};
 var fog=vec4f(0.0,0.0,0.0,1.0);
 if(!fogFree){fog=blendFog(in);}
${shade.cloudOver} return Thin(N,V,lobeRoughness(s.rough),metal,top,specularColor,(1.0-F)*(1.0-F)*absorbed*(1.0-top),fog,coverage,unlit);
}
`
}

/**
 * A transmissive layer as a thin translucent surface leaves it — an infinitely thin absorbing
 * sheet under a lit coat —, its lights aside: what the blend multiplies the destination by. It reads the fragment's surface (`blendSurface`) and its record's volume (`materialAt`, the
 * rank the vertex stage passes in `VSOut.words.z`), the blend module's view and lights' fog. Under a view of the lit image (`BlendView.lightView`)
 * the layer takes no fog, and under the lighting view its specular colour is none (`litViewSurface`, `litViewSpecular`), as an opaque surface's:
 * no reflection, no Fresnel taken off what it transmits; its coverage, its tint and its volume are its own in every view.
 */
export const thinLayerWgsl = (o: StageOptions) =>
  wgslBlock(
    `THIN_LAYER_WGSL(${stageLabel(o)})`,
    [
      LAYER_COVER_WGSL,
      SURFACE_F0_WGSL,
      LIT_VIEW_WGSL,
      fresnelSchlick,
      slabF90,
      ndotvClamped,
      LOBE_AXIS_WGSL,
      BLEND_TO_EYE_WGSL,
      THIN_LAYER_ENDS_WGSL,
    ],
    thinLayerOfText(o),
  )
