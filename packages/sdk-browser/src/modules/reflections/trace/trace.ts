import { REFLECTION_STAMP_REACH } from '../hitSunWgsl.ts'
import { TOON_TABLES_NONE_WGSL } from '../../../lighting/toon/tablesWgsl.ts'
import {
  NO_SCENE_MASKS,
  type SceneMaskPrograms,
} from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { directLightWgsl } from '../../../lighting/direct/lightWgsl.ts'
import { LOBES_DECODE_WGSL, LOBES_LIGHTING_WGSL } from '../../../lighting/direct/lobesWgsl.ts'
import { REFLECTION_SIDE } from '../../../lighting/reflections/constants.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'
import { bitMask, bitWord, lowBits, makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import { rand3dPcg16 } from '../../../../../math/src/wgsl/sampling.ts'
import {
  REFLECTION_LAYER_WGSL,
  REFLECTION_TILES_WGSL,
  REFLECTION_HIT_BINDINGS,
  REFLECTION_INDIRECT_BINDINGS,
  REFLECTION_TRACE_BINDINGS as B,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import {
  LIT_DIRECT_WGSL,
  LIT_FINISH_WGSL,
} from '../../../lighting/reflections/hitShading/litWgsl.ts'
import { REFLECTION_HIT_MOVER, type HitShadedMode } from '../../../lighting/rays/hit/constants.ts'
import { REFLECTION_GRID_FORMAT } from '../../../lighting/reflections/grids.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../../lighting/reflections/texelWgsl.ts'
import { REFLECTION_TEMPORAL_WGSL } from '../temporalWgsl.ts'
import { REFLECTION_RESOLVE_WGSL } from '../../../lighting/reflections/resolveWgsl.ts'
import { BILATERAL_HIT_NOISY_LIT, REFLECTION_BILATERAL_WGSL } from '../bilateralWgsl.ts'
import { REFLECTION_SAMPLE_WGSL } from '../../../lighting/reflections/sampleWgsl.ts'
import { REFLECTING_PIXEL_WGSL } from '../../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_STORED_RAY_WGSL } from '../../../lighting/reflections/storedRayWgsl.ts'
import { reflectionCensusWgsl } from '../../../lighting/reflections/censusWgsl.ts'
import {
  REFLECTION_GROUP,
  reflectionLightViewWgsl,
} from '../../../lighting/rays/view/viewLayout.ts'
import { REFLECTION_LOBE_RAYS_WGSL } from '../../../lighting/reflections/weight.ts'
import { REFLECTION_CLASSIFY_WGSL, REFLECTION_EMPTY_TILES_WGSL } from '../tiles.ts'
import { reflectionStagesWgsl } from '../../../lighting/reflections/wgsl.ts'
import { reflectionSceneTraceWgsl } from '../sceneTrace.ts'
import { reflectionSceneTraceHardwareWgsl } from '../sceneTraceHardware.ts'
import type { SceneCompaction } from '../../../lighting/rays/compactWgsl.ts'
import {
  REFLECTION_MESH_ANSWERED,
  REFLECTION_SCREEN_MET,
  reflectionMeshesWgsl,
} from './meshesWgsl.ts'
import { REFLECTION_OWN_RAYS_WGSL } from './ownRaysWgsl.ts'
import { REFLECTION_STAGE_VIEW_WGSL } from '../../../lighting/reflections/stageViewWgsl.ts'
import { WORD_LIGHT_FORMAT, type LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { isFirstPerson } from '../../../materials/surface/surfaceModel.ts'
import type { MarchLanes } from '../../../visibility/hiz/gpu/screenMarchLanes.ts'

/** The counting of the rays (`reflectionStatistics`): the two stages' tallies, which the kernels hold only where the project asks. */
const COUNTING = `/** The screen stage's tally of a ray (\`reflectionCensus\`): a hit of the screen, which answers it whole, or a miss left to the
 *  scene stage. */
fn countScreen(hit:bool){
 tallyAdd(select(REFLECTION_CENSUS_LEFT,REFLECTION_CENSUS_SCREEN,hit),1u);
}
/** The screen stage's tally of why a ray ended as it did (\`REFLECTION_SCREEN_ENDS\`, \`censusWgsl.ts\`), the words of the one reason it counts adding up to the rays cast.
 *  \`begun\` the cast, \`marched\` its march, \`hit\` whether the screen answered it, \`g\` the texel. A hit the screen refused is told by the checks
 *  \`reflectionSeenAnswer\` makes, in its order, from the same values. */
fn countScreenEnded(begun:ReflectionScreenTexel,marched:ScreenHit,hit:bool,g:vec2u){
 var why=REFLECTION_ENDED_ACCEPTED;
 if(!begun.aimed.live){
  why=REFLECTION_ENDED_SCREENS_OFF;
  if(reflectionView.traced.x==0u){why=REFLECTION_ENDED_NO_TRACE;}
  else if(!reflectionOriginOnScreen(begun.own.P,begun.own.topN,begun.aimed.bias)){why=REFLECTION_ENDED_NO_ORIGIN;}
 }else if(!hit){
  if(marched.t<0.0){
   // The walk's misses: past the end of its span (its above is the end, or it never walked), out of iterations, else behind a surface.
   why=REFLECTION_ENDED_BEHIND;
   if(marched.steps>=reflectionView.scene.x){why=REFLECTION_ENDED_EXHAUSTED;}
   if(marched.steps==0u||marched.above>=begun.aimed.ray.end){why=REFLECTION_ENDED_LEFT_SCREEN;}
  }else if(marched.plane.x<=0.0){why=REFLECTION_ENDED_REJ_PLANE;}
  else{
   let H=begun.aimed.ray.o+begun.aimed.ray.d*marched.t;
   let depth=reflectionPlaneDepth(H.xy,marched.pixel,marched.plane);
   let past=reflectionPast(worldAt(H.xy,depth),H.xy,depth);
   let noise=reflectionEdgeNoise(g);
   why=REFLECTION_ENDED_REJ_HISTORY;
   if(reflectionScreenMet){why=REFLECTION_ENDED_REJ_FIELD;}
   else if(!past.valid){why=REFLECTION_ENDED_REJ_PAST;}
   else if(reflectionHitVignette(H.xy,past.pixel)<noise){why=REFLECTION_ENDED_REJ_VIGNETTE;}
  }
 }
 tallyAdd(REFLECTION_CENSUS_ENDED+why,1u);
 // Why the march's misses ended as they did: where behind the surface (\`screenMarchStop\`, kept by the march when it ends behind one; the rays the walk gave up
 // for want of lanes ended behind none and are in no bucket), and whether a ray that left the screen ever stepped.
 if(why==REFLECTION_ENDED_BEHIND&&screenMarchStop.x>=1.0){
  let gap=screenMarchStop.x;
  tallyAdd(REFLECTION_CENSUS_BEHIND_GAP+select(select(select(0u,1u,gap>=2.0),2u,gap>=8.0),3u,gap>=32.0),1u);
  tallyAdd(REFLECTION_CENSUS_BEHIND_MIP+min(u32(screenMarchStop.y),3u),1u);
  tallyAdd(REFLECTION_CENSUS_BEHIND_STEP+select(select(0u,1u,marched.steps>=4u),2u,marched.steps>=11u),1u);
 }
 if(why==REFLECTION_ENDED_LEFT_SCREEN){tallyAdd(REFLECTION_CENSUS_LEFT_SCREEN+select(1u,0u,marched.steps==0u),1u);}
}
/** The scene stage's tally of a ray: how its march through the field ended, and the steps it took where
 *  it marched. */
fn countScene(){
 tallyAdd(REFLECTION_CENSUS_FATES+reflectionFate,1u);
 if(reflectionFate!=REFLECTION_FATE_NO_FIELD&&reflectionFate!=REFLECTION_FATE_BOUND){
  tallyAdd(REFLECTION_CENSUS_WORK+censusWorkBucket(reflectionWork),1u);
  tallyAdd(REFLECTION_CENSUS_WORK_SUM,reflectionWork);
  tallyMax(REFLECTION_CENSUS_WORK_MAX,reflectionWork);
 }
}`

/** The words of the bits of a tracing tile's lanes. */
const TILE_WORDS = (REFLECTION_SIDE * REFLECTION_SIDE) / 32

/** The statements by which a workgroup of a tracing tile lists, in the list `list`, the entry `entry` of each of its lanes where `listed`, in
 *  the Z-order of the tile's texels (`reflectionZOrder`) so that neighbours in the list are neighbours on the screen: a bit each lane, the
 *  barrier `barrier` (which also orders the bits), the lane's rank among the lanes listed before it, one append of the group's count. */
const tileListed = (
  list: string,
  listed: string,
  entry: string,
  barrier: string,
) => ` let z=reflectionZOrder(local.xy);
 if(${listed}){atomicOr(&listedBits[bitWord(z)],bitMask(z));}
 ${barrier}
 var slot=countOneBits(atomicLoad(&listedBits[bitWord(z)])&lowBits(z&31u));
 for(var w=0u;w<bitWord(z);w++){slot+=countOneBits(atomicLoad(&listedBits[w]));}
 if(lane==0u){
  var n=0u;
  for(var w=0u;w<${TILE_WORDS}u;w++){n+=countOneBits(atomicLoad(&listedBits[w]));}
  if(n>0u){listedBase=${list}Append(n,${REFLECTION_SIDE * REFLECTION_SIDE}u);}
 }
 workgroupBarrier();
 if(${listed}){${list}.entries[listedBase+slot]=${entry};}`

/** What \`tileListed\` reads and writes, in the field's program alone, whose ray generation and screen stage list their tiles' rays. */
const TILE_LISTED_WGSL = `/** The lanes of a tracing tile's workgroup that list an entry (\`tileListed\`), a bit each along the Z-order curve of the tile's texels, and where
 *  the first of them lands in the list. */
var<workgroup> listedBits:array<atomic<u32>,${TILE_WORDS}>;
var<workgroup> listedBase:u32;
/** The place of the texel \`c\` of a tracing tile along the Z-order curve: the bits of its column and row interleaved, the column's lowest. */
fn reflectionZOrder(c:vec2u)->u32{
 var z=0u;
 for(var b=0u;b<${Math.log2(REFLECTION_SIDE)}u;b++){z|=(((c.x>>b)&1u)<<(2u*b))|(((c.y>>b)&1u)<<(2u*b+1u));}
 return z;
}`

/** The bindings, the drawing of a ray, the rule that sends one whole to the scene's triangles and the census the kernels share. */
const traceDeclarations = (
  statistics: boolean,
) => `@group(0) @binding(${B.lights}) var<storage,read> directLights:DirectLights;
@group(0) @binding(${B.traceOut}) var traceOut:texture_storage_2d<${REFLECTION_GRID_FORMAT},write>;
/** The two numbers a texel's ray is drawn from: the blue noise at the grid texel \`g\` and the image's turn. */
fn reflectionSampleAt(g:vec2u)->vec2f{return blueNoiseVec2(g,reflectionView.temporal.x);}
/** Whether this image sends rays whole to the scene's triangles: it traces them for the opaque layer (\`REFLECTION_SCENE_TRIANGLES\`). */
fn reflectionTrianglesRun()->bool{return REFLECTION_LAYER==0u&&reflectionDone(REFLECTION_SCENE_TRIANGLES);}
/** Whether the ray of the pixel \`own\` at grid texel \`g\` goes whole to the scene's triangles: this image sends rays to them
 *  (\`reflectionTrianglesRun\`) and they show its lobe sharp (\`reflectionShownSharp\`). What it meets is then theirs alone, so that the outline of
 *  a reflected shape is one stage's at every pixel and every image, never the screen's raster taking turns with them; the ray generation lists it
 *  for them (\`generateRays\`), the screen marches none of it and gives only its light, where the image shows the point the triangles met
 *  (\`reflectionLitHolds\`, \`../sceneTraceHardware.ts\`). A pixel's own ray goes to them by the same rule (\`traceOwnHitAt\`). */
fn reflectionTrianglesWhole(own:ReflectingPixel,g:vec2u)->bool{
 return reflectionTrianglesRun()&&reflectionShownSharp(own.P,own.top,g);
}
/** The ray the pixel \`own\` casts, drawn from \`u\` (\`reflectionCastRay\`), kept in the texel \`texel\` of the ray texture: its direction and its cone
 *  angle in half floats, the cone negative for a pixel of a first-person object, the pixel's depth beside them, its lowest bit whether the ray
 *  goes whole to the scene's triangles (\`whole\`, \`REFLECTION_RAY_WHOLE\`), and as far as the view's longest ray, which the probe cache
 *  shortens only for a ray not whole (cacheLimits). The one place a ray is drawn: a grid texel's (\`generateTexel\`) and a pixel's own (\`traceOwnHitAt\`). Its direction as the
 *  stages read it back (\`reflectionStoredRay\`). */
fn reflectionStoreRay(texel:vec2i,own:ReflectingPixel,u:vec2f,whole:bool)->vec3f{
 let ray=reflectionCastRay(own,u);
 let cone=reflectionCastCone(own,ray);
 let words=reflectionRayWords(ray.R,select(cone,-cone,isFirstPerson(own.flags)));
 textureStore(surfaceRays,texel,REFLECTION_RAY_DIRECTION,vec4u(words.x,0u,0u,0u));
 textureStore(surfaceRays,texel,REFLECTION_RAY_CONE,vec4u(words.y,0u,0u,0u));
 textureStore(surfaceRays,texel,REFLECTION_RAY_DEPTH,vec4u((bitcast<u32>(own.z)&~REFLECTION_RAY_WHOLE)|select(0u,REFLECTION_RAY_WHOLE,whole),0u,0u,0u));
 textureStore(surfaceRays,texel,REFLECTION_RAY_DISTANCE,vec4u(0u));
 return normalize(reflectionRayOf(words.x,words.y).xyz);
}
/** The ray the pixel \`own\` casts, drawn from \`u\`: the lobe it traces sampled (\`reflectionTopRay\`, through its top layer's
 *  roughness, about the normal of that top layer), a mirror's — a roughness under a thousandth — its reflection about it, no draw. */
fn reflectionCastRay(own:ReflectingPixel,u:vec2f)->ReflectionLobeRay{
 var ray=reflectionTopRay(own.topN,own.V,own.top,u);
 if(own.top<0.001){ray.R=reflect(-own.V,own.topN);}
 return ray;
}
/** The cone angle of the ray \`ray\` the pixel \`own\` casts: the inverse of the pdf of the ray it was drawn as
 *  (\`reflectionRayCone\`), the smallest angle for a mirror, whose ray is drawn from no distribution. */
fn reflectionCastCone(own:ReflectingPixel,ray:ReflectionLobeRay)->f32{
 if(own.top<0.001){return REFLECTION_MIN_CONE;}
 return reflectionRayCone(own.topN,own.V,ray.axis.xyz,vec2f(ray.along,ray.alpha),ray.R);
}
${statistics ? COUNTING : ''}`

/** The ray generation: the kernel \`generateRays\` and the texel it casts. */
const generateRaysWgsl =
  () => `/** The ray generation of grid texel \`g\` of the surface \`layer\`: the pixel of its block this image picks (\`reflectionPickedPixel\`) casts a ray where its
 *  lobe traces (\`reflectionPixelTraces\`), kept in the texel (\`reflectionStoreRay\`), sent whole to the scene's triangles where they show its lobe
 *  sharp this image (\`reflectionTrianglesWhole\`, which it returns); otherwise the texel keeps the pixel's depth negated, no ray. */
fn generateTexel(g:vec2u,layer:u32)->bool{
 let texel=vec2i(g);
 let coord=vec2i(reflectionPickedPixel(g));
 let flags=surfaceFlagsAt(coord);
 if(surfaceReflects(flags)&&reflectionPixelTraces(coord,flags)){
  let own=reflectingPixelAt(layer,coord,flags);
  let whole=reflectionTrianglesWhole(own,g);
  reflectionStoreRay(texel,own,reflectionSampleAt(g),whole);
  return whole;
 }
 textureStore(surfaceRays,texel,REFLECTION_RAY_DEPTH,vec4u(bitcast<u32>(-surfaceDepthAt(layer,coord)),0u,0u,0u));
 return false;
}
/** One thread a grid texel of a tracing tile (\`tiles.ts\`); the rays its group sends whole to the scene's triangles listed for them at once
 *  (\`triangleRaysOut\`, from their start: no other stage sees them), one append a group, on an image that sends them any (\`reflectionTrianglesRun\`). */
@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn generateRays(@builtin(workgroup_id) tile:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u,@builtin(local_invocation_index) lane:u32){
 let t=reflectionTileOf(tile,groups);
 if(t==REFLECTION_NO_TILE){return;}
 let id=reflectionTileOrigin(t)+local.xy;
 var whole=false;
 if(all(id<reflectionGridSize())){whole=generateTexel(id,REFLECTION_LAYER);}
 // Elsewhere no lane sends one: the listing's barriers and counts spared, the whole group leaving at once.
 if(!reflectionTrianglesRun()){return;}
${tileListed('triangleRaysOut', 'whole', 'vec2u(id.x|(id.y<<16u),0u)', 'workgroupBarrier();')}
}`

/** The screen stage's begin: what a thread keeps of its texel and the cast of its march. */
const SCREEN_BEGIN_WGSL = `/** A ray the screen stage missed: its pending entry — its texel and the distance its miss reached — and whether there is one. */
struct ReflectionMissed{entry:vec2u,missed:bool,}
/** What a thread keeps of the screen stage of its grid texel between the stage's begin and its end: whether the texel casts a ray the screen marches,
 *  the pixel that casts it, the ray the ray generation stored for it and the cast of its screen march (\`reflectionScreenBegin\`). */
struct ReflectionScreenTexel{valid:bool,own:ReflectingPixel,stored:ReflectionStoredRay,aimed:ReflectionScreenCast,}
fn reflectionScreenTexelNone()->ReflectionScreenTexel{
 return ReflectionScreenTexel(false,ReflectingPixel(),ReflectionStoredRay(),reflectionScreenNone());
}
/** The begin of the screen stage of grid texel \`g\` of the surface \`layer\`, cast from the pixel of its block the ray generation picked
 *  (\`reflectionPickedPixel\`) along the ray it stored (\`reflectionStoredRay\`). A texel whose picked pixel casts no ray (its depth negative), or whose ray
 *  the ray generation sent whole to the scene's triangles (\`reflectionRayWhole\`), is not \`valid\`: it writes nothing and lists nothing, its thread taking
 *  part in the march with nothing to march. */
fn traceScreenBegin(g:vec2u,layer:u32)->ReflectionScreenTexel{
 let texel=vec2i(g);
 var begun=reflectionScreenTexelNone();
 // The depth its writer reads as storage, the one binding of it this kernel has.
 let depth=bitcast<f32>(textureLoad(surfaceRays,texel,REFLECTION_RAY_DEPTH).r);
 if(!reflectionRayTraces(depth)||reflectionRayWhole(depth)){return begun;}
 let coord=vec2i(reflectionPickedPixel(g));
 begun.valid=true;
 begun.own=reflectingPixelAt(layer,coord,surfaceFlagsAt(coord));
 begun.stored=reflectionStoredRay(texel);
 begun.aimed=reflectionScreenBegin(begun.own.P,begun.own.topN,begun.stored.ray);
 return begun;
}`

/** The screen stage's end: the fresh texel written where the screen hit, the ray returned as pending where it missed. */
const screenEndWgsl = (
  statistics: boolean,
) => `/** The end of the screen stage of grid texel \`g\`, \`marched\` the march of its cast: its fresh texel written where the screen hit; otherwise the
 *  ray missed, returned as its pending entry. */
fn traceScreenEnd(begun:ReflectionScreenTexel,marched:ScreenHit,g:vec2u)->ReflectionMissed{
 let b=reflectionScreenEnd(begun.own.P,begun.own.topN,begun.stored.ray,begun.stored.cone,begun.aimed,marched,g);
 ${statistics ? 'countScreen(b.hit);countScreenEnded(begun,marched,b.hit,g);' : ''}
 if(b.hit){
  textureStore(traceOut,vec2i(g),freshPack(reflectionShownBy(b.radiance,REFLECTION_STAGE_SCREEN),b.distance,reflectionAnswerMoves(b.hit)));
  return ReflectionMissed(vec2u(0u),false);
 }
 // The distance's lowest bit says the screen met a surface there (\`reflectionScreenMet\`): whoever reads the distance alone loses nothing of it.
 return ReflectionMissed(vec2u(g.x|(g.y<<16u),(bitcast<u32>(b.distance)&~${REFLECTION_SCREEN_MET})|select(0u,${REFLECTION_SCREEN_MET},reflectionScreenMet)),true);
}`

/** The screen stage's kernel `traceScreen`, which lists the rays its group missed. */
const screenKernelWgsl = (
  statistics: boolean,
  lanes: MarchLanes,
) => `/** One thread a grid texel of a tracing tile (\`tiles.ts\`); the rays its group missed listed at once (\`tileListed\`), one
 *  atomic a group on the list, the scene stage's dispatch raised to hold them. */
@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn traceScreen(@builtin(workgroup_id) tile:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u,@builtin(local_invocation_index) lane:u32){
 let t=reflectionTileOf(tile,groups);
 if(t==REFLECTION_NO_TILE){return;}
 let id=reflectionTileOrigin(t)+local.xy;
 var begun=reflectionScreenTexelNone();
 if(all(id<reflectionGridSize())){begun=traceScreenBegin(id,REFLECTION_LAYER);}
${lanes === 'polyfill' ? ' screenMarchLane=lane;\n' : ''} // The march of the screen, every thread of the group taking part in it, in uniform control flow, those with no ray with none to march.
 let marched=reflectionSeenMarch(begun.aimed.ray,begun.aimed.live);
 var missed=ReflectionMissed(vec2u(0u),false);
 if(begun.valid){missed=traceScreenEnd(begun,marched,id);}
 // The tally's flush holds the barrier the listing needs.
${tileListed('pendingOut', 'missed.missed', 'missed.entry', statistics ? 'flushTally(lane);' : 'workgroupBarrier();')}
}`

/** The screen stage: the kernel `traceScreen` and the texel it casts. */
const traceScreenWgsl = (statistics: boolean, lanes: MarchLanes) =>
  [SCREEN_BEGIN_WGSL, screenEndWgsl(statistics), screenKernelWgsl(statistics, lanes)].join('\n')

/** How far off its surface a hit through the triangles stands at most, metres, past what its record's last bits take away (`REFLECTION_STAMP_REACH`): a float's error on a face, by which the box of a mover it lies on
 *  is grown (`reflectionMoverHolds`), a point of a box's face never told outside it. */
const TRIANGLE_HIT_REACH = '0.001'

/** The trace of the rays sent whole to the scene's triangles (the kernel `traceSceneHit`), in their program alone, before its answer (`traceScene`);
 *  and the fresh texel of an answer of theirs (`reflectionTrianglesFresh`); `lit`, whether the hit shading lights hits again. */
const traceSceneHitWgsl = (
  lit: boolean,
) => `/** The trace of the ray of the list word entry through the scene's triangles (reflectionSceneHitStore): the triangle it meets kept at its texel for
 *  the kernel traceScene to answer from. */
fn traceSceneHitRay(entry:vec2u){
 let g=vec2u(entry.x&0xffffu,entry.x>>16u);
 let texel=vec2i(g);
 let coord=vec2i(reflectionPickedPixel(g));
 let own=reflectingPointAt(REFLECTION_LAYER,coord);
 let stored=reflectionStoredRay(texel);
 reflectionSceneHitStore(own.P,own.topN,reflectionRayLobe(stored.ray).R,bitcast<f32>(entry.y),g,stored.firstPerson);
}
/** One thread a ray the ray generation sent whole to the triangles, as traceScene: the trace of its ray. */
@compute @workgroup_size(${REFLECTION_SIDE * REFLECTION_SIDE})
fn traceSceneHit(@builtin(global_invocation_id) thread:vec3u,@builtin(num_workgroups) groups:vec3u){
 let at=flatIndex(thread,groups,${REFLECTION_SIDE * REFLECTION_SIDE}u);
 if(at<pendingIn.count){traceSceneHitRay(pendingIn.entries[at]);}
}
/** One thread a ray the ray generation sent whole to the triangles, between its trace and its answer: the ray its hit casts to the sun
 *  (reflectionSceneSunStore). */
@compute @workgroup_size(${REFLECTION_SIDE * REFLECTION_SIDE})
fn traceSceneSun(@builtin(global_invocation_id) thread:vec3u,@builtin(num_workgroups) groups:vec3u){
 let at=flatIndex(thread,groups,${REFLECTION_SIDE * REFLECTION_SIDE}u);
 if(at>=pendingIn.count){return;}
 let entry=pendingIn.entries[at];
 let g=vec2u(entry.x&0xffffu,entry.x>>16u);
 if(!reflectionCastsToSun(reflectionHits[reflectionHitAt(g)],g)){return;}
 let own=reflectingPointAt(REFLECTION_LAYER,vec2i(reflectionPickedPixel(g)));
 let stored=reflectionStoredRay(vec2i(g));
 reflectionSceneSunStore(own.P,own.topN,reflectionRayLobe(stored.ray).R,bitcast<f32>(entry.y),g,stored.firstPerson);
}
/** The fresh texel of the triangles' answer b to the ray stored, cast from the point own: its light made finite and shown by the stage that answered
 *  it (reflectionShownBy), a mover's where the triangle met stands on a placement that moved, as the meshes' fields stage tells its hits
 *  (reflectionMoverHolds) — without it a moving block's reflection stayed in the histories behind it. A ray sent whole (traceScene) and a pixel's
 *  own (traceOwnAnswerAt) alike, at the coordinate whose record of the hits' buffer keeps the triangle (reflectionRecordOf): where the hit
 *  shading lights hits again, a mover's is told in that record besides (REFLECTION_HIT_MOVER) — the lit answer writes over this texel, and
 *  reads it there. */
fn reflectionTrianglesFresh(own:ReflectingPoint,stored:ReflectionStoredRay,b:ReflectionEnd,at:vec2u)->vec4u{
 let moves=reflectionAnswerMoves(b.hit)||(b.hit&&reflectionMoverHolds(own.P+stored.ray.R*b.distance,${TRIANGLE_HIT_REACH}+${REFLECTION_STAMP_REACH}*b.distance));${
   lit
     ? `
 if(moves){reflectionHits[reflectionRecordOf(at)]|=${REFLECTION_HIT_MOVER}u;}`
     : ''
 }
 return freshPack(reflectionShownBy(makeFinite3(b.radiance),reflectionAnswered),b.distance,moves);
}`

/** The scene stage: the kernel `traceScene` and the ray it marches. */
const traceSceneWgsl = (
  statistics: boolean,
  hardware: boolean,
) => `/** The ray the screen stage missed, missed: the ray the ray generation stored for its texel, from the pixel's point and the normal of its top layer (the coat's where it
 *  carries one, which the normal bias of the ray through the scene's triangles follows), marched through the scene from where the
 *  screen stopped knowing it, and its texel's fresh radiance written whole. Its cone angle, which dithers the march's step, is the
 *  inverse of its pdf. A pixel of a first-person object (the stored cone's sign) casts a ray that does not meet the stand-ins of
 *  first-person objects (ST_MEET_WORLD_SPACE). The field's program leaves a ray the meshes' fields stage answered (REFLECTION_MESH_ANSWERED);
 *  the triangles' program answers the rays the ray generation sent them whole (triangleRaysOut), from their start, their walk whole. */
fn traceSceneRay(missed:vec2u){
 let g=vec2u(missed.x&0xffffu,missed.x>>16u);
 ${hardware ? '' : `if(missed.y==${REFLECTION_MESH_ANSWERED}){return;}`}
 ${hardware ? '' : `reflectionScreenMet=(missed.y&${REFLECTION_SCREEN_MET})!=0u;`}
 let texel=vec2i(g);
 let coord=vec2i(reflectionPickedPixel(g));
 let own=reflectingPointAt(REFLECTION_LAYER,coord);
 // The ray the ray generation stored, read as the storage the screen stage reads it through.
 let stored=reflectionStoredRay(texel);
 // @cut fetch keep: if(f32(own.P.x)+f32(own.topN.x)+f32(stored.ray.R.x)+f32(stored.ray.axis.w)+f32(stored.cone)+f32(missed.y)+f32(g.x)+f32(coord.x)<-1e30){textureStore(traceOut,texel,vec4u(1u));}
 let ended=reflectionSceneStage(own.P,own.topN,stored.ray,bitcast<f32>(missed.y),g,stored.cone,stored.firstPerson);
 // The screen's share of a ray it met near its border, blended into the stage's answer (\`reflectionMetBlend\`).
 let b=reflectionMetBlend(ended,reflectionMetShare,reflectionMetLight,reflectionMetAt);
 // @cut scene keep: if(f32(b.radiance.x)+f32(b.radiance.y)+f32(b.radiance.z)+f32(b.distance)+select(0.0,1.0,b.hit)+f32(own.P.x)+f32(stored.cone)<-1e30){textureStore(traceOut,texel,vec4u(1u));}
 // The stage that answered it, its colour in its light's place where the view of the stages is drawn (\`reflectionShownBy\`).${
   hardware
     ? `
 textureStore(traceOut,texel,reflectionTrianglesFresh(own,stored,b,g));`
     : `
 let moves=reflectionAnswerMoves(b.hit);
 textureStore(traceOut,texel,freshPack(reflectionShownBy(b.radiance,reflectionAnswered),b.distance,moves));`
 }
 // A ray that reads the probe cache and met nothing within its distance is left to cacheReads: its distance kept as it was with its lowest bit set.
 if(reflectionCached&&!b.hit){textureStore(surfaceRays,texel,REFLECTION_RAY_DISTANCE,vec4u(bitcast<u32>(-reflectionFar())|1u,0u,0u,0u));}
 ${statistics ? 'countScene();' : ''}
}
/** One thread a ray the screen stage missed (\`pendingIn\`); the workgroup's tally flushed after its
 *  rays. */
@compute @workgroup_size(${REFLECTION_SIDE * REFLECTION_SIDE})
fn traceScene(@builtin(global_invocation_id) thread:vec3u,@builtin(num_workgroups) groups:vec3u${statistics ? ',@builtin(local_invocation_index) lane:u32' : ''}){
 let at=flatIndex(thread,groups,${REFLECTION_SIDE * REFLECTION_SIDE}u);
 if(at<pendingIn.count){traceSceneRay(pendingIn.entries[at]);}
 ${statistics ? 'flushTally(lane);' : ''}
}`

/**
 * THE REFLECTIONS, BY LEVELS OF PRECISION — stochastic screen-space reflections (Stachowiak 2015)
 * carried past the screen by the world field and the surface atlas: a fresh ray every grid
 * texel every image where a pixel's lobe is smooth enough to show what the view probes' rough light cannot, resolved at
 * every pixel, shared in space and time; the environment for the share of a lobe no ray answers, and alone where none is, the rest being the view probes'; for each pixel's two
 * surfaces — the opaque one, and the transparents' front one (`../../../lighting/reflections/frontLayer.ts`) — in the image's compute
 * passes, before its lighting. A grid texel stands for a block of pixels (`../../../lighting/reflections/grids.ts`): one pixel at the default level,
 * 2 × 2 at the level `high` (`ReflectionView.grid`), a quarter of the rays, every pixel resolving its own answer from them. A
 * pixel traces one lobe, its top layer's (`reflectingPixelAt`): its clear coat's where it carries one,
 * its base's elsewhere — the sharpest lobe it shows. The kernels of a surface, a thread a texel, a ray
 * or a pixel, each small enough for the GPU to keep many of its threads in flight — a tile
 * classification, the generation of the rays, the tracing split into a screen pass, a compaction and a scene pass, then a resolve,
 * a temporal accumulation and a spatial filter:
 *
 * 0. CLASSIFY (`../tiles.ts`): a workgroup a tracing tile of `REFLECTION_SIDE`² grid texels reads each
 *    texel's block for whether a pixel of it traces (`reflectionPixelTraces`: under a roughness of 0.4, or a clear coat whatever the roughness), and fills four lists: the tracing tiles and the unused ones, whose rays a
 *    clear empties (`clearTracing`); the resolve tiles of `REFLECTION_SIDE`² pixels a pixel traces in,
 *    and the clear ones. Every kernel after it is dispatched indirectly over one of the lists, on the GPU
 *    alone: a tile of rough surfaces is no texel of the grid.
 * 0′. GENERATE RAYS (`generateRays`): a grid texel of a tracing tile picks the pixel of its block this image casts from — the tile jitter, the
 *    rooks of its block (`reflectionJitter`, `reflectionPickedPixel`) — and, where that one traces (`reflectionPixelTraces`), draws one whole ray of the lobe it
 *    traces (`../../../lighting/reflections/reach.ts`: the lobe's share of it from the last pass, whole under a roughness of 0.3, none past 0.4), in a
 *    direction drawn among its GGX lobe's visible normals — a mirror's at its centre —, a
 *    blue noise read at its texel and the image's turn (`reflectionSampleAt`, `../../../lighting/reflections/sampleWgsl.ts`). It writes the ray's direction and its cone angle (the
 *    inverse of its pdf, at least `REFLECTION_MIN_CONE`, negative for a pixel of a first-person object) and the picked pixel's depth beside them, negated where the pixel
 *    casts none (`../../../lighting/reflections/grids.ts`, `reflectionStoreRay`): the one place a ray is drawn, the stages after it read it. A ray it sends whole to the
 *    scene's triangles (`reflectionTrianglesWhole`) it marks in its depth's lowest bit and lists for them (`triangleRaysOut`, one append a group). The distance a ray goes is the view's longest ray
 *    (`ReflectionView.march.w`), unless the project reads the probe cache for the rough reflections (`reflectionProbeCache`): the kernel `cacheLimits` then
 *    shortens the rays of the pixels the cache covers (`../../../lighting/reflections/probeCache/wgsl.ts`) before the screen stage, and `cacheReads` gives the ones that met nothing the cache's light after the scene stage.
 * 1. SCREEN (`traceScreen`): a grid texel casts its stored ray (`reflectionStoredRay`) from its picked pixel where that one traces
 *    (a positive depth), none where it does not, marched on the screen exactly (the
 *    chain's first stage, `../../../lighting/reflections/wgsl.ts`: the Hi-Z march, `../../../visibility/hiz/gpu/screenMarch.ts`, read in the last lit
 *    image, to the image's edge or where it gave the ray up). It writes, where the screen hit, the
 *    texel's fresh texel — the radiance and the distance of what answered (`../../../lighting/reflections/texelWgsl.ts`).
 *    A ray it missed is listed with the distance its miss reached: the workgroup counts its rays
 *    missed, one append adds them to the list (`../../../gpu/dispatch/list.ts`), so the rays that go on sit
 *    side by side.
 * 1′. SCENE (`traceScene`): a thread a ray missed, dispatched over the list, indirectly: its stored ray, marched through the world field from where the screen stopped
 *    knowing the ray, the light of the surface it meets read in the surface atlas's final lighting (`../sceneTrace.ts`,
 *    `../../../lighting/surfaceAtlas/hitWgsl.ts`, never lit light by light), then, where its march left the scene, the screen's far trace and the
 *    environment, else the environment as well, the fresh texel written whole.
 * 1″. MESHES (`meshes.ts`, `meshesWgsl.ts`), where the project traces the meshes' fields (`meshFieldTrace`, `reflectionMeshFieldTrace`; the opaque surface, and a pane near the surface behind it, `reflectionFrontMeshesOf`): before the scene stage, the rays the screen
 *    missed near the camera are listed (`compactReflectionMeshes`) and marched through the meshes of their cell of the view's grid (`traceReflectionMeshes`); a hit the fade lets through is the ray's whole answer
 *    (the scene stage then leaves it), a ray that is not answered goes on to the scene stage from where this one left it.
 * 2. RESOLVE (`../../../lighting/reflections/resolveWgsl.ts`): every pixel of a resolve tile upsamples the rays of the four texels
 *    around it and averages them with its neighbours', each weighed by its BRDF over its pdf on the
 *    pixel's own lobe, over a radius that grows with the pixel's roughness; a pixel that cast its own ray this image (`ownRaysWgsl.ts`) takes it alone.
 * 3. TEMPORAL (`../temporalWgsl.ts`): every pixel blends that with its history reprojected from its surface
 *    and from its hit through the last image's view-projection, held to its resolved neighbourhood on
 *    every image, the images it counts for shrinking with how far the clamp moved it,
 *    the history's images at most; a change elsewhere in the scene neither shortens nor restarts it.
 * 4. BILATERAL (`../bilateralWgsl.ts`), over the resolve tiles, its clear over the clear ones: a pixel with
 *    a history keeps it, and averages it with its neighbours' while it counts under two images (the
 *    spatial filter); one without reads the environment through its lobes — the opaque
 *    one's base lobe leaving its rough light to the opaque resolve, which reads the view probes' with its bounce —;
 *    each writes its surface's answer: the ray's share of each lobe and the environment's for the rest, the opaque one
 *    weighed on its own reflectance into the reflection target the resolve reads, the front one where the forward fragments read it. A
 *    transparent behind the front surface casts no ray: it reads the environment.
 *
 * Every mean is taken in the denoiser's space (`reflectionDenoised`), the same rule for every pixel:
 * no case of motion, resolution or surface chooses between two ways to one result.
 *
 * DISTANCE, by tiers (`../../../lighting/reflections/reach.ts`): the screen for every ray, its march ending at the image's edge or
 * `reflectionScreenSteps` iterations, its answer a hit or a miss (a hit near the image's border is taken by chance, `reflectionHitVignette`); the scene for the rest of a ray, marched through the world field from where the screen stopped knowing it, the
 * light of the surface it meets read in the surface atlas (`../sceneTrace.ts`); the screen's far trace where the ray left
 * the field, then the environment (the sky light's cube, `reflectionEnvironment`).
 *
 * COST. N pixels, R the rays (one a traced pixel traced this image, one a block, opaque and front), T
 * the tracing tiles, P the pixels of the resolve tiles, K the screen march's iterations at most, K̄ their
 * mean, p_miss the share of rays the screen misses, S̄ their mean steps of the march through
 * the field, S the steps a clipmap at most (`WORLD_FIELD_TRACE_MAX_STEPS`), C the clipmaps, H the cost of a hit's read;
 * r_m, r_s, r_h the iterations, steps and hit reads the GPU runs a second:
 * - classify: N flag reads at most, a normal and a lobe word a reflecting pixel, three atomics a listed tile a list;
 * - generate: 64·T threads, a flag read and, where the picked pixel traces, its normal, lobes and depth, a blue noise read, a ray of 12 bytes written;
 * - screen: 64·T threads, a depth read each; R · K̄ march iterations (one
 *   nearest read each, a farthest where the ray is not in front, a plane at the pixel), an 8-byte ray
 *   written for each ray, an 8-byte pending entry for each ray missed, one append a workgroup;
 * - scene: a thread a ray missed, R · p_miss of them, an 8-byte entry read each;
 *   R · p_miss · S̄ steps of the march (a coarse mip read of eight loads each, a page table read and, near a
 *   surface, a page read of eight loads), a hit one read of its object grid cell and, of up to four objects, their imprints (an
 *   imprint: a few words of its records, four texels of three layers);
 * - resolve: P · (4 + the reconstruction's samples) rays and texels, a ray's data a tap; temporal:
 *   P · (8 history texels) and 144 resolved pixels a tile, staged once (`temporalStage`); bilateral: a
 *   pixel one history texel, and the filter's taps to twice as many, with their depths and
 *   normals, where its history counts under two images.
 * - t ≈ R · (K̄ / r_m + p_miss · (S̄ / r_s + H / r_h)) + P · (c_r + c_t + c_b), bounded by the view's pixels —
 *   at most R · (K / r_m + C · S / r_s + H / r_h) for the rays —, never by the scene nor its lights. Every image drawn
 *   pays it, still or moving.
 *
 * THE SHARP RAYS THROUGH THE SCENE'S TRIANGLES (`hardware`, with no counting): on an image whose triangles stage runs (`REFLECTION_SCENE_TRIANGLES`:
 * the scene has acceleration structures held at no read and the meshes' fields traced, or the project asks, `wants`,
 * `../../../lighting/reflections/wanted.ts`, and that stage's program is compiled), a ray whose lobe they show sharp (`reflectionShownSharp`) goes to them
 * whole (`reflectionTrianglesWhole`): the ray generation lists it for them, the screen, the meshes' fields stage and the field's scene stage never see it,
 * and a program of its own answers it from its start, two kernels over the scene trace's version of the scene's answer: `traceSceneHit` casts the rays and keeps the
 * triangles they meet, its walk whole, `traceScene` answers from them, the lit image lighting the hit wherever it shows that point
 * (`../sceneTraceHardware.ts`). The outline of what a sharp ray meets is thus one stage's at every pixel and every image: the screen's raster, a
 * pixel off the shape as the jitter moves its samples, and its thickness, which takes a ray passing behind an edge for a hit, no longer take
 * turns with the triangles along an edge — that toothed a moving block's reflection where the block seen directly had none. Every other ray
 * — a rough lobe, a far mirror, an image without the triangles — goes through the screen, the meshes' fields and the field as before.
 * Where a grid texel stands for a block of pixels, the same program then casts the OWN RAYS of the pixels of the blocks
 * on an outline of what a sharp lobe shows (`ownRaysWgsl.ts`: `markOwnRays`, then a round a pixel of a block `traceOwnHit` and `traceOwnAnswer`, its hits
 * lit by the hit shading's `litDirectOwn` and `litFinishOwn` where the program holds them), in a pass of their own before the resolve, which gives such a
 * pixel its own ray alone.
 * The census counts the field's march alone: this program is made without the counting (`hardwareReflectionKernels`, its storage buffers being the eight a stage may hold).
 *
 * MINIMUM OCCUPANCY (`lanes`, `../../../visibility/hiz/gpu/screenMarchLanes.ts`): the screen stage's march gives a ray up when no more than
 * `reflectionView.taps.z` lanes of its subgroup are still walking, counted by the subgroup's vote where the device has subgroups, else by a count in the
 * workgroup's memory over virtual subgroups of 32 threads.
 *
 * THE FIELD'S COARSE MIP (`filterableMip`) is read through the hardware's filter where the device has `float32-filterable`
 * (`hasFloat32Filterable`), else by hand; the layout (`traceLayouts`) is made for the same device. The field's march is the software
 * scene stage's alone: the program through the scene's triangles reads none.
 *
 * THE SURFACE ATLAS'S FINAL LIGHT, which a hit reads, is stored in the format the cache's atlases are (`light`, `lightAtlasFormat`): the program, the layouts
 * and the final view the stage is bound with are all for the one.
 *
 * CENSUS (`../../../lighting/reflections/censusWgsl.ts`), where the project counts (`statistics`, `reflectionStatistics`, off by default: the kernels are then
 * compiled without it, and bind no buffer for it): the two ray stages tally their rays in the workgroup's own memory —
 * the screen stage where each ray ended (a hit or a miss), the scene stage how each march through the field ended and the
 * steps it took — and add them to one buffer of counters per workgroup, which the host reads back
 * a few images late (`../../../lighting/reflections/census.ts`).
 */
export const reflectionTraceShader = (
  statistics: boolean,
  hardware = false,
  lanes: MarchLanes = 'none',
  light: LightAtlasFormat = WORD_LIGHT_FORMAT,
  meshes?: SceneCompaction,
  programs: SceneMaskPrograms = NO_SCENE_MASKS,
  lit: HitShadedMode = 'none',
  filterableMip = false,
) =>
  wgslProgram(
    [
      traceDeclarations(statistics),
      ...(hardware
        ? [traceSceneHitWgsl(lit !== 'none')]
        : [TILE_LISTED_WGSL, generateRaysWgsl(), traceScreenWgsl(statistics, lanes)]),
      traceSceneWgsl(statistics, hardware),
    ].join('\n'),
    [
      ...(meshes ? reflectionMeshesWgsl(meshes) : []),
      // The lights' struct its group declares: what a lobe's weight and a ray's fog read of them.
      directLightWgsl(),
      // The own rays' hash, which draws them where the grid's blue noise is not bound (`reflectionOwnSample`).
      ...(hardware ? [makeFinite3, rand3dPcg16] : []),
      // The hit shading's passes, in the programs that hold it alone: the first in the program of the trace, the second in the one that reads the cache's indirect light.
      ...(hardware && lit === 'finish' ? [LIT_FINISH_WGSL] : []),
      ...(hardware && lit === 'direct' ? [LIT_DIRECT_WGSL] : []),
      isFirstPerson,
      bitWord,
      bitMask,
      lowBits,
      LOBES_LIGHTING_WGSL,
      // Toon pixels are not lit here: the tables the toon code reads answer zero.
      TOON_TABLES_NONE_WGSL,
      LOBES_DECODE_WGSL,
      REFLECTION_LAYER_WGSL,
      reflectionLightViewWgsl(REFLECTION_GROUP),
      traceStagesWgsl(statistics, hardware, lanes, light, programs, lit, filterableMip),
      REFLECTION_LOBE_RAYS_WGSL,
      REFLECTING_PIXEL_WGSL,
      REFLECTION_STORED_RAY_WGSL,
      REFLECTION_TILES_WGSL,
      REFLECTION_TEXEL_WGSL,
      REFLECTION_STAGE_VIEW_WGSL,
      REFLECTION_SAMPLE_WGSL,
      blueNoiseWgsl(0, B.blue, true),
      REFLECTION_RESOLVE_WGSL,
      REFLECTION_TEMPORAL_WGSL,
      REFLECTION_BILATERAL_WGSL,
      // The last filter reads the hit shading's words only where the module lights its hits.
      ...(hardware && lit !== 'none' ? [BILATERAL_HIT_NOISY_LIT] : []),
      REFLECTION_CLASSIFY_WGSL,
      // The marks of the empty tiles the grid's classification keeps, in place of the closures' none.
      REFLECTION_EMPTY_TILES_WGSL,
      ...(statistics ? [reflectionCensusWgsl(B.census)] : []),
      ...traceListsWgsl(),
      // The own rays' kernels, in the program through the scene's triangles alone (`ownRaysWgsl.ts`).
      ...(hardware ? [REFLECTION_OWN_RAYS_WGSL] : []),
    ],
  )

/** The trace's stages (`reflectionStagesWgsl`) over the scene's answer to the rays the screen
 *  left: through the scene's triangles where `hardware` — the hit read back where `lit` finishes
 *  the hit shading, kept for it where it lights the hits —, else through the field. */
const traceStagesWgsl = (
  statistics: boolean,
  hardware: boolean,
  lanes: MarchLanes,
  light: LightAtlasFormat,
  programs: SceneMaskPrograms,
  lit: HitShadedMode,
  filterableMip: boolean,
) =>
  reflectionStagesWgsl(
    REFLECTION_GROUP,
    hardware
      ? reflectionSceneTraceHardwareWgsl(
          light,
          programs,
          lit === 'finish' ? REFLECTION_INDIRECT_BINDINGS : REFLECTION_HIT_BINDINGS,
          lit !== 'none',
        )
      : reflectionSceneTraceWgsl(light, filterableMip),
    hardware,
    lanes,
    statistics,
  )

/** The lists the trace appends its rays to and reads them back from: the rays still pending, those
 *  sent whole to the scene's triangles, and the pending ones read. */
const traceListsWgsl = () => [
  listWgsl({ name: 'pendingOut', group: 0, binding: B.pendingOut, entry: 'vec2u', append: true }),
  listWgsl({
    name: 'triangleRaysOut',
    group: 0,
    binding: B.triangleRaysOut,
    entry: 'vec2u',
    append: true,
  }),
  listWgsl({ name: 'pendingIn', group: 0, binding: B.pendingIn, entry: 'vec2u', append: false }),
]
