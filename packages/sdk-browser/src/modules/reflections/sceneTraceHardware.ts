import {
  NO_SCENE_MASKS,
  sceneMaskKey,
  type SceneMaskPrograms,
} from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { octDecode, octEncode } from '../../../../math/src/wgsl/octahedral.ts'
import { sceneMaskWgsl } from '../../lighting/rays/sceneTrace/sceneMaskWgsl.ts'
import { sceneTraceWgsl } from '../../lighting/rays/sceneTrace/sceneTraceWgsl.ts'
import {
  surfaceHitImprintsWgsl,
  type SurfaceHitBindings,
} from '../../lighting/surfaceAtlas/hitWgsl.ts'
import type { LightAtlasFormat } from '../../gpu/core/lightAtlasFormat.ts'
import { REFLECTION_FATE_WGSL } from '../../lighting/reflections/censusWgsl.ts'
import { REFLECTION_CONSTANTS_WGSL } from '../../lighting/reflections/constantsWgsl.ts'
import { RADIANCE_ANSWER, REFLECTION_LOBE_WGSL } from '../../lighting/reflections/field.ts'
import { REFLECTION_SCENE_TRACE_RESULT } from './sceneTrace.ts'
import {
  REFLECTION_HARDWARE_SCENE,
  REFLECTION_HIT_BINDINGS,
  REFLECTION_TRACE_BINDINGS,
} from '../../lighting/reflections/trace/traceBindings.ts'
import { reflectionHitWords } from '../../lighting/reflections/grids.ts'
import {
  HIT_LIGHT_WGSL,
  REFLECTION_HIT_SHADED,
  REFLECTION_HIT_MATERIAL_WORD,
  REFLECTION_HIT_MOVER,
} from '../../lighting/rays/hit/constants.ts'
import {
  REFLECTION_HIT_OWN,
  REFLECTION_HIT_SUN,
  REFLECTION_HIT_SUN_ASIDE,
  REFLECTION_HIT_SUN_KNOWN,
  REFLECTION_HIT_SUN_WGSL,
} from './hitSunWgsl.ts'
import { LIT_MATERIAL_WGSL } from '../../lighting/rays/hit/pathWgsl.ts'

/** The bit of a hit's first word in the hits' buffer that says the trace met a triangle. */
const REFLECTION_HIT_FOUND = 1
/** The shift of the steps the walk took in that word, above that bit. */
const REFLECTION_HIT_STEPS_SHIFT = 1
/** The bits of that word the steps may fill: under the marks of a hit the hit shading lights again (`REFLECTION_HIT_SHADED`, `REFLECTION_HIT_MOVER`,
 *  `../../lighting/rays/hit/constants.ts`) and the light of its own of one no imprint lights (`REFLECTION_HIT_OWN`), which a walk however long never sets. */
const REFLECTION_HIT_STEPS_MASK =
  ~(REFLECTION_HIT_SHADED | REFLECTION_HIT_MOVER | REFLECTION_HIT_OWN) >>> 0
/** The layers a mirror ray meets through the triangles: no translucent primitive but the panes the imprints hold (`stLeavesOut`). */
const MIRROR_LAYERS = 'ST_SKIP_TRANSLUCENT|ST_MEET_CARDED'

/** The hits' buffer the trace keeps the triangles its rays met in, for the answer to read (`reflectionHitWords` words a grid texel), the record
 *  the ray the answer is given keeps its triangle in (`reflectionRecordOf`), and the triangle a record keeps where its walk found one
 *  (`reflectionHitRecord`): the answer's, and the marking's of the blocks whose pixels cast their own rays (`trace/ownRaysWgsl.ts`). */
const HITS_DECLARATION = `const REFLECTION_HIT_FOUND:u32=${REFLECTION_HIT_FOUND}u;
const REFLECTION_HIT_STEPS_SHIFT:u32=${REFLECTION_HIT_STEPS_SHIFT}u;
@group(0) @binding(${REFLECTION_TRACE_BINDINGS.hits}) var<storage,read_write> reflectionHits:array<u32>;
/** Whether the ray the stage answers is a pixel's own (traceOwnAnswerAt, set by its kernel): the stage's coord is then its pixel, which seeds the
 *  answer's draws, and the triangle it met lies in its block's record (reflectionRecordOf). */
var<private> reflectionOwnRay:bool=false;
/** The first word of the record of the hits' buffer the triangle the ray of coord met lies in: its grid texel's, its block's for a pixel's own ray. */
fn reflectionRecordOf(coord:vec2u)->u32{
 return reflectionHitAt(reflectionTexelOf(coord));
}
/** The grid texel whose record the ray of coord reads: its own, its block's for a pixel's own ray. */
fn reflectionTexelOf(coord:vec2u)->vec2u{
 if(reflectionOwnRay){return coord/reflectionBlock();}
 return coord;
}
/** The triangle the record at word at of the hits' buffer keeps, its first word's found bit set (REFLECTION_HIT_FOUND): its distance, its normal
 *  and its object, as reflectionSceneHitStore wrote them. */
fn reflectionHitRecord(at:u32)->StHit{
 var hit:StHit;
 hit.hit=true;
 hit.distance=bitcast<f32>(reflectionHits[at+1u]);
 hit.normal=octDecode(unpack2x16snorm(reflectionHits[at+2u]));
 hit.object=reflectionHits[at+3u];
 return hit;
}`

/** `reflectionDistantStart`: where the screen's far trace of a ray the scene's triangles missed begins: where the ray leaves the sphere of the
 *  scene trace's culling radius (`stParams.cullRadius`) about the eye, `32/31` of the exit less `1/31` of the trace's length, from the
 *  surface itself where it is outside the sphere. The stage lists it (`reflectionSceneTraceHardwareWgsl`): the scene trace it lists
 *  declares `stParams`, its program the view (`view`). */
const DISTANT_START_WGSL = wgslFn(
  'reflectionDistantStart',
  [],
  `fn reflectionDistantStart(P:vec3f,R:vec3f,stop:f32)->f32{
 let local=P-view.display.yzw;
 let radius=stParams.cullRadius;
 let along=dot(R,local);
 let discriminant=along*along-(dot(local,local)-radius*radius);
 if(discriminant<0.0){return 0.0;}
 let root=sqrt(discriminant);
 let exit=root-along;
 if(!(-along-root<0.0&&exit>0.0)){return 0.0;}
 return max(32.0/31.0*exit-stop/31.0,0.0);
}`,
)

/** The scene trace of the mirror rays, which walks the placement tree by the blocks joined for them (`joinSceneBlocks`, `trace/traceEncode.ts`). */
const mirrorTraceWgsl = ({ posed }: SceneMaskPrograms) =>
  sceneTraceWgsl(REFLECTION_HARDWARE_SCENE.group, REFLECTION_HARDWARE_SCENE.first, {
    posed,
    blocks: true,
  })

/** What the two kernels of the rays write in the hits' buffer: the triangle each meets, then what the ray to the sun of its hit met; `lit` under the hit shading, whose blocks the program lists,
 *  as the scene trace's and the ray (`reflectionSceneRayOf`). */
const reflectionSceneHitsWgsl = (lit: boolean) =>
  wgslBlock(
    `REFLECTION_SCENE_HITS_WGSL${lit ? '(lit)' : ''}`,
    [octDecode, octEncode, REFLECTION_HIT_SUN_WGSL],
    `${HITS_DECLARATION}
/** The first word of the record of the texel coord in the hits' buffer. */
fn reflectionHitAt(coord:vec2u)->u32{return (coord.y*reflectionGridSize().x+coord.x)*${reflectionHitWords(lit)}u;}
/** The ray to the sun of the hit the record of the grid texel coord holds (the kernel traceSceneSun), where it casts one (reflectionCastsToSun): what it met put in the
 *  record's marks. A pass of its own: the walk of the mirror's rays holds no other. */
fn reflectionSceneSunStore(P:vec3f,N:vec3f,R:vec3f,begin:f32,coord:vec2u,firstPerson:bool){
 let at=reflectionHitAt(coord);
 let record=reflectionHits[at];
 if(!reflectionCastsToSun(record,coord)){return;}
 let far=reflectionHits[at+1u];
 let ray=reflectionSceneRayOf(P,N,R,begin,firstPerson);
 let met=stTrace(reflectionSunRay(ray.origin-view.display.yzw+R*bitcast<f32>(far),octDecode(unpack2x16snorm(reflectionHits[at+2u]))));
 // The steps of this walk over the mirror ray's own.
 let steps=min(((record&${REFLECTION_HIT_STEPS_MASK}u)>>REFLECTION_HIT_STEPS_SHIFT)+stSteps,${REFLECTION_HIT_STEPS_MASK}u>>REFLECTION_HIT_STEPS_SHIFT);
 reflectionHits[at]=(select(record,record&~${REFLECTION_HIT_SUN}u,met.hit||!stComplete)&~(${REFLECTION_HIT_STEPS_MASK & ~1}u))|(steps<<REFLECTION_HIT_STEPS_SHIFT)|${REFLECTION_HIT_SUN_KNOWN}u;
}
/** The trace of the ray of grid texel coord (the kernel traceSceneHit): the triangle it meets kept in the hits' buffer, its walk whole — every ray
 *  given to the triangles is theirs alone to answer (\`reflectionTrianglesWhole\`, \`trace/trace.ts\`). A ray that has nothing to trace keeps no hit. */
fn reflectionSceneHitStore(P:vec3f,N:vec3f,R:vec3f,begin:f32,coord:vec2u,firstPerson:bool){
 let ray=reflectionSceneRayOf(P,N,R,begin,firstPerson);
 var hit:StHit;
 hit.normal=vec3f(0.0);
 hit.object=0xffffffffu;
 var steps=0u;
 var own=0u;
 if(ray.go){
  hit=stTrace(StRay(ray.origin-view.display.yzw,R,ray.start,ray.far,ray.flags));
  steps=stSteps;
  ${lit ? 'if(!hitLightOn())' : ''}{own=reflectionHitOwnLight(ray.origin+R*hit.distance,hit);}
 }
 let at=reflectionHitAt(coord);
 steps=min(steps,${REFLECTION_HIT_STEPS_MASK}u>>REFLECTION_HIT_STEPS_SHIFT);
 let distance=bitcast<u32>(hit.distance);
 own=reflectionSunKept(ray.origin+R*hit.distance,own,distance,reflectionHits[at+3u]==hit.object,reflectionHits[at],reflectionHits[at+1u],coord);
 reflectionHits[at]=select(0u,REFLECTION_HIT_FOUND,hit.hit)|own|select(steps<<REFLECTION_HIT_STEPS_SHIFT,0u,(own&${REFLECTION_HIT_SUN_ASIDE}u)!=0u);
 // A hit the sun is asked for says the image it is of: its neighbours read it.
 reflectionHits[at+1u]=select(distance,reflectionSunStamp(distance),(own&${REFLECTION_HIT_SUN | REFLECTION_HIT_SUN_KNOWN}u)!=0u);
 reflectionHits[at+2u]=pack2x16snorm(octEncode(hit.normal));
 reflectionHits[at+3u]=hit.object;${
   lit
     ? `
 if(hit.hit){
  reflectionHits[at+${REFLECTION_HIT_MATERIAL_WORD}u]=litMaterialKey(hit.placement,hit.record);
  // A translucent surface the path goes through is lit by the hit shading whatever the cache gives it.
  if(hitLightOn()&&hitLightRefractions()>0u&&litTranslucent(hit.placement,hit.record)){reflectionHits[at]|=${REFLECTION_HIT_SHADED}u;}
 }`
     : ''
 }
}`,
  )

/**
 * The scene's answer to a sharp ray (`reflectionSceneTrace`, answering what `sceneTrace.ts`'s does) where the scene has acceleration
 * structures: the ray the ray generation sent whole to the triangles (`reflectionTrianglesWhole`, `trace/trace.ts`), traced against the primitives'
 * triangles from its start (`../../lighting/rays/sceneTrace/sceneTraceWgsl.ts`, in group `REFLECTION_HARDWARE_SCENE.group`), the light of the
 * triangle it meets the lit image's where the image shows that point, else read in the surface atlas's final lighting from the imprints of the
 * placement it met (`scHitPlacement`, `scEvaluateMeshImprints`, `../../lighting/surfaceAtlas/hitWgsl.ts`, in group 0 with the feedback the finer page
 * a cone would have read is asked by). The ray is taken to the eye's frame the scene trace works in (`view.display.yzw`).
 *
 * THE RAY starts at the surface `P` moved along its normal `N` by `ReflectionView.hardware.y` as far as the ray leans on it
 * (`saturate(N·R)`). It runs from where the screen stopped knowing it (`begin`), `hardware.x` at least, to the longest ray
 * (`reflectionFar`), `hardware.x` at least; where it has something to trace, its start is pulled back by `hardware.z`, never before
 * `hardware.x`. The translucent primitives are passed (met, with the hit shading's refraction events, which light them), but for those whose surface
 * stands in the imprints (`ST_MEET_CARDED`, `stLeavesOut`): the field stops a ray on a pane and so does a trace through the triangles, or the imprints it
 * reads there, which hold the pane, would give a ray passed to the core behind it no light; the back faces of the primitives that are not two-sided are culled; a ray meets the stand-ins of first-person
 * objects (`ST_MEET_WORLD_SPACE`) unless it is cast from a first-person pixel (`firstPerson`), so that a mesh does not meet its other copy.
 * Its walk is whole: no other stage answers the ray, so none is left to fall back on.
 *
 * THE ANSWER: a hit takes the lit image's light of its point where the image shows that point (`reflectionLitHolds`: on the screen, its
 * depth there within the threshold, facing the eye, shown by the last image, inside the vignette), the screen being traced — no imprint read
 * where that light is whole; elsewhere the light the imprints of its placement hold at its point (`reflectionHardwareHit`), its normal facing
 * the ray, with the cone of the ray (`reflectionHitSpread`: the pixel's angle and the ray's `cone`) at the hit's distance for the radius and
 * `hardware.w` for the depth of a texel from the point, held to the ceiling of a ray, fogged, the lit image's blended in by its weight
 * (`reflectionSeenFrom`); a hit no imprint gives any light of takes the light an imprint-less surface is taken to give (`reflectionUncardedLight`,
 * `rayLightWgsl.ts`), a hit all the same, which the hit shading lights again where it runs. A ray that hits nothing leaves the scene
 * (`open`, the stage then looking at the screen past it and at the sky); a walk a bound ended answers what it found. How the ray ended
 * and the triangles it tested are left in `reflectionFate` and `reflectionWork`, as the march's are.
 *
 * THE TWO KERNELS: the trace and the answer are two passes over the rays sent whole to the triangles (and, a round a pixel, over the own rays
 * of the blocks on an outline, `trace/ownRaysWgsl.ts`, each keeping its triangle in its block's record once read), so that the trace — which reads the colour atlas of the masked surfaces (`rays/sceneTrace/sceneMaskWgsl.ts`) — and the
 * answer — which reads the surface atlas and the fog's cubemap — do not hold their sampled textures in one stage. `reflectionSceneHitStore` (the kernel `traceSceneHit`) casts the ray of a grid texel and keeps the triangle it met
 * in the hits' buffer at the texel (`reflectionHitWords` words: the found bit with the steps the walk took, the distance, the normal packed as two 16-bit octahedral coordinates and the object); `reflectionSceneTrace` (the kernel `traceScene`) reads it back (`reflectionRecordOf`) and answers.
 */
export const reflectionSceneTraceHardwareWgsl = (
  light: LightAtlasFormat,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  imprints: SurfaceHitBindings = REFLECTION_HIT_BINDINGS,
  lit = false,
) =>
  wgslBlock(
    `REFLECTION_SCENE_TRACE_HARDWARE_WGSL(${light},${sceneMaskKey(programs)}${imprints.visualize ? ',indirect' : ''}${lit ? ',lit' : ''})`,
    [
      octDecode,
      octEncode,
      REFLECTION_LOBE_WGSL,
      REFLECTION_CONSTANTS_WGSL,
      REFLECTION_FATE_WGSL,
      RADIANCE_ANSWER,
      REFLECTION_SCENE_TRACE_RESULT,
      ...(lit ? [HIT_LIGHT_WGSL, LIT_MATERIAL_WGSL] : []),
      surfaceHitImprintsWgsl(imprints, light),
      mirrorTraceWgsl(programs),
      sceneMaskWgsl(REFLECTION_HARDWARE_SCENE.group, REFLECTION_HARDWARE_SCENE.first, programs),
      DISTANT_START_WGSL,
      reflectionSceneHitsWgsl(lit),
    ],
    `/** The answer of a trace that met the triangle hit from origin along R: the light of the imprints of its placement, the lit image where none
 *  gives any, the screen is traced and it holds the point, else the light a surface no imprint lights is taken to give (reflectionHitOwn), seen as a
 *  surface the march met is (reflectionSeenAt), a hit. */
fn reflectionHardwareHit(origin:vec3f,R:vec3f,hit:StHit,coord:vec2u,cone:f32)->RadianceAnswer{
 let at=origin+R*hit.distance;
 // The lit image's light of the point the triangles met, where the image shows it and the screen is traced: read once, for what the hit shows
 // and for the mark below. A hit it lights whole reads no imprint${lit ? ', and is lit again only under the forced hit shading' : ''}.
 var held=vec4f(0.0);
 if(reflectionDone(REFLECTION_SCREEN_TRACES)){held=reflectionLitHolds(at,hit.normal,reflectionEdgeNoise(coord));}
 if(held.w>=1.0${lit ? '&&!hitLightForced()' : ''}){return RadianceAnswer(reflectionSeenFrom(vec3f(0.0),held,at,hit.normal),true,hit.distance);}
 let imprints=scPlacementMeshImprints(scHitPlacement(hit.object));
 let radius=reflectionHitSpread(cone)*hit.distance*REFLECTION_CENTIMETRES;
 let light=scEvaluateMeshImprints(imprints,at*REFLECTION_CENTIMETRES,hit.normal,radius,reflectionView.hardware.w,reflectionDone(REFLECTION_HI_RES_SURFACE),coord);
${
  lit
    ? ` // The hit the cache cannot light (or every hit, under the forced hit shading), where the lit image does not answer it whole, is lit again by the hit shading pass.
 if(hitLightOn()&&(hitLightForced()||(!light.valid&&held.w<1.0))){reflectionHits[reflectionRecordOf(coord)]|=${REFLECTION_HIT_SHADED}u;}
`
    : ''
} // A hit no imprint lights takes the light such a surface is taken to give, never black.
 var given=light.radiance;
 if(!light.valid){
  given=reflectionHitOwn(at,hit.normal,reflectionTexelOf(coord));
 }
 return RadianceAnswer(reflectionSeenFrom(given,held,at,hit.normal),true,hit.distance);
}
/** The ray a grid texel casts through the scene's triangles from the surface point P of normal N along R, the screen having stopped knowing it at begin: its origin, where it runs from and to (start, far), its flags, and whether it traces at all (go). */
struct ReflectionSceneRay{origin:vec3f,start:f32,far:f32,flags:u32,go:bool,}
fn reflectionSceneRayOf(P:vec3f,N:vec3f,R:vec3f,begin:f32,firstPerson:bool)->ReflectionSceneRay{
 let bias=reflectionView.hardware.x;
 var ray:ReflectionSceneRay;
 ray.far=max(reflectionFar(),bias);
 ray.go=max(begin,bias)<ray.far&&reflectionDone(REFLECTION_SCENE_TRACES);
 // Where it has something to trace, its start is pulled back by hardware.z, never before hardware.x.
 ray.start=max(max(begin,bias)-reflectionView.hardware.z,bias);
 ray.origin=P+N*(saturate(dot(N,R))*reflectionView.hardware.y);
 ray.flags=${lit ? `select(${MIRROR_LAYERS},ST_MEET_TRANSLUCENT,hitLightOn()&&hitLightRefractions()>0u)` : MIRROR_LAYERS}|ST_CULL_BACK|ST_MEET_CULLED|select(ST_MEET_WORLD_SPACE,0u,firstPerson);
 return ray;
}
fn reflectionSceneTrace(P:vec3f,N:vec3f,lobe:ReflectionLobe,begin:f32,coord:vec2u,cone:f32,firstPerson:bool)->ReflectionSceneTrace{
 reflectionWork=0u;
 let ray=reflectionSceneRayOf(P,N,lobe.R,begin,firstPerson);
 // A ray that reached the end of the longest ray goes whole to what lies past the scene.
 // @cut ray -> ReflectionSceneTrace(RadianceAnswer(vec3f(0.0),false,0.0),false) keep: if(f32(ray.origin.x)+f32(ray.start)+f32(ray.far)+f32(ray.flags)+select(0.0,1.0,ray.go)+f32(P.x)+f32(lobe.R.x)<-1e30){textureStore(traceOut,vec2i(coord),vec4u(1u));}
 var answer=RadianceAnswer(vec3f(0.0),false,ray.far);
 var open=true;
 reflectionOrigin=P;
 if(ray.go){
  let at=reflectionRecordOf(coord);
  let flags=reflectionHits[at];
  reflectionWork=select((flags&${REFLECTION_HIT_STEPS_MASK}u)>>REFLECTION_HIT_STEPS_SHIFT,0u,(flags&${REFLECTION_HIT_SUN_ASIDE}u)!=0u);
  if((flags&REFLECTION_HIT_FOUND)!=0u){
   let hit=reflectionHitRecord(at);
   // @cut found -> ReflectionSceneTrace(RadianceAnswer(vec3f(0.0),false,0.0),false) keep: if(f32(hit.distance)+f32(hit.normal.x)+f32(hit.object)+f32(flags)+f32(ray.origin.x)+f32(ray.start)+f32(P.x)<-1e30){textureStore(traceOut,vec2i(coord),vec4u(1u));}
   answer=reflectionHardwareHit(ray.origin,lobe.R,hit,coord,cone);
   open=false;
  }
 }
 // @cut hit -> ReflectionSceneTrace(answer,open) keep: if(f32(answer.color.x)+f32(answer.distance)+select(0.0,1.0,answer.hit)+select(0.0,1.0,open)+f32(reflectionWork)<-1e30){textureStore(traceOut,vec2i(coord),vec4u(1u));}
 reflectionFate=select(REFLECTION_FATE_OPEN,REFLECTION_FATE_HIT,answer.hit);
 return ReflectionSceneTrace(answer,open);
}`,
  )
