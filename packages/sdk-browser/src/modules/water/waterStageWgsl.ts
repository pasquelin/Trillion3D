import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { FLAG_DIAGNOSTIC_VIEW, FLAG_UNLIT_VIEW } from '../../visibility/types.ts'
import { declaredLightingSplitWgsl } from '../../lighting/direct/declaredLightingWgsl.ts'
import { translucentMarksFrom } from '../../lighting/direct/shadowWgsl.ts'
import type { ContractKey } from '../../lighting/deferred/contractCuts.ts'
import {
  DEFAULT_TRANSLUCENT_SCENE,
  translucentLitKey,
  type TranslucentScene,
} from '../../blend/shader.ts'
import {
  stageImports,
  stageLabel,
  stageLobes,
  stageOptions,
  stagePrologue,
  stageSurface,
  type StageOptions,
} from '../../blend/stageOptions.ts'
import { MODEL_FLAG, fogFreeFlag, modelFlag } from '../../materials/surface/surfaceModelWord.ts'
import { LIT_VIEW } from '../../lighting/direct/litViewWgsl.ts'
import { blendViewSurfaceWgsl } from '../../blend/litViewWgsl.ts'
import { SKY_SHARE_WGSL } from '../../lighting/fog/scatterShareWgsl.ts'
import { SURFACE_F0_WGSL } from '../../materials/surface/surfaceSpecular.ts'
import { BLEND_TO_EYE_WGSL } from '../../blend/shaderSurface.ts'
import { BLEND_FRAGMENT_KEPT_WGSL } from '../../blend/frontStageWgsl.ts'
import { GRAPH_FLAG } from '../../blend/graphWgsl.ts'
import type { SurfaceProgram } from '../../materials/graph/surfaceProgram.ts'
import { BLEND_PRE_EXPOSED_WGSL } from '../../blend/viewLayout.ts'
import {
  NO_VERTEX_READS,
  type CloudVertexText,
  type VertexReads,
} from '../../blend/cloudVertexText.ts'
import { FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { ENVIRONMENT_BRDF_WGSL } from '../../lighting/direct/environmentBrdfWgsl.ts'
import { envBrdfF90 } from '../../../../math/src/wgsl/lighting.ts'
import { SAMPLE_PLACE_WGSL } from '../../post/taa/samplePlaceWgsl.ts'
import { WATER_VOLUME_WGSL } from './waterVolumeWgsl.ts'
import { WATER_REFLECTION_CODE } from './waterLayout.ts'
import { RIPPLE_FIELDS } from './ripples/layout.ts'
import { RIPPLE_SURFACE_WGSL } from './ripples/ripplesWgsl.ts'
import { WATER_EXCLUSION_WGSL } from './waterExclusionTable.ts'

/** The sun and reflection helpers of the water's shading: the forward sun's light, the
 *  reflection by mode. */
const WATER_LIGHT_HELPERS_TEXT = `// No sun: what the volume is lit by where the scene has no forward directional light, or a view of the lit image shows no light of it.
const WATER_NO_SUN=WaterSun(vec3f(0.0),vec3f(0.0,1.0,0.0),1.0,vec3f(0.0));
// Asks the walk of the lights to keep the forward sun's shadow, which \`waterSunOf\` uses again.
fn waterKeepSun(){
 let rank=directLights.forwardRank;
 if(rank!=0u){shadowKeptSlice=i32(directLights.items[rank-1u].params.y);}
}
fn waterSunOf(P:vec3f,N:vec3f)->WaterSun{
 var sun=WATER_NO_SUN;
 let rank=directLights.forwardRank;
 if(rank==0u){return sun;}
 let index=rank-1u;
 let light=directLights.items[index];
 sun.toward=-light.directionCone.xyz;
 var color=light.colorIntensity.rgb*lightPatternOf(light,P)*airTintOf(index,light,P);
 if(water.modes.z!=0u){color*=cloudShadowOnSurface(index,P);}
 sun.illuminance=color*lightStrength(light);
 // The walk of the lights read it at the same point (\`waterKeepSun\`), but where the surface faces away or is thin, read from its back.
 if(castsShadow(light)){
  sun.shadow=shadowKept;
  if(shadowKept<0.0||thinSurface()){sun.shadow=shadowFactor(i32(light.params.y),light,P,N,true);}
 }
 return sun;
}
fn waterReflection(f0:vec3f,rough:f32,N:vec3f,V:vec3f,P:vec3f,position:vec4f)->vec3f{
 let mode=water.modes.x;
 if(mode==${WATER_REFLECTION_CODE.disabled}u){return vec3f(0.0);}
 if(mode==${WATER_REFLECTION_CODE.captures}u){return reflectionShare(forwardTrace(P,N,V,rough,position,false),f0,rough,N,V);}
 return surfaceReflection(f0,rough,N,V,P,position);
}
struct WaterOut{@location(0) color:vec4f,@location(1) request:u32,@location(2) normal:vec4f,@location(3) specular:vec4u,@location(4) sun:vec4f,}
const WATER_NONE=WaterOut(vec4f(0.0),0u,vec4f(0.0),vec4u(0u),vec4f(0.0));
// The reflectance and the water flag as the surface's integer target holds them (\`WATER_SPECULAR_FORMAT\`): the bytes a
// normalized target would store, read back over 255 (\`fsWaterComposite\`, the clouds' \`isWaterPixel\`).
fn waterSpecularBytes(specular:vec4f)->vec4u{return vec4u(round(saturate(specular)*255.0));}
`

/** The cut of the variant for a world with an exclusion volume: the fragment lies in a volume that excludes its body, so neither its colour
 *  nor its depth is drawn (`fsWater`, `fsWaterDepth` ask the same). The body's rank is read from the vertex stage's lane (`waterBodyRank`, `waterBodyLane.ts`). */
const WATER_CUT_TEXT = `fn waterCut(in:VSOut)->bool{return waterExcluded(in.view,waterBodyRank(in));}
`

/** The fragments of the water both its stages keep, its depth (`fsWaterDepth`) and its shading (`fsWater`): those a blend's material
 *  keeps (`blendFragmentKept`: the alpha test, the facing, a dashed line's dashes), and in the variant for a world with an exclusion
 *  volume those no volume cuts (`waterCut`). No blend layer's clear test: a blend of no opacity lays nothing, but the water writes its
 *  pixel whole, its opacity the coverage of a base material over it — none over pure water. */
const waterKeepsText = (
  exclusion: boolean,
) => `fn waterKeeps(in:VSOut,base:vec4f,front:bool)->bool{return blendFragmentKept(in,base,false,front)${exclusion ? '&&!waterCut(in)' : ''};}
`

/** The surface as the fine ripples turn it, for its lights, its reflection and its refraction. */
const WATER_RIPPLED_TEXT = ` let rippled=rippledSurface(WaterRipples(${RIPPLE_FIELDS.map(([name]) => `water.${name}`).join(',')}),s.N,s.rough,in.view,g.q0,g.q1);
 s.N=rippled.xyz;
 s.rough=rippled.w;
`

/** The head of the water's fragment, up to its lit section: the fragments its depth keeps (`waterKeeps`), their surface begun as a
 *  blend layer's is (`blendLayerBegin`), its fine ripples laid over with `ripples`. */
const waterFragmentHeadText = (
  ripples: boolean,
) => `fn waterFragment(in:VSOut,front:bool)->WaterOut{
 let flags=in.ids.y;
 // Every derivative wants uniform control flow: taken before the coverage test returns.
 let deltas=fwidth(in.bary);
 let surfaceDepth=dot(water.depthRow,vec4f(in.view,1.0));
 let slope=max(abs(dpdxFine(surfaceDepth)),abs(dpdyFine(surfaceDepth)));
 let g=blendGrads(in);
 let base=blendBase(in,g);
 if(!waterKeeps(in,base,front)||waterHidden(in.position)){discard;return WATER_NONE;}
 var s=blendLayerBegin(in,front,g,base);
${ripples ? WATER_RIPPLED_TEXT : ''} if((flags&${FLAG_DIAGNOSTIC_VIEW}u)!=0u){return WaterOut(blendDiagnosticOut(in,s,deltas).color,s.request,vec4f(0.0),vec4u(0u),vec4f(0.0));}
 let V=blendToEye(in);
 let unlit=(flags&${FLAG_UNLIT_VIEW}u)!=0u;
 let coverage=clamp(s.alpha,0.0,1.0);
 // A view of the lit image (one word of the view, the same for every fragment): the surface the view lights the water as
 // (\`blendViewSurface\`): the lighting view lights it as the lit image does, every other view writes its term before the lit section.
 let lightView=uni.lightView;
 if(lightView!=0u&&!unlit){s=blendViewSurface(lightView,s);}
 var rgb=s.emissive;
 var sunLuminance=vec3f(0.0);
 var skyShare=vec3f(0.0);
 // A held-out object's water is black and no water to the composite: nothing of it is lit.
 let held=holdoutPrimitive(in);
`

/** The refraction index the water graph wires. */
const WATER_GRAPH_REFRACTION_WGSL = `  if((g.graph.flags&${GRAPH_FLAG.refraction}u)!=0u){graphIor=g.graph.refraction;}
`

/** What lies behind the water (`waterBed`), looked for ahead of every light, where a volume is lit: the lit image, its lighting view and the
 *  indirect light's. */
const waterBedText = (o: StageOptions) => ` var bed=WATER_NO_READ;var seen=WATER_NOT_SEEN;
 if(!unlit&&!held&&coverage<1.0&&(lightView==0u||lightView==${LIT_VIEW.lighting}u||lightView==${LIT_VIEW.indirectDiffuse}u)){
  var graphIor=0.0;
${o.graphs ? WATER_GRAPH_REFRACTION_WGSL : ''}  bed=waterBed(in,surfaceDepth,slope,s.N,V,${o.graphs ? 's.specular' : '0.5'},graphIor);
 }
`

/** What the water graph adds to the volume: its scattering and absorption. */
const WATER_GRAPH_VOLUME_WGSL = ` if((g.graph.flags&${GRAPH_FLAG.water}u)!=0u){scatter=g.graph.scatter;absorb=g.graph.absorb;phaseG=g.graph.phaseG;colorScale=g.graph.colorScale;}
`

/** The water's volume (`waterVolume`) under its surface, lit by the sun `sun` and the ambient light, its sun kept apart where `separate` says,
 *  its scattering the graph's where a graph wires it: the lit section's, and the view of the indirect light's with no sun. */
const waterVolumeText = (
  o: StageOptions,
  sun: string,
  separate: string,
) => `  let ambient=indirect+environmentIrradiance(s.N);
  let fresnel=environmentBrdf(f0,envBrdfF90(f0),s.rough,max(0.0,dot(s.N,V)));
  var scatter=vec3f(0.0);var absorb=vec3f(0.0);var phaseG=0.0;var colorScale=vec3f(1.0);
${o.graphs ? WATER_GRAPH_VOLUME_WGSL : ''}  let volume=waterVolume(bed,scatter,absorb,phaseG,colorScale,${sun},ambient,fresnel,1.0-coverage,${separate});
  seen=volume.seen;
`

/** The statements every lit section of the water's fragment opens with: its surface model, the stage's prologue, its shadow marks. */
const waterSurfaceText = (o: StageOptions) => `  surfaceModel=modelFlag(flags);
  ${stagePrologue(o, '  ', 'water')}${o.marks ? `\n  ${translucentMarksFrom('flags')}` : ''}`

/**
 * THE WATER UNDER A VIEW OF THE LIT IMAGE (`uni.lightView`) but the lighting view's: its term of the view, as the opaque passes show the
 * term, written in place of its colour, with no emission (`blendViewSurface`) and nothing laid over it: 1 its reflection alone, which the
 * composite adds from the reflectance written beside it (`fsWaterComposite`), no light nor volume of its own; 2 the share of its lights'
 * light its shadows let through (`litViewVisibility`), raw, the sun's shadow read in the walk; 5 the indirect diffuse light of its surface
 * on the view's grey and its volume lit by the ambient light alone; 4, the probes' irradiance, which no water holds, nothing. Under 2 and 5
 * the composite adds nothing (no reflectance) and no sun is kept apart.
 */
const waterViewText = (
  o: StageOptions,
) => ` if(lightView!=0u&&lightView!=${LIT_VIEW.lighting}u&&!unlit&&!held){
${waterSurfaceText(o)}
  ${o.graphs ? 'surfaceSpecular=s.specular;' : ''}
  var shown=vec3f(0.0);
  var reflects=0.0;
  if(lightView==${LIT_VIEW.shadows}u){
   shadowSkipSun=false;
   surfaceModel=${MODEL_FLAG.shadow}u;
   shown=litViewVisibility(declaredLightingApart(s.rgb,s.metal,s.rough,s.N,V,in.view,in.position.xy,in.position.z,false).specular);
  }else if(lightView==${LIT_VIEW.reflections}u){reflects=1.0;}
  else if(lightView==${LIT_VIEW.indirectDiffuse}u){
  let f0=surfaceF0(s.rgb,s.metal);
  let indirect=translucentGiIrradiance(in.view,s.N,false);
${waterVolumeText(o, 'WATER_NO_SUN', 'false')}  shown=preExposedClipped(coverage*(lambertDiffuse(s.rgb,s.metal,indirect,s.ao)+environmentLighting(s.rgb,s.metal,s.N,s.ao))+volume.luminance);
  }else{discard;return WATER_NONE;}
  return WaterOut(vec4f(shown,0.0),s.request,vec4f(s.N,s.rough),waterSpecularBytes(vec4f(surfaceF0(s.rgb,s.metal),reflects)),vec4f(0.0,0.0,0.0,1.0));
 }
`

/** The lit section of the water's fragment: the lights, the ambient light and the volume. */
const waterLitWgsl = (o: StageOptions) => ` if(!unlit&&!held){
${waterSurfaceText(o)}
  // The projection of the shadow maps lays the sun's shadow on the separated sun afterwards, where the image projects it (water.filters.x).
  shadowSkipSun=water.filters.x!=0u;
  ${o.graphs ? 'surfaceSpecular=s.specular;' : ''}
  let f0=surfaceF0(s.rgb,s.metal);
  let separate=water.filters.y!=0u;
  waterKeepSun();
  let lit=declaredLightingApart(s.rgb,s.metal,s.rough,s.N,V,in.view,in.position.xy,in.position.z,separate);
  if(separate){sunLuminance=coverage*sunApart.diffuse+sunApart.specular;}
  // The base material's diffuse, over the water, and what it takes of the ambient light.
  let indirect=translucentGiIrradiance(in.view,s.N,false);
  rgb+=coverage*(lit.diffuse+lambertDiffuse(s.rgb,s.metal,indirect,s.ao)+environmentLighting(s.rgb,s.metal,s.N,s.ao))+lit.specular;
${waterVolumeText(o, 'waterSunOf(in.view,s.N)', 'separate')}  rgb+=volume.luminance;
  sunLuminance+=volume.sunLuminance;
  // The sky's share, for the fog the image draws into textures of its own (\`fogSeparateMain\`).
  if(WATER_SKY_SHARE){skyShare=volume.skyShare;}
 }
`

/** The cloud shade, the surface the composite reads, and the entry `fsWater`. The water is laid unfogged: the fog is laid over the image after the water, as the sequence of the sky and the fog has it (`encodeAfterWater`). */
const waterFragmentTailWgsl = (shade: CloudVertexText) => ` // The unlit view keeps what it emits.
 if(!unlit&&!held&&lightView==0u&&!(${fogFreeFlag('flags')})){${shade.apply}${
   shade.through &&
   `
  if(WATER_SKY_SHARE&&any(skyShare>vec3f(0.0))){${shade.through}}`
 }}
 // What the composite reads of the water: its surface, and that there is water (specular alpha). Only the surface colour is held
 // to the greatest emission; the separated sun and the reflection are written whole, as they are added. The water
 // is an opaque surface of the image: its alpha, the share of the background it leaves visible, is 0 — 1 and
 // black where its object is held out (\`holdoutPrimitive\`), where it is no water for the composite either.
 let f0=surfaceF0(s.rgb,s.metal);
 let sun=vec4f(preExposed(sunLuminance),1.0);
 let color=vec4f(select(preExposedClipped(rgb),vec3f(0.0),held),select(0.0,1.0,held));
 if(WATER_SKY_SHARE&&any(skyShare>vec3f(0.0))){return WaterOut(color,s.request,vec4f(s.N,skyShareRough(f0,s.rough)),skySharePack(f0,skyShare),sun);}
 var normal=s.N;
 var flag=1.0;
 if(WATER_STEADY_BED){
  // Where the bed's colour was read, off the pixel, in the normal's length: at the pixel's own place between four texels, told too.
  if(water.refraction.w!=0.0&&seen.bend>0.0){normal=withPlace(s.N,seen.place);}
  flag=waterFlag(seen.bend);
 }
 return WaterOut(color,s.request,vec4f(normal,s.rough),waterSpecularBytes(vec4f(f0,select(flag,0.0,unlit||held))),sun);
}
@fragment fn fsWater(in:VSOut,@builtin(front_facing) front:bool)->WaterOut{${shade.entry}
 return waterFragment(in,front);
}
`

/** The reflection composite entry `fsWaterComposite`. */
const waterCompositeWgsl =
  () => `// The reflection composite (fsWaterComposite), drawn over the water's tiles or the whole target: the
// reflection of the water's surface — its normal, roughness and reflectance as the shading wrote
// them —, weighed on its reflectance (\`surfaceReflection\`), faded in over the first 50 cm of water
// above the scene (to hide the triangles at the shore), added over the water, with the separated sun. A
// pixel that is no water, or whose scene without the water is not behind it, draws nothing.
@fragment fn fsWaterComposite(@builtin(position) position:vec4f)->@location(0) vec4f{
 let size=uni.viewport;
 // Held to the view: a derivative at its last pixel reads the texel past it.
 let at=min(vec2i(position.xy),vec2i(size)-1);
 let z=textureLoad(waterDepthTexture,at,0);
 let surfaceDepth=waterLinearDepth(position.xy,size,z);
 let slope=max(abs(dpdxFine(surfaceDepth)),abs(dpdyFine(surfaceDepth)));
 let specular=textureLoad(waterSpecular,at,0);
 if(specular.a==0u||(uni.viewFlags&${FLAG_UNLIT_VIEW | FLAG_DIAGNOSTIC_VIEW}u)!=0u){discard;}
 // The water the shading flagged is lit, of the physical model: what \`surfaceReflection\` asks before it reads the front layer.
 surfaceModel=${MODEL_FLAG.physical}u;
 let surface=textureLoad(waterNormals,at,0);
 let P=waterWorldAt(position.xy,size,surfaceDepth);
 let V=normalize(uni.camPos.xyz-P*uni.camPos.w);
 let behind=waterBehind(clamp(position.xy/size,water.bounds.xy,water.bounds.zw),surfaceDepth,slope);
 let delta=(behind.depth-surfaceDepth)*WATER_CM;
 if(delta<=0.0){discard;}
 let reflection=waterReflection(skyShareReflectance(specular,surface.w),abs(surface.w),normalize(surface.xyz),V,P,vec4f(position.xy,z,1.0));
 // The separated sun, already multiplied by its shadow (waterSunShadow.ts), in an image that keeps it apart.
 var sun=vec3f(0.0);
 if(water.filters.y!=0u){sun=textureLoad(waterSun,at,0).rgb;}
 return vec4f(preExposed(reflection*saturate(delta*0.02))+sun,1.0);
}
`

/** The depth-only entry `fsWaterDepth`. */
const waterDepthWgsl = (
  shade: CloudVertexText,
) => `// The water's depth alone (\`thinWaterDepthPrepass\`): the fragments the shading keeps.
@fragment fn fsWaterDepth(in:VSOut,@builtin(front_facing) front:bool){${shade.entry}
 let g=blendGrads(in);
 if(!waterKeeps(in,blendBase(in,g),front)){discard;}
}
`

/**
 * THE WATER'S FRAGMENT (`fsWater`), the colour of a pixel of thin water, written over the
 * scene (no blend: the scene behind is read from its copy, `waterVolume`): the surface lit by the
 * declared lights as a physical surface (its diffuse share under the coverage the base material has
 * over the water, `s.alpha`, its specular share whole), its ambient light and emission, the volume
 * (`waterVolume`, over the visibility the coverage leaves) over all; and writes the surface
 * the reflection composite reads (`WaterOut`). The reflection is no part of it: no image-based light of the
 * water is added here, the composite adds it (`fsWaterComposite`) from the transparents' front
 * layer (`surfaceReflection`: the traced radiance where the water is the front surface of its pixel,
 * else the field's), weighed on the surface's reflectance as every reflection is; `thinWaterReflection`
 * picks it (`water.modes.x`): none, the field alone (the captures and the sky), or the front layer. The sun of the volume is the
 * forward directional light (`directLights.forwardRank`), its colour times its light pattern and
 * the air's transmittance toward it, its shadow the shadow maps' (laid on the separated sun, `waterSunShadow.ts`). Under a view of the
 * lit image the water is lit as the view lights an opaque surface (`blendViewSurface`: the lighting view's grey, no specular, no
 * emission), and every view but the lighting one writes its term in place of the lit water (`waterViewText`).
 */
const waterStage = (o: StageOptions, exclusion: boolean, ripples: boolean, pyramid: boolean) =>
  wgslBlock(
    `WATER_STAGE_WGSL(${stageLabel(o)}${pyramid ? ', depth pyramid' : ''})`,
    [
      ...stageImports(o),
      WATER_VOLUME_WGSL(pyramid),
      SAMPLE_PLACE_WGSL,
      ENVIRONMENT_BRDF_WGSL,
      envBrdfF90,
      FULLSCREEN_VERTEX,
      SURFACE_F0_WGSL,
      SKY_SHARE_WGSL,
      BLEND_TO_EYE_WGSL,
      BLEND_PRE_EXPOSED_WGSL,
      modelFlag,
      BLEND_FRAGMENT_KEPT_WGSL,
      blendViewSurfaceWgsl(stageLobes(o), o.graphs),
      ...(exclusion ? [WATER_EXCLUSION_WGSL] : []),
      ...(ripples ? [RIPPLE_SURFACE_WGSL] : []),
    ],
    (exclusion ? WATER_CUT_TEXT : '') +
      waterKeepsText(exclusion) +
      WATER_LIGHT_HELPERS_TEXT +
      waterFragmentHeadText(ripples) +
      waterBedText(o) +
      waterViewText(o) +
      waterLitWgsl(o) +
      waterFragmentTailWgsl(o.shade) +
      waterCompositeWgsl() +
      waterDepthWgsl(o.shade),
  )

/**
 * The water stage of the blend module of `key` (`../shader.ts`): `fsWater`, the water's fragment (`waterStage`), on the lights split
 * as the transmissive layers' are, and the surface read as theirs (`stageSurface`). Only a scene with thin water holds it; the
 * module's text is otherwise what it was. The water casts no contact shadow ray of its own: its prologue is the
 * water's (`stagePrologue`), which sets no ask (`asksContact`), so its ray never marches, while its lights are
 * the module's (`scene`, as the transmissive stages' are, one text of the split term's functions in a module that holds
 * both); where the scene holds contact shadows, the water's light block holds the code. With `pyramid` the bent ray looks at the depth
 * pyramid, which the reflection's group then binds (`waterMet`).
 */
export const waterWgsl = (
  key: Partial<ContractKey>,
  graphs?: readonly SurfaceProgram[],
  reads: VertexReads = NO_VERTEX_READS,
  marks = false,
  scene: TranslucentScene = DEFAULT_TRANSLUCENT_SCENE,
  exclusion = false,
  ripples = false,
  pyramid = false,
) => {
  const lit = translucentLitKey(key, scene)
  const o = stageOptions(lit, graphs, reads, marks)
  return wgslBlock(
    `waterWgsl(${stageLabel(o)}${exclusion ? ', exclusion volumes' : ''}${ripples ? ', ripples' : ''}${pyramid ? ', depth pyramid' : ''})`,
    [
      stageSurface(stageLobes(o), graphs),
      declaredLightingSplitWgsl(lit, true),
      waterStage(o, exclusion, ripples, pyramid),
    ],
    '',
  )
}
