import { REFLECTION_SIDE } from '../../../lighting/reflections/constants.ts'

/** The threads of a workgroup of the own rays' kernels. */
const THREADS = REFLECTION_SIDE * REFLECTION_SIDE

/** The marking (`markOwnRays`): which blocks' other pixels cast their own rays this image. */
const MARK_WGSL = `/** What the marking reads of the ray of grid texel g where it went whole to the scene's triangles this image (valid, \`reflectionRayWhole\`):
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
/** One thread a ray the scene's triangles answered whole this image (\`pendingIn\`, their list): its block listed (\`pendingOut\`) where its other
 *  pixels cast their own rays (\`reflectionOwnWanted\`), the list's dispatch raised to a thread for each pixel of the blocks it holds. */
@compute @workgroup_size(${THREADS})
fn markOwnRays(@builtin(global_invocation_id) thread:vec3u,@builtin(num_workgroups) groups:vec3u){
 let at=flatIndex(thread,groups,${THREADS}u);
 if(at>=pendingIn.count){return;}
 let x=pendingIn.entries[at].x;
 if(!reflectionOwnWanted(vec2i(vec2u(x&0xffffu,x>>16u)))){return;}
 let slot=pendingOutAppend(1u,${THREADS}u/reflectionOwnArea());
 pendingOut.entries[slot]=vec2u(x,0u);
}`

/** The own rays' trace (`traceOwnHit`) and answer (`traceOwnAnswer`), a thread a pixel of a listed block. */
const OWN_WGSL = `/** The pixels of a block. */
fn reflectionOwnArea()->u32{let b=reflectionBlock();return b.x*b.y;}
/** A pixel of a block the marking listed, as the own rays' kernels take it, a thread each: the thread's rank (\`at\`: the block's rank in the list
 *  times its pixels, plus the pixel's place in it, \`reflectionBlockPixel\`), the block's texel and the pixel; whether the thread has a pixel (\`go\`:
 *  its block listed and served, the pixel inside the viewport) and whether that pixel is the block's picked one, whose ray is the block's. A block
 *  past the hits' buffer's records (\`reflectionOwnRecord\`: a record for each pixel of the blocks before it) is not served: its pixels keep the
 *  blend of the grid's rays. */
struct ReflectionOwnPixel{at:u32,g:vec2u,p:vec2u,go:bool,picked:bool,}
fn reflectionOwnPixelOf(thread:vec3u,groups:vec3u)->ReflectionOwnPixel{
 let area=reflectionOwnArea();
 let at=flatIndex(thread,groups,${THREADS}u);
 var own=ReflectionOwnPixel(at,vec2u(0u),vec2u(0u),false,false);
 let rank=at/area;
 let grid=reflectionGridSize();
 if(rank>=min(pendingIn.count,grid.x*grid.y/area)){return own;}
 let x=pendingIn.entries[rank].x;
 own.g=vec2u(x&0xffffu,x>>16u);
 own.p=reflectionBlockPixel(own.g,at%area);
 own.picked=all(own.p==reflectionPickedPixel(own.g));
 own.go=all(own.p<reflectionViewport());
 return own;
}
/** The grid texel whose place in the hits' buffer (\`reflectionHitAt\`) keeps the triangle the own ray of \`own\` meets: the records of the listed
 *  blocks' pixels in turn, a thread's at its rank, over those of the grid's rays, which their answer and the hit lighting have read. */
fn reflectionOwnRecord(own:ReflectionOwnPixel)->vec2u{
 let width=reflectionGridSize().x;
 return vec2u(own.at%width,own.at/width);
}
/** The two numbers the own ray of the pixel \`p\` is drawn from this image: a hash of the pixel and the image's turn — the grid's blue noise is
 *  laid on the grid's texels and is not bound to the trace through the triangles. */
fn reflectionOwnSample(p:vec2u)->vec2f{
 return vec2f(rand3dPcg16(vec3i(vec2i(p),i32(reflectionView.temporal.x))).xy)/65536.0;
}
/** The own ray of the pixel of \`own\`: drawn from its lobe as the grid's rays are (\`reflectionStoreRay\`) where it reflects, traces and goes whole
 *  to the triangles by its block's noise (\`reflectionTrianglesWhole\` at the block's texel, as the block's own ray went), kept in its own texel
 *  (\`reflectionOwnSlot\`) with its pixel's depth, and traced through the scene's triangles from its start, the triangle it meets kept in its
 *  record (\`reflectionSceneHitStore\`); a pixel that casts none keeps no ray there. The block's picked pixel tells the block's texel that its other
 *  pixels hold their own rays (\`REFLECTION_RAY_OWN\`): its ray is answered, and no stage reads its distance any more. */
fn traceOwnHitAt(own:ReflectionOwnPixel){
 if(own.picked){textureStore(surfaceRays,vec2i(own.g),REFLECTION_RAY_DISTANCE,vec4u(REFLECTION_RAY_OWN,0u,0u,0u));return;}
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
 reflectionSceneHitStore(pixel.P,pixel.topN,R,0.0,reflectionOwnRecord(own),isFirstPerson(pixel.flags));
}
/** The answer to the own ray of the pixel of \`own\`, written in its own texel as a grid texel's is: what the triangle its record keeps shows,
 *  lit as a ray sent whole to them is (\`reflectionSceneStage\`, \`../sceneTraceHardware.ts\`: the lit image's light where it shows the point,
 *  else the cards'), a mover's where that triangle stands in the box of a placement that moved (\`reflectionTrianglesFresh\`, \`trace.ts\`); none (no
 *  valid texel) where it cast none. */
fn traceOwnAnswerAt(own:ReflectionOwnPixel){
 if(own.picked){return;}
 let slot=vec2i(reflectionOwnSlot(own.p));
 if(!reflectionRayTraces(bitcast<f32>(textureLoad(surfaceRays,slot,REFLECTION_RAY_DEPTH).r))){
  textureStore(traceOut,slot,vec4u(0u));
  return;
 }
 let here=reflectingPointAt(0u,vec2i(own.p));
 let stored=reflectionStoredRay(slot);
 let ended=reflectionSceneStage(here.P,here.topN,stored.ray,0.0,reflectionOwnRecord(own),stored.cone,stored.firstPerson);
 textureStore(traceOut,slot,reflectionTrianglesFresh(here,stored,ended));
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
}`

/**
 * THE OWN RAYS OF THE OUTLINES of what a sharp lobe shows, in the program through the scene's triangles (`../sceneTraceHardware.ts`), where a
 * grid texel stands for a block of pixels larger than one: the resolve blends the four nearest blocks' rays at a pixel, each cast from its
 * block's jitter pixel (`resolveWgsl.ts`), a 2× upscale of jittered rays that steps an outline by a block as the jitter turns, image after
 * image — a moving block's reflection toothed where the block seen directly is not. Inside the reflection of one surface the blocks' rate is
 * fine; on its outlines, a pixel casts its own ray.
 *
 * - MARK (`markOwnRays`, a thread a ray the triangles answered whole, over their list, after their answer and the hit lighting): a block whose
 *   hit and a neighbour's show two surfaces where its lobe spreads under the block (`reflectionOwnWanted`) is listed, over the list of the rays
 *   the screen missed, which the scene stage has run over (`pending`).
 * - TRACE (`traceOwnHit`, a thread a pixel of a listed block): every pixel but the picked one draws its own ray, from its own point, and traces
 *   it through the triangles, the records it keeps taking the places of the grid's in the hits' buffer, which no stage reads any more; the
 *   picked pixel marks the block's texel (`REFLECTION_RAY_OWN`).
 * - ANSWER (`traceOwnAnswer`): each own ray answered as the grid's are, in the texel of the grid's textures that pixel owns
 *   (`reflectionOwnSlot`: the textures hold a texel a pixel, the grid using a block's share of them).
 *
 * The resolve then gives each pixel of such a block the ray it cast alone, the picked pixel the block's (`resolveOwnRay`,
 * `../../../lighting/reflections/resolveOwnWgsl.ts`), the accumulation and the last filter treat it as a pixel of a block of one
 * (`resolvedOwn`). Cost: no memory of its own; a thread a sharp ray (its record, its ray and the 8 round it read, 57 loads at most); a
 * tree walk and an answer for each pixel of a listed block but one; three indirect dispatches, of no workgroup where no block is listed.
 */
export const REFLECTION_OWN_RAYS_WGSL = `${MARK_WGSL}\n${OWN_WGSL}`
