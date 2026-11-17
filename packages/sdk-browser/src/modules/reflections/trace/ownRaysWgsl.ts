import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { REFLECTION_SIDE } from '../../../lighting/reflections/constants.ts'
import { REFLECTION_OWN_ROUND } from '../../../lighting/reflections/trace/traceBindings.ts'

/** The threads of a workgroup of the own rays' kernels. */
const THREADS = REFLECTION_SIDE * REFLECTION_SIDE

/** Whether an image casts the own rays of the pixels of the blocks on an outline, where the triangles answer its sharp rays: the opaque
 *  surface's blocks are larger than a pixel, and the grid holds them exactly — the front layer's blocks no finer, whose grid would lay its texels
 *  over the own rays' (`reflectionOwnSlot`). Under the hit lighting as without it: each round's hits are lit as the block's ray's are, in the
 *  round (`encodeOwnRaysPass`, `traceEncode.ts`), the four pixels of a block under one light law. */
export const ownRaysRun = (
  block: readonly [number, number],
  frontBlock: readonly [number, number],
) => block[0] * block[1] > 1 && frontBlock[0] >= block[0] && frontBlock[1] >= block[1]

/** The marking (`markOwnRays`): which blocks' other pixels cast their own rays this image. */
const MARK_WGSL = wgslBlock(
  'REFLECTION_OWN_MARK_WGSL',
  [],
  `/** What the marking reads of the ray of grid texel g where it went whole to the scene's triangles this image (valid, \`reflectionRayWhole\`):
 *  the linear depth of the pixel it left, the distance to what it met (the longest ray where it met nothing), whether it met a triangle (the hits'
 *  record the trace kept, \`reflectionHitAt\`) and where it did, the point and the normal of that triangle — read only then, as two hits are judged
 *  by them only where both met one (\`reflectionOneSurface\`). The ray read as the storage the trace binds it as. */
struct ReflectionOwnHit{depth:f32,t:f32,at:vec3f,N:vec3f,found:bool,valid:bool,}
fn reflectionOwnHitAt(g:vec2i)->ReflectionOwnHit{
 var hit=ReflectionOwnHit(0.0,0.0,vec3f(0.0),vec3f(0.0),false,false);
 if(any(g<vec2i(0))||any(g>=vec2i(reflectionGridSize()))){return hit;}
 let depth=bitcast<f32>(textureLoad(surfaceRays,g,REFLECTION_RAY_DEPTH).r);
 if(!reflectionRayWhole(depth)){return hit;}
 let record=reflectionHitAt(vec2u(g));
 let Q=worldAt(vec2f(reflectionPickedPixel(vec2u(g)))+vec2f(0.5),depth);
 hit.valid=true;
 hit.found=(reflectionHits[record]&REFLECTION_HIT_FOUND)!=0u;
 hit.depth=surfaceLinearDepth(Q);
 hit.t=reflectionFar();
 if(hit.found){
  let met=reflectionHitRecord(record);
  let ray=reflectionRayOf(textureLoad(surfaceRays,g,REFLECTION_RAY_DIRECTION).r,textureLoad(surfaceRays,g,REFLECTION_RAY_CONE).r);
  hit.t=met.distance;
  hit.at=Q+normalize(ray.xyz)*hit.t;
  hit.N=met.normal;
 }
 return hit;
}
/** Whether the hits \`a\` and \`b\` of two neighbouring blocks' rays show one surface: both met nothing, or both met triangles and each point
 *  stands off the plane of the other by under \`REFLECTION_ONE_SURFACE\` of their distance apart. Points of one plane stand on each other's
 *  however far apart — a wall met at a grazing angle, its hits metres apart —; two hits on a surface whose normal turns by α between them
 *  stand off by sin(α / 2) of their distance apart where they lie alike about the turn, by up to sin α where one lies at a crease's edge
 *  (\`REFLECTION_ONE_SURFACE\`: one surface under a turn of 14.5° to 29°); a hit on a block and one on the wall behind it stand off by about
 *  their distance apart. Two hits read the same from either side: both are judged by both planes. What lies on one plane is one surface for
 *  the marking, whatever placement it belongs to or texture it wears. */
fn reflectionOneSurface(a:ReflectionOwnHit,b:ReflectionOwnHit)->bool{
 if(a.found!=b.found){return false;}
 if(!a.found){return true;}
 let apart=b.at-a.at;
 return max(abs(dot(a.N,apart)),abs(dot(b.N,apart)))<=REFLECTION_ONE_SURFACE*length(apart);
}
/** Whether the other pixels of the block of grid texel \`g\`, whose ray went whole to the scene's triangles, cast their own rays this image: its
 *  hit and the hit of one of the 8 blocks round it whose ray went whole too show two surfaces (\`reflectionOneSurface\`) — an outline of what
 *  the lobe shows, which the resolve's blend of the four nearest blocks' rays steps by a block —, where the lobe, of the block's picked
 *  pixel's roughness, spreads under the block's side at the nearer of the two hits (\`reflectionLobeFootprint\`): the outline is as sharp as
 *  its nearer side lets it, and a lobe that spreads wider blurs the block's step away. Both sides of an outline are marked, each by its own
 *  thread, the test being the same from either side; nothing inside the reflection of one surface is. The roughness and the lobe's footprint
 *  at the block's own hit are read once, at the first neighbour that shows another surface: inside a reflection none does. */
fn reflectionOwnWanted(g:vec2i)->bool{
 let mine=reflectionOwnHitAt(g);
 let block=reflectionBlock();
 let side=f32(max(block.x,block.y));
 var known=false;
 var rough=0.0;
 var footprint=0.0;
 for(var k=0;k<9;k++){
  if(k==4){continue;}
  let theirs=reflectionOwnHitAt(g+vec2i(k%3-1,k/3-1));
  if(!theirs.valid||reflectionOneSurface(mine,theirs)){continue;}
  if(!known){
   let coord=vec2i(reflectionPickedPixel(vec2u(g)));
   rough=surfaceTopAt(coord,surfaceFlagsAt(coord)).w;
   footprint=reflectionLobeFootprint(rough,mine.depth,mine.t);
   known=true;
  }
  if(min(footprint,reflectionLobeFootprint(rough,theirs.depth,theirs.t))<side){return true;}
 }
 return false;
}
/** One thread a ray the scene's triangles answered whole this image (\`pendingIn\`, their list): where its block's other pixels cast their own
 *  rays (\`reflectionOwnWanted\`), its texel tells the resolve so (\`REFLECTION_RAY_OWN\` in its distance layer, which no stage reads after its
 *  answer and which no neighbour's thread reads) and its block is listed (\`pendingOut\`), the list's dispatch raised to a thread a block. */
@compute @workgroup_size(${THREADS})
fn markOwnRays(@builtin(global_invocation_id) thread:vec3u,@builtin(num_workgroups) groups:vec3u){
 let at=flatIndex(thread,groups,${THREADS}u);
 if(at>=pendingIn.count){return;}
 let x=pendingIn.entries[at].x;
 let g=vec2u(x&0xffffu,x>>16u);
 if(!reflectionOwnWanted(vec2i(g))){return;}
 textureStore(surfaceRays,vec2i(g),REFLECTION_RAY_DISTANCE,vec4u(REFLECTION_RAY_OWN,0u,0u,0u));
 pendingOut.entries[pendingOutAppend(1u,${THREADS}u)]=vec2u(x,0u);
}`,
)

/** The own rays' trace (`traceOwnHit`) and answer (`traceOwnAnswer`) of a round, a thread a listed block. */
const OWN_WGSL = wgslBlock(
  'REFLECTION_OWN_ROUNDS_WGSL',
  [],
  `/** The round of the own rays a dispatch serves, from one to a block's pixels less one: a plain uniform, bound for each dispatch. */
@group(${REFLECTION_OWN_ROUND.group}) @binding(${REFLECTION_OWN_ROUND.binding}) var<uniform> reflectionOwnRound:u32;
/** The pixel of block \`g\` the round serves (\`reflectionOwnRound\`): the pixel the round's count of places on past the block's picked pixel's
 *  (\`reflectionBlockPixel\`'s order, round about) names — the block's other pixels one a round, the picked pixel never, its ray the block's —;
 *  and whether it lies inside the viewport (\`go\`). The round's trace and answer read it, and the hit lighting's passes of the round
 *  (\`litOwnTexel\`, \`../../../lighting/reflections/hitLighting/litWgsl.ts\`). */
struct ReflectionOwnPixel{g:vec2u,p:vec2u,go:bool,}
fn reflectionOwnPixelAt(g:vec2u)->ReflectionOwnPixel{
 var own=ReflectionOwnPixel(g,vec2u(0u),false);
 let block=reflectionBlock();
 let picked=reflectionPickedPixel(own.g)-own.g*block;
 own.p=reflectionBlockPixel(own.g,(picked.y*block.x+picked.x+reflectionOwnRound)%(block.x*block.y));
 own.go=all(own.p<reflectionViewport());
 return own;
}
/** The pixel the thread of a round serves: that of the block of the marking's entry of rank \`at\` (\`pendingIn\`, \`reflectionOwnPixelAt\`); none
 *  (\`go\` false) past the list. */
fn reflectionOwnPixelOf(thread:vec3u,groups:vec3u)->ReflectionOwnPixel{
 let at=flatIndex(thread,groups,${THREADS}u);
 if(at>=pendingIn.count){return ReflectionOwnPixel(vec2u(0u),vec2u(0u),false);}
 let x=pendingIn.entries[at].x;
 return reflectionOwnPixelAt(vec2u(x&0xffffu,x>>16u));
}
/** The two numbers the own ray of the pixel \`p\` is drawn from this image: a hash of the pixel and the image's turn — the grid's blue noise is
 *  laid on the grid's texels and is not bound to the trace through the triangles. */
fn reflectionOwnSample(p:vec2u)->vec2f{
 return vec2f(rand3dPcg16(vec3i(vec2i(p),i32(reflectionView.temporal.x))).xy)/65536.0;
}
/** The own ray of the pixel of \`own\`: drawn from its lobe as the grid's rays are (\`reflectionStoreRay\`) where it reflects, traces and goes whole
 *  to the triangles by its block's noise (\`reflectionTrianglesWhole\` at the block's texel, as the block's own ray went), kept in its own texel
 *  (\`reflectionOwnSlot\`) with its pixel's depth, and traced through the scene's triangles from its start, the triangle it meets kept in its block's
 *  record (\`reflectionSceneHitStore\`: under the hit lighting with its material's key, marked to be lit where the path goes through it), which
 *  the marking has read and the round's answer and hit lighting read before the next round's trace; a pixel that casts none keeps no ray there. */
fn traceOwnHitAt(own:ReflectionOwnPixel){
 let slot=vec2i(reflectionOwnSlot(own.p));
 let coord=vec2i(own.p);
 let flags=surfaceFlagsAt(coord);
 var casts=surfaceReflects(flags)&&reflectionPixelTraces(coord,flags);
 var pixel=ReflectingPixel();
 if(casts){
  pixel=reflectingPixelAt(0u,coord,flags);
  casts=reflectionTrianglesWhole(pixel,own.g);
 }
 if(!casts){
  textureStore(surfaceRays,slot,REFLECTION_RAY_DEPTH,vec4u(bitcast<u32>(REFLECTION_NO_RAY_DEPTH),0u,0u,0u));
  return;
 }
 let R=reflectionStoreRay(slot,pixel,reflectionOwnSample(own.p),false);
 reflectionSceneHitStore(pixel.P,pixel.topN,R,0.0,own.g,isFirstPerson(pixel.flags));
}
/** The answer to the own ray of the pixel of \`own\`, written in its own texel as a grid texel's is: what the triangle its block's record keeps
 *  shows (\`reflectionOwnRay\`, \`reflectionRecordOf\`), lit as a ray sent whole to them is (\`reflectionSceneStage\`, \`../sceneTraceHardware.ts\`:
 *  the lit image's light where it shows the point, else the cards', the record marked where the hit lighting lights the hit again — its round's
 *  passes then write the texel over, \`litOwnTexel\`), its draws seeded by its pixel — the pixels of a block share a record, never a
 *  draw —, a mover's where that triangle stands in the box of a placement that moved (\`reflectionTrianglesFresh\`, \`trace.ts\`); none (no valid
 *  texel) where it cast none. */
fn traceOwnAnswerAt(own:ReflectionOwnPixel){
 let slot=vec2i(reflectionOwnSlot(own.p));
 if(!reflectionRayTraces(bitcast<f32>(textureLoad(surfaceRays,slot,REFLECTION_RAY_DEPTH).r))){
  textureStore(traceOut,slot,vec4u(0u));
  return;
 }
 let here=reflectingPointAt(0u,vec2i(own.p));
 let stored=reflectionStoredRay(slot);
 reflectionOwnRay=true;
 let ended=reflectionSceneStage(here.P,here.topN,stored.ray,0.0,own.p,stored.cone,stored.firstPerson);
 textureStore(traceOut,slot,reflectionTrianglesFresh(here,stored,ended,own.p));
}
@compute @workgroup_size(${THREADS})
fn traceOwnHit(@builtin(global_invocation_id) thread:vec3u,@builtin(num_workgroups) groups:vec3u){
 let own=reflectionOwnPixelOf(thread,groups);
 if(own.go){traceOwnHitAt(own);}
}
@compute @workgroup_size(${THREADS})
fn traceOwnAnswer(@builtin(global_invocation_id) thread:vec3u,@builtin(num_workgroups) groups:vec3u){
 let own=reflectionOwnPixelOf(thread,groups);
 if(own.go){traceOwnAnswerAt(own);}
}`,
)

/**
 * THE OWN RAYS OF THE OUTLINES of what a sharp lobe shows, in the program through the scene's triangles (`../sceneTraceHardware.ts`), where a
 * grid texel stands for a block of pixels larger than one (`ownRaysRun`): the resolve blends the four nearest blocks' rays at a pixel, each cast
 * from its block's jitter pixel (`resolveWgsl.ts`), a 2× upscale of jittered rays that steps an outline by a block as the jitter turns, image
 * after image — a moving block's reflection toothed where the block seen directly is not. Inside the reflection of one surface the blocks' rate
 * is fine; on its outlines, a pixel casts its own ray. In a pass of their own (`REFLECTION_OWN_RAYS_PASS`), after the hit lighting's and the
 * clear's, before the resolve:
 *
 * - MARK (`markOwnRays`, a thread a ray the triangles answered whole, over their list): a block whose hit and a neighbour's show two surfaces
 *   where its lobe spreads under the block (`reflectionOwnWanted`) marks its texel (`REFLECTION_RAY_OWN`) and is listed, over the list of the
 *   rays the screen missed, which the scene stage has run over (`pending`).
 * - ROUNDS, one for each pixel of a block but one (three at 2 × 2, one at 2 × 1), each a TRACE (`traceOwnHit`) then an ANSWER (`traceOwnAnswer`),
 *   a thread a listed block (`reflectionOwnRound`, `reflectionOwnPixelOf`): the round's pixel of the block draws its own ray from its own point
 *   and traces it through the triangles, the triangle it meets kept in the block's own record of the hits' buffer — the grid texel's, which the
 *   marking has read —; the answer reads it, before the next round's trace writes it again, and writes the ray's answer in the texel of the grid's
 *   textures that pixel owns (`reflectionOwnSlot`: the textures hold a texel a pixel, the grid using a block's share of them).
 * - Where the image lights hits again (the hit lighting), each round LIGHTS ITS HITS after its answer, before the next round's trace: the hit
 *   lighting's passes over the round's list (`encodeOwnHitLighting`, the surface's hit lighting readied once for its rounds, `ownHitLighting`: `../hitLighting/stage.ts`) — the list's head
 *   emptied (`litReset`), the blocks whose record the round's trace or answer marked collected (`litCompact` over the marking's list), sorted by
 *   material or handed on, lit and finished as the block's ray was (`litDirectOwn`, `litFinishOwn`: the same path, light, translucent rule and
 *   masks, the round's pixel and its own texel in place of the block's, `litOwnTexel`). The record, the list, its sorted copy, the radiance and
 *   the materials' texel are the block's, which the hit lighting's pass of the grid's rays has done with: each round takes them up in turn.
 *
 * Every marked block is served, in every image, whatever their count. The resolve then gives each pixel of such a block the ray it cast alone,
 * the picked pixel the block's (`resolveOwnRay`, `../../../lighting/reflections/resolveOwnWgsl.ts`), the accumulation and the last filter treat
 * it as a pixel of a block of one (`resolvedOwn`). Cost: no memory of its own but a word a round; a thread a sharp ray (its record, its ray and
 * the 8 round it read, 57 loads at most); a tree walk and an answer for each pixel of a marked block but one; one indirect dispatch and two a
 * round, of no workgroup where no block is marked; under the hit lighting, the lit passes a round more (six, seven where the materials are
 * sorted: the emptying and the list's arguments one workgroup each, the rest indirect, of no workgroup where no hit of the round is lit), the
 * paths of the round's lit hits alone.
 *
 * The program through the scene's triangles lists the marking and the rounds (`reflectionTraceShader`, `trace.ts`) and declares every
 * name their kernels read: the hits' records and the scene stage (`../sceneTraceHardware.ts`), its lists, the grid's textures, the view.
 */
export const REFLECTION_OWN_RAYS_WGSL = wgslBlock(
  'REFLECTION_OWN_RAYS_WGSL',
  [MARK_WGSL, OWN_WGSL],
  '',
)
