import { wgslBlock, wgslStruct } from '../../../../math/src/wgsl/decl.ts'
import { interleavedGradientNoise } from '../../../../math/src/wgsl/sampling.ts'
import { REFLECTION_FATE_WGSL } from '../../lighting/reflections/censusWgsl.ts'
import { REFLECTION_CONSTANTS_WGSL } from '../../lighting/reflections/constantsWgsl.ts'
import {
  RADIANCE_ANSWER,
  REFLECTION_LOBE_WGSL,
  REFLECTION_MET_SHARE_WGSL,
} from '../../lighting/reflections/field.ts'
import { REFLECTION_REACH_WGSL } from '../../lighting/reflections/reach.ts'
import {
  reflectionFieldWgsl,
  reflectionSurfaceHitWgsl,
} from '../../lighting/reflections/trace/traceBindings.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'

/** What the scene stage answers (`reflectionSceneTrace`, here and in `sceneTraceHardware.ts`): the ray's answer, and whether it left the scene. */
export const REFLECTION_SCENE_TRACE_RESULT = wgslStruct(
  'ReflectionSceneTrace',
  [RADIANCE_ANSWER],
  'struct ReflectionSceneTrace{answer:RadianceAnswer,open:bool,}',
)

/** The march's step factor, where it begins and the march itself. */
const MARCH_WGSL = `/** The factor of the march's step: drawn between \`REFLECTION_STEP_DITHER\` and its reciprocal by the pixel's noise of
 *  this image, and 1 for a ray whose cone (\`cone\`, radians) spans \`REFLECTION_STEP_DITHER_CONE\`. */
fn reflectionStepFactor(coord:vec2u,cone:f32)->f32{
 let drawn=mix(REFLECTION_STEP_DITHER,1.0/REFLECTION_STEP_DITHER,interleavedGradientNoise(vec2f(coord),f32(reflectionView.temporal.y)));
 return mix(drawn,1.0,saturate(cone/REFLECTION_STEP_DITHER_CONE));
}
/** Where the march of the ray from \`P\` along \`R\` begins, centimetres from the point the ray leaves the surface at: the
 *  screen having stopped knowing it at \`begin\` metres, less \`REFLECTION_PULLBACK\` half voxels of the clipmap that holds
 *  that point, from 0 on. */
fn reflectionMarchStart(P:vec3f,R:vec3f,begin:f32)->f32{
 let there=begin*REFLECTION_CENTIMETRES;
 let halfVoxel=gdfView.centerExtent[gdfClipmapAt(gdfTranslated(P*REFLECTION_CENTIMETRES)+R*there)].w*gdfView.texel;
 return max(there-REFLECTION_PULLBACK*halfVoxel,0.0);
}
/** The ray from \`P\` along \`R\` marched through the field from \`begin\` (\`reflectionMarchStart\`) over \`reach\` metres, from the
 *  point it leaves the surface at, \`bias\` metres along itself: the hit time in centimetres from that point, -1 where it met
 *  nothing, the clipmap and the steps taken. */
fn reflectionMarch(P:vec3f,R:vec3f,begin:f32,reach:f32,coord:vec2u,cone:f32)->GdfTraceResult{
 let start=(P+R*reflectionView.reach.x)*REFLECTION_CENTIMETRES;
 return gdfTraceRay(start,R,begin,reach*REFLECTION_CENTIMETRES,reflectionStepFactor(coord,cone),false,false,coord,0.0);
}`

/** The answer of a march that met a surface, and where the screen's far trace begins. */
const HIT_WGSL = `/** The answer of a march that met a surface at \`marched\`: the cache's light there, fogged along the ray or the lit
 *  image where it agrees (\`reflectionSeenAt\`), read with the ray's cone angle \`cone\` — where no card gave any light, a hit at the march's distance lit all
 *  the same (\`reflectionUncarded\`, at the field's face). \`bias\` is the metres the march began from \`P\` along \`R\`. */
var<private> reflectionHitCarded:bool;
fn reflectionHitAnswer(P:vec3f,lobe:ReflectionLobe,marched:GdfTraceResult,bias:f32,coord:vec2u,cone:f32)->RadianceAnswer{
 let spread=reflectionHitSpread(cone);
 let origin=(P+lobe.R*bias)*REFLECTION_CENTIMETRES;
 let surface=scGlobalHit(origin,lobe.R,marched,spread,false,-1.0,reflectionDone(REFLECTION_HI_RES_SURFACE),coord);
 let at=(origin+lobe.R*marched.hitTime)/REFLECTION_CENTIMETRES;
 let distanceOf=bias+marched.hitTime/REFLECTION_CENTIMETRES;
 reflectionHitCarded=surface.valid;
 if(!surface.valid){return RadianceAnswer(reflectionUncarded(at,surface.face,coord),true,distanceOf);}
 return RadianceAnswer(reflectionSeenAt(surface.radiance,at,surface.face,coord),true,distanceOf);
}
/** The screen's answer to a ray the screen stage left here having met a surface \`begin\` metres along it (\`reflectionScreenMet\`), where the march did not vouch for that surface: it met nothing there, nothing within two voxels of it (a mesh too small for its clipmap,
 *  one whose field is not composited yet), or no card lights what it met. What the fields and the cards hold is the scene's, so that a reflection does not follow the camera; the rest stays what the screen shows.
 *  The lit image where it holds the point, its \`w\` its share of the ray — one, its vignette near the screen's border, 0 where it does
 *  not hold it, the march's answer then standing. */
fn reflectionMetAnswers(P:vec3f,N:vec3f,R:vec3f,begin:f32,coord:vec2u)->vec4f{
 let at=P+N*reflectionRayBias(P,N)+R*begin;
 return reflectionLitHolds(at,viewToEye(at),reflectionEdgeNoise(coord));
}
/** Puts the screen's answer in \`answer\` where it holds the whole ray (\`reflectionMetAnswers\`): the ray is settled, the triangles have
 *  nothing to add past what the screen met. Where it holds a share of it, near the screen's border, the share is kept for the stage's end
 *  to blend with what the stage answers (\`reflectionMetBlend\`), and the march's answer stands meanwhile — never a coin toss between the
 *  two. */
fn reflectionMetAnswer(answer:ptr<function,RadianceAnswer>,P:vec3f,N:vec3f,R:vec3f,begin:f32,coord:vec2u)->bool{
 let held=reflectionMetAnswers(P,N,R,begin,coord);
 if(held.w<=0.0){return false;}
 if(held.w<1.0){
  reflectionMetShare=held.w;
  reflectionMetLight=reflectionClampRay(held.rgb);
  reflectionMetAt=begin;
  return false;
 }
 *answer=RadianceAnswer(reflectionClampRay(held.rgb),true,begin);
 reflectionNearAt=-1.0;
 return true;
}
fn reflectionMarchVouches(marched:GdfTraceResult,begin:f32,distanceOf:f32)->bool{
 return marched.hitTime>=0.0&&reflectionHitCarded&&distanceOf<=begin+4.0*gdfView.centerExtent[marched.clipmap].w*gdfView.texel/REFLECTION_CENTIMETRES;
}
/** Where the screen's far trace of a ray from \`P\` along \`R\` begins, metres along it, \`stop\` when it has none: where the ray leaves the outermost clipmap of the
 *  field, pulled back by the share of the trace a jittered step spans. */
fn reflectionDistantStart(P:vec3f,R:vec3f,stop:f32)->f32{
 if(gdfView.clipmaps==0u){return stop;}
 return gdfClipRayOutside(gdfTranslated(P*REFLECTION_CENTIMETRES),R,stop*REFLECTION_CENTIMETRES,reflectionView.scene.y).start/REFLECTION_CENTIMETRES;
}`

/** The scene stage: the march, the hit's answer and the fate the trace's census counts. */
const STAGE_WGSL = `/** Where the march of this thread's ray first came near a surface or met one, metres from its point; below zero where it did neither. */
var<private> reflectionNearAt:f32=-1.0;
fn reflectionSceneTrace(P:vec3f,N:vec3f,lobe:ReflectionLobe,begin:f32,coord:vec2u,cone:f32,firstPerson:bool)->ReflectionSceneTrace{
 let none=ReflectionSceneTrace(RadianceAnswer(vec3f(0.0),false,0.0),false);
 reflectionFate=REFLECTION_FATE_NO_FIELD;
 reflectionWork=0u;
 if(gdfView.clipmaps==0u){
  // No field yet, or none: what the screen met stays what the screen shows.
  var met=none.answer;
  if(reflectionScreenMet&&reflectionMetAnswer(&met,P,N,lobe.R,begin,coord)){
   reflectionFate=REFLECTION_FATE_HIT;
   return ReflectionSceneTrace(met,false);
  }
  return none;
 }
 let bias=reflectionView.reach.x;
 let far=reflectionFar();
 let reach=far-bias;
 // A ray the screen followed to the longest ray has nothing left to march: it leaves the scene, as a march that met nothing.
 if(reach<=max(begin-bias,0.0)){reflectionFate=REFLECTION_FATE_BOUND;return ReflectionSceneTrace(none.answer,true);}
 // With the scene traces off nothing is marched: the ray goes whole to what lies past the scene.
 var answer=RadianceAnswer(vec3f(0.0),false,far);
 var open=true;
 reflectionOrigin=P;
 if(reflectionDone(REFLECTION_SCENE_TRACES)){
  let start=reflectionMarchStart(P,lobe.R,begin);
  let marched=reflectionMarch(P,lobe.R,start,reach,coord,cone);
  reflectionWork=marched.steps;
  let nearest=select(marched.hitTime,marched.nearTime,marched.nearTime>=0.0&&(marched.hitTime<0.0||marched.nearTime<marched.hitTime));
  reflectionNearAt=select(-1.0,bias+nearest/REFLECTION_CENTIMETRES,nearest>=0.0);
  // @cut march -> ReflectionSceneTrace(answer,open) keep: if(f32(marched.hitTime)+f32(marched.steps)+f32(marched.clipmap)+f32(start)+f32(bias)+f32(P.x)+f32(lobe.R.x)+f32(begin)<-1e30){textureStore(traceOut,vec2i(coord),vec4u(1u));}
  if(marched.hitTime>=0.0){
   // The march met a surface: the cache gives its light; one it holds none of is lit all the same (reflectionUncarded).
   answer=reflectionHitAnswer(P,lobe,marched,bias,coord,cone);
   open=false;
  }
  if(reflectionScreenMet&&!reflectionMarchVouches(marched,begin,answer.distance)&&reflectionMetAnswer(&answer,P,N,lobe.R,begin,coord)){open=false;}
 }
 // @cut hit -> ReflectionSceneTrace(answer,open) keep: if(f32(answer.color.x)+f32(answer.distance)+select(0.0,1.0,answer.hit)+select(0.0,1.0,open)+f32(reflectionWork)<-1e30){textureStore(traceOut,vec2i(coord),vec4u(1u));}
 reflectionFate=select(REFLECTION_FATE_OPEN,REFLECTION_FATE_HIT,answer.hit);
 return ReflectionSceneTrace(answer,open);
}`

/**
 * The scene's answer to a reflection (`reflectionSceneTrace`), where the screen did not give one: a ray marched
 * through the global distance field (`gdfTrace`, `../../lighting/distanceField/globalTraceWgsl.ts`), then, where it meets a
 * surface, the light of that surface read in the surface cache's final lighting (`scGlobalHit`, `../../lighting/surfaceCache/hitWgsl.ts`), or
 * the lit image where it agrees with the depth (`reflectionSeenAt`, `rayLightWgsl.ts`). One ray a call, cast this
 * image, kept nowhere, by the trace's scene stage alone (`trace/trace.ts`), over its own group's field and cache
 * (`reflectionFieldWgsl`, `reflectionSurfaceHitWgsl`). The ray leaves the surface along itself by `surfaceBias`; it goes no
 * further than the longest ray (`reflectionFar`).
 *
 * THE MARCH (`reflectionMarch`) begins where the screen stopped knowing the ray (`begin`, the distance the screen stage stored for it,
 * `reflectionTraceDistance`), less four half voxels of the
 * clipmap that holds that point, so that it starts outside the surface and the expansion of the surfaces works; it
 * expands the surface by the largest distance read so far, not by the ray's time, and steps the distance times a
 * factor drawn about 1 (`reflectionStepFactor`) near a mirror, whose noise spreads the stepping artefacts, and whole
 * for a wide cone.
 *
 * THE HIT is the first surface the march meets, opaque: the ray stops there whole. Its light is the cache's, read at
 * the point with the cone's footprint (the lobe's, and the pixel's at the eye) for the radius: where no card of
 * the placements near the hit gave any weight, the hit, at the march's distance, is lit all the same (`reflectionUncarded`,
 * `rayLightWgsl.ts`: the lit image where it holds the point, else the light every surface takes at the field's face — the environment's
 * irradiance over π and the sky light's diffuse light — by the average albedo), never the black that drew every mesh no card covers
 * there as a hole.
 *
 * What a ray answers is its surface's radiance, whether it hit one, and the distance of the
 * first from `P`; nothing where it hits nothing, or where the scene has no field. `open`: whether the
 * march saw the ray leave the scene, to the longest ray or the scene's edge; also a ray the screen followed to the longest ray; not with no field to march.
 * `firstPerson`, whether the ray is cast from a first-person pixel, is the triangles' version's to read (`sceneTraceHardware.ts`): the field holds
 * no stand-in of a first-person object apart to leave out.
 * How the ray ended and the steps its march took are left in `reflectionFate` and `reflectionWork` (`censusWgsl.ts`),
 * for the trace's census to count.
 */
export const reflectionSceneTraceWgsl = (light: LightAtlasFormat, filterableMip: boolean) =>
  wgslBlock(
    `REFLECTION_SCENE_TRACE_WGSL(${light},${filterableMip})`,
    [
      REFLECTION_LOBE_WGSL,
      REFLECTION_CONSTANTS_WGSL,
      REFLECTION_REACH_WGSL,
      REFLECTION_FATE_WGSL,
      reflectionFieldWgsl(filterableMip),
      reflectionSurfaceHitWgsl(light, filterableMip),
      RADIANCE_ANSWER,
      REFLECTION_MET_SHARE_WGSL,
      REFLECTION_SCENE_TRACE_RESULT,
      interleavedGradientNoise,
    ],
    [MARCH_WGSL, HIT_WGSL, STAGE_WGSL].join('\n'),
  )
