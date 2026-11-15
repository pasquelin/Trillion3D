import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { WORKGROUP_THREADS, GROUP_GRID_WGSL, indirectArgsWgsl } from '../../../gpu/dispatch/grid.ts'
import { PRIORITY_HISTOGRAM_SIZE } from '../../../../../sdk-core/src/lighting/surfaceCache/lightingMath.ts'
import { CARD_MOVED_WORD } from '../../../../../sdk-core/src/lighting/surfaceCache/cardRecords.ts'
import { zOrderDecode } from '../../../../../math/src/wgsl/integer.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { FEEDBACK_AT } from '../feedbackLayout.ts'
import { lightingCommonWgsl } from './commonWgsl.ts'
import { LANE_SCAN_WGSL, laneRunOffsets } from '../../../gpu/core/laneScanWgsl.ts'
import {
  CONTEXT_HEADER_WORDS,
  CONTEXT_LISTS,
  CUT_BLOCKS,
  CUT_CHUNK,
  CUT_NONE,
  PAGE_ARGS_SLOT_WORDS,
  PAGE_LIGHTING,
} from './layout.ts'

/**
 * THE UPDATE CONTEXT: which tiles of which pages the image lights, chosen on the GPU from the pages' own records
 * (`lightingMath.ts` holds the laws). In this order, each its own dispatch:
 *
 * - `contextClear` empties the header and the count that opens the shadow traces' buffer (`shadowTraceWgsl.ts`);
 * - `contextHistogram`, a thread a page, puts the page's tiles in the bucket its priority gives it, for each of the two
 *   updates, in one of the update's two queues (`CONTEXT_QUEUES`): the moved queue where the page's card moved since the page's
 *   last update of it (`listedAt`, the clock its card's record holds), the still queue otherwise — a world that never moved
 *   holds every page in its still queues, and lists what it listed before the queues were. The moved queue is served first, within
 *   half the update's budget or what the still pages leave of it where that is more, and the still queue takes the rest
 *   (`listBudget`): a mover's pages are lit the image it moves while its tiles fit that share, the ones past it the images after,
 *   the longest unlit first, and the still pages keep at least half the budget, their cycle at most twice as long, however
 *   many move. Each queue's bucket is the page's priority: 15 less the log2 of four times the images since it was lit times its speed — one over
 *   one plus its distance from the eye over the first clipmap's half side, doubled within the prioritised distance of
 *   the frustum's planes, or four where the rays read the page at its finest level within the last two images (the
 *   feedback, `FLAG_FEEDBACK`), whatever the rest gave —, a page never lit having waited 2048 images;
 *   the distance is the nearest of the cache's views' — the main one and, where the cache keeps cards for one, a streaming view's, two at most
 *   as the reference's (`LUMEN_MAX_VIEWS`) — and a page is near the frustum of either (`pageView`). A page whose radiosity history was lost is put in the bucket of
 *   a page never lit in the histogram as well as in the listing: the reference's histogram (`LumenSceneLighting.usf:190-205`) reads the last update as stored
 *   while its listing (:326-329) forgets it first, so that the budget it selects is not the pages' it lists, bug of the reference corrected;
 * - `contextSelect`, a thread a list, takes the bucket whose tiles bring the sum to the list's budget, and the tiles of it that fit;
 * - `contextCut`, one workgroup, finds the cut of each list among the pages of the bucket the budget ends in: those pages are taken in the order of their index, as many as the
 *   tiles left allow (the reference gives them out in the order the threads arrive in, which no two runs share: bug of the reference corrected, its lighting
 *   shader's lines 271-277). `contextHistogram` counts the tiles by block of indices and bucket; the cut reads the blocks, keeps the one the tiles left run out in and
 *   walks its pages, which it works the priority of out again, to name the first that does not fit;
 * - `contextList`, a thread a page, lists the page where its bucket is under its list's cut, or in it while its
 *   bucket's tiles fit, and the list keeps to the budget — the page's tiles are added to the update's count, so every
 *   page that did not fit leaves the budget closed to the pages after it —; a page listed is lit this
 *   image (its last update is the image's, its temporal index one more), unless the update frame is frozen
 *   (`surfaceCacheFreezeUpdateFrame`): then the pages record nothing, and the next image lists the same. Where the
 *   radiosity's history was lost the pages' last radiosity is forgotten first;
 * - `contextPageArgs` writes the dispatches that cut the pages into tiles, four groups a page listed, a slot of
 *   `PAGE_ARGS_SLOT_WORDS` words an update;
 * - `spliceDirect` and `spliceIndirect`, of their own program (`SPLICE_WGSL`: a dispatch cannot take its size from a
 *   buffer it is bound to write), cut the pages of each update into tiles: a workgroup of 8 × 8 threads takes a quarter
 *   of a page of 16 × 16 tiles, a thread a tile, and appends its tiles to the update's list;
 * - `contextArgs` writes the dispatches that follow, a group a tile of each list.
 *
 * The pages' records are the tables' (`pageRecords.ts`): words 16 to 19 of a page's record hold the lighting's own state,
 * the image of the last direct and the last indirect update and the number of each, which this program writes.
 */

/** The side, in tiles, of the square of tiles a splice workgroup cuts: a page is cut by four of them. */
const SPLICE_EDGE = 8
const SPLICE_GROUPS_PER_PAGE = 4

const PAGE_STATE = wgslConsts({
  PAGE_LAST_UPDATE: PAGE_LIGHTING.lastUpdate,
  PAGE_TEMPORAL: PAGE_LIGHTING.temporal,
  BUCKETS: PRIORITY_HISTOGRAM_SIZE,
  NEVER_LIT_FRAMES: 2048,
  CLEAR_WORDS: CONTEXT_HEADER_WORDS,
  FEEDBACK_HI_RES: FEEDBACK_AT.lastUsedHiRes,
  SPLICE_GROUPS_PER_PAGE,
  PAGE_ARGS_SLOT: PAGE_ARGS_SLOT_WORDS,
  CUT_BLOCKS,
  CUT_CHUNK,
  CUT_NONE,
  CONTEXT_LISTS,
  CARD_MOVED: CARD_MOVED_WORD,
})

/** The writer of a slot of dispatch arguments in the context's header, for a program that holds the context as atomics. */
export const ARGS_WRITER_WGSL = wgslBlock(
  'LIGHTING_ARGS_WRITER_WGSL',
  [GROUP_GRID_WGSL, indirectArgsWgsl('ctx', { base: 'CTX_ARGS', words: '4u', atomic: true })],
  `fn setArgs(slot:u32,groups:vec2u){writeIndirectArgs(slot,groups.x,groups.y,1u);}`,
)

export const CONTEXT_ENTRIES = [
  'contextClear',
  'contextHistogram',
  'contextSelect',
  'contextCut',
  'contextList',
  'contextPageArgs',
  'contextArgs',
] as const

/** The context program's bindings beside the tables (1) and the context (2): the shadow traces, whose count it empties. */
export const CONTEXT_TRACES_BINDING = 3
/** The binding of the rays' feedback buffer, read: the image each page was last read at its finest level. */
export const CONTEXT_FEEDBACK_BINDING = 4
/** The binding of the page-splice dispatch arguments, written. */
export const CONTEXT_PAGE_ARGS_BINDING = 5

/** What the cut's walk does at a page: the first page whose running total passes the tiles left is the cut (the least index, `atomicMin`). */
const CUT_AT_PAGE = 'if(taken>0u&&cursor+taken>left){atomicMin(&cutAt,first+start+g);}'

export const CONTEXT_WGSL = wgslProgram(
  `${PAGE_STATE}
@group(0) @binding(${CONTEXT_TRACES_BINDING}) var<storage,read_write> traces:array<atomic<u32>>;
@group(0) @binding(${CONTEXT_FEEDBACK_BINDING}) var<storage,read> feedback:array<u32>;
@group(0) @binding(${CONTEXT_PAGE_ARGS_BINDING}) var<storage,read_write> pageArgs:array<u32>;
@compute @workgroup_size(${WORKGROUP_THREADS})
fn contextClear(@builtin(local_invocation_index) lane:u32){
 for(var i=lane;i<CLEAR_WORDS;i+=${WORKGROUP_THREADS}u){atomicStore(&ctx[i],0u);}
 if(lane==0u){atomicStore(&traces[0],0u);}
}
fn pageMapped(page:u32)->bool{return scPageW(page,0u)!=0xffffffffu;}
fn pageTilesOf(page:u32)->u32{let s=pageSize(page);return (s.x*s.y)/(LG_TILE*LG_TILE);}
struct PageView{distance:f32,near:bool}
/** The distance of the eye \`eye\` from the box of the page's part of its card (its \`centre\` and \`reach\` in the card's space) and whether that
 *  box is within the prioritised distance of every plane of the frustum \`planes\` of that view. */
fn viewOfPage(card:ScCard,centre:vec3f,reach:vec3f,eye:vec3f,planes:array<vec4f,5>)->PageView{
 let toEye=eye-card.origin;
 let eyeLocal=vec3f(dot(toEye,card.axisX),dot(toEye,card.axisY),dot(toEye,card.axisZ));
 var view:PageView;
 view.distance=length(max(abs(eyeLocal-centre)-reach,vec3f(0.0)));
 view.near=false;
 if(lgFlag(FLAG_PRIORITIZE_FRUSTUM)){
  let fromEye=card.axisX*centre.x+card.axisY*centre.y+card.axisZ*centre.z-toEye;
  let spread=abs(card.axisX)*reach.x+abs(card.axisY)*reach.y+abs(card.axisZ)*reach.z;
  var within=true;
  for(var k=0u;k<5u;k++){
   let plane=planes[k];
   within=within&&dot(plane.xyz,fromEye)+plane.w<=dot(spread,abs(plane.xyz))+lp.frustumDistance;
  }
  view.near=within;
 }
 return view;
}
/** The page's view of the cache's eyes: the nearest eye's distance, and whether the box is near the frustum of either view (the reference's
 *  views, two at most: the nearest to any of them, near any of their frustums). */
fn pageView(page:u32)->PageView{
 let card=scCard(scPageW(page,0u));
 let uv0=vec2f(scPageF(page,4u),scPageF(page,5u));
 let uv1=vec2f(scPageF(page,6u),scPageF(page,7u));
 let e=card.extent;
 let centre=vec3f(e.x*(uv0.x+uv1.x-1.0),e.y*(1.0-uv0.y-uv1.y),0.0);
 let reach=vec3f(e.x*(uv1.x-uv0.x),e.y*(uv1.y-uv0.y),e.z);
 var view=viewOfPage(card,centre,reach,lp.camera.xyz,lp.frustum);
 if(lp.otherEye.w>0.5){
  let other=viewOfPage(card,centre,reach,lp.otherEye.xyz,lp.otherFrustum);
  view.distance=min(view.distance,other.distance);
  view.near=view.near||other.near;
 }
 return view;
}
/** The image the rays last read \`page\` at its finest level, 0 where they never did or the buffer holds no such part. */
fn pageLastUsedHiRes(page:u32)->u32{
 let at=feedback[FEEDBACK_HI_RES]+page;
 if(at>=arrayLength(&feedback)){return 0u;}
 return feedback[at];
}
fn updateSpeed(page:u32,view:PageView)->f32{
 if(lgFlag(FLAG_FEEDBACK)){
  let used=pageLastUsedHiRes(page);
  if(used+2u>=lp.frame&&used<=lp.frame){return 4.0;}
 }
 return select(1.0,2.0,view.near)/(1.0+max(view.distance*lp.firstClipmapRcp,0.0));
}
fn priorityBucket(last:u32,speed:f32)->u32{
 let waited=select(lp.frame-last,NEVER_LIT_FRAMES,last==0u);
 return u32(f32(BUCKETS-1u)-clamp(log2(max(4.0*f32(waited)*speed,1.0)),0.0,f32(BUCKETS-1u)));
}
/** The update clock the mesh cards of \`card\` last moved at, 0 where they never did (\`CARD_MOVED_WORD\` of its record). */
fn cardMovedAt(card:u32)->u32{return scW(scW(SC_AT_CARDS_AT)+card*SC_CARD_WORDS+CARD_MOVED);}
/** The last update of \`page\` in update \`c\` as its list and bucket take it: none, a page never lit, where the indirect update has no valid history. */
fn lastUpdateOf(page:u32,c:u32)->u32{return select(scPageW(page,PAGE_LAST_UPDATE+c),0u,c==1u&&!lgFlag(FLAG_HISTORY_VALID));}
/** Where \`page\`, last updated at \`last\`, is listed in update \`c\`: its list — the update's moved queue (\`c+2\`) where its card moved at the clock of that update or
 *  after (the move is told before the lighting that follows it, which runs a tick later: \`MeshCardsInstance.movedAt\`), its still queue (\`c\`) otherwise — and the bucket
 *  of its priority. A world that never moved lists every page in the still queues. */
fn listedAt(page:u32,c:u32,last:u32,speed:f32)->vec2u{
 let moved=cardMovedAt(scPageW(page,0u));
 return vec2u(c+select(0u,2u,moved!=0u&&moved>=last),priorityBucket(last,speed));
}
/** The bits a page index is shifted right by to give its block: the least that makes \`CUT_BLOCKS\` blocks hold every page. */
fn cutShift()->u32{
 var shift=0u;
 let per=ceilDiv(lp.pages,CUT_BLOCKS);
 while((1u<<shift)<per){shift++;}
 return shift;
}
@compute @workgroup_size(${WORKGROUP_THREADS})
fn contextHistogram(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let page=id.x+id.y*n.x*${WORKGROUP_THREADS}u;
 if(page>=lp.pages||!pageMapped(page)){return;}
 let tiles=pageTilesOf(page);
 if(tiles==0u){return;}
 let speed=updateSpeed(page,pageView(page));
 let block=page>>cutShift();
 for(var c=0u;c<2u;c++){
  // One rule of list and bucket for the histogram, the cut and the listing: where the page is listed.
  let at=listedAt(page,c,lastUpdateOf(page,c),speed);
  atomicAdd(&ctx[CTX_HISTOGRAM+at.x*BUCKETS+at.y],tiles);
  // The tiles by block of indices as well, for the cut (\`contextCut\`).
  atomicAdd(&ctx[CTX_BLOCK_HISTOGRAM+(at.x*CUT_BLOCKS+block)*BUCKETS+at.y],tiles);
 }
}
/** The tiles list \`q\` may give out: a moved queue (\`q>=2\`) half its update's budget, or what the still pages leave of it where that is more; a still queue
 *  the budget past what the moved queue takes, the whole budget where no card moved. A still queue is so never left less than half the budget it would fill:
 *  its pages cycle in at most twice their images, whatever moves. */
fn listBudget(q:u32)->u32{
 let c=q&1u;
 let maxTiles=select(lp.indirectTiles,lp.directTiles,c==LG_LIST_DIRECT);
 var still=0u;var moved=0u;
 for(var b=0u;b<BUCKETS;b++){
  still+=atomicLoad(&ctx[CTX_HISTOGRAM+c*BUCKETS+b]);
  moved+=atomicLoad(&ctx[CTX_HISTOGRAM+(c+2u)*BUCKETS+b]);
 }
 let movedTiles=max(maxTiles>>1u,maxTiles-min(still,maxTiles));
 return select(maxTiles-min(moved,movedTiles),movedTiles,q>=2u);
}
@compute @workgroup_size(CONTEXT_LISTS)
fn contextSelect(@builtin(local_invocation_index) q:u32){
 let maxTiles=listBudget(q);
 var sum=0u;var bucket=BUCKETS;var inBucket=maxTiles;
 for(var b=0u;b<BUCKETS;b++){
  let here=atomicLoad(&ctx[CTX_HISTOGRAM+q*BUCKETS+b]);
  if(sum+here>=maxTiles){bucket=b;inBucket=maxTiles-sum;break;}
  sum+=here;
 }
 atomicStore(&ctx[CTX_MAX_BUCKET+q*2u],bucket);
 atomicStore(&ctx[CTX_MAX_BUCKET+q*2u+1u],inBucket);
}
var<workgroup> cutAt:atomic<u32>;
var<workgroup> cutBlock:u32;
var<workgroup> cutBase:u32;
var<workgroup> chunkTiles:array<u32,CUT_CHUNK>;
/** The tiles \`page\` has in the bucket \`limit\` of list \`q\`, none for a page that is not mapped, has no tile or is listed elsewhere. */
fn limitTiles(page:u32,q:u32,limit:u32)->u32{
 if(page>=lp.pages||!pageMapped(page)){return 0u;}
 let tiles=pageTilesOf(page);
 if(tiles==0u){return 0u;}
 let c=q&1u;
 let at=listedAt(page,c,lastUpdateOf(page,c),updateSpeed(page,pageView(page)));
 return select(0u,tiles,all(at==vec2u(q,limit)));
}
@compute @workgroup_size(${WORKGROUP_THREADS})
fn contextCut(@builtin(local_invocation_index) lane:u32){
 let shift=cutShift();
 let chunks=ceilDiv(1u<<shift,CUT_CHUNK);
 for(var q=0u;q<CONTEXT_LISTS;q++){
  let limit=atomicLoad(&ctx[CTX_MAX_BUCKET+q*2u]);
  let left=atomicLoad(&ctx[CTX_MAX_BUCKET+q*2u+1u]);
  if(lane==0u){
   atomicStore(&cutAt,CUT_NONE);
   cutBlock=CUT_BLOCKS;
   cutBase=0u;
   var before=0u;
   for(var b=0u;b<CUT_BLOCKS&&limit<BUCKETS;b++){
    let here=atomicLoad(&ctx[CTX_BLOCK_HISTOGRAM+(q*CUT_BLOCKS+b)*BUCKETS+limit]);
    if(before+here>left){cutBlock=b;cutBase=before;break;}
    before+=here;
   }
  }
  workgroupBarrier();
  // The pages of the block the tiles left run out in, a chunk of them at a time: each lane works the tiles of its run out once, the scan gives a run what the pages before it hold,
  // and the first page whose running total passes the tiles left is the cut. Every lane runs the scan, whatever the block (a chunk of no page adds nothing).
  let first=cutBlock<<shift;
  let size=select(0u,1u<<shift,cutBlock<CUT_BLOCKS);
  for(var chunk=0u;chunk<chunks;chunk++){
   let start=chunk*CUT_CHUNK;
   let span=laneRun(lane,select(0u,min(CUT_CHUNK,size-min(start,size)),start<size));
   for(var g=span.x;g<span.y;g++){chunkTiles[g]=limitTiles(first+start+g,q,limit);}
   ${laneRunOffsets('g', 'span', 'lane', 'cutBase+', 'chunkTiles[g]', CUT_AT_PAGE)}
   workgroupBarrier();
   if(lane==0u){cutBase+=laneSums[WORKGROUP_THREADS-1u];}
   workgroupBarrier();
  }
  if(lane==0u){atomicStore(&ctx[CTX_CUT+q],atomicLoad(&cutAt));}
  workgroupBarrier();
 }
}
/** Lists \`page\` in the pages of update \`c\` where its list and bucket (\`at\`, \`listedAt\`) and the budgets allow it: both queues of the update list into its pages
 *  and give its tiles out. */
fn tryList(page:u32,c:u32,at:vec2u,tiles:u32)->bool{
 let maxTiles=select(lp.indirectTiles,lp.directTiles,c==LG_LIST_DIRECT);
 // The pages of the bucket the budget ends in are taken in the order of their index, up to the cut (\`contextCut\`), never in the order the threads arrive in.
 let q=at.x;
 let limit=atomicLoad(&ctx[CTX_MAX_BUCKET+q*2u]);
 let update=at.y<limit||(at.y==limit&&page<atomicLoad(&ctx[CTX_CUT+q]));
 if(!update){return false;}
 let base=atomicAdd(&ctx[CTX_ALLOCATED+c*2u],tiles);
 if(base+tiles>maxTiles){return false;}
 let next=atomicAdd(&ctx[CTX_PAGES_LISTED+c],1u);
 if(next>=lp.pages){return false;}
 atomicStore(&ctx[select(lp.indirectPagesAt,lp.directPagesAt,c==LG_LIST_DIRECT)+next],page);
 return true;
}
@compute @workgroup_size(${WORKGROUP_THREADS})
fn contextList(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let page=id.x+id.y*n.x*${WORKGROUP_THREADS}u;
 if(page>=lp.pages||!pageMapped(page)){return;}
 let tiles=pageTilesOf(page);
 if(tiles==0u){return;}
 let speed=updateSpeed(page,pageView(page));
 let state=scPageAt(page);
 let record=!lgFlag(FLAG_FREEZE_UPDATE_FRAME);
 for(var c=0u;c<2u;c++){
  var last=scPageW(page,PAGE_LAST_UPDATE+c);
  if(c==1u&&!lgFlag(FLAG_HISTORY_VALID)){
   last=0u;
   if(record){surfaceTables[state+PAGE_LAST_UPDATE+c]=0u;}
  }
  if(tryList(page,c,listedAt(page,c,last,speed),tiles)&&record){
   surfaceTables[state+PAGE_LAST_UPDATE+c]=lp.frame;
   surfaceTables[state+PAGE_TEMPORAL+c]=scPageW(page,PAGE_TEMPORAL+c)+1u;
  }
 }
}
@compute @workgroup_size(1)
fn contextPageArgs(){
 for(var c=0u;c<2u;c++){
  let groups=groupGrid(SPLICE_GROUPS_PER_PAGE*atomicLoad(&ctx[CTX_PAGES_LISTED+c]));
  let at=c*PAGE_ARGS_SLOT;
  pageArgs[at]=groups.x;pageArgs[at+1u]=groups.y;pageArgs[at+2u]=1u;
 }
}
@compute @workgroup_size(1)
fn contextArgs(){
 let direct=atomicLoad(&ctx[CTX_LISTED+LG_LIST_DIRECT]);
 let indirect=atomicLoad(&ctx[CTX_LISTED+LG_LIST_INDIRECT]);
 setArgs(ARGS_DIRECT_TILES,groupGrid(direct));
 setArgs(ARGS_INDIRECT_TILES,groupGrid(indirect));
}`,
  [
    lightingCommonWgsl({
      tables: 1,
      tablesAccess: 'read_write',
      context: { binding: 2, access: 'atomic' },
    }),
    ARGS_WRITER_WGSL,
    LANE_SCAN_WGSL,
  ],
)

export const SPLICE_ENTRIES = ['spliceDirect', 'spliceIndirect'] as const

/** The splice's bindings: the context (2), written, beside the tables (1). */
export const SPLICE_CONTEXT_BINDING = 2

const SPLICE_STATE = wgslConsts({
  SPLICE_EDGE,
  SPLICE_GROUPS_PER_PAGE,
})

/** The program that cuts the pages each update listed into tiles. */
export const SPLICE_WGSL = wgslProgram(
  `${SPLICE_STATE}
var<workgroup> splicedCount:atomic<u32>;
var<workgroup> splicedTiles:array<u32,SPLICE_EDGE*SPLICE_EDGE>;
var<workgroup> splicedAt:u32;
/** A workgroup cuts the quarter \`group % 4\` of the page \`group / 4\` of update \`c\`'s page list into tiles, a thread a tile
 *  in the quarter, and appends the tiles it made together to the update's tiles. */
fn splice(c:u32,thread:u32,group:u32){
 if(thread==0u){atomicStore(&splicedCount,0u);splicedAt=0u;}
 workgroupBarrier();
 let quarter=group%SPLICE_GROUPS_PER_PAGE;
 let rank=group/SPLICE_GROUPS_PER_PAGE;
 let inQuarter=zOrderDecode(thread);
 let coord=vec2u((quarter%2u)*SPLICE_EDGE+inQuarter.x,(quarter/2u)*SPLICE_EDGE+inQuarter.y);
 if(rank<atomicLoad(&ctx[CTX_PAGES_LISTED+c])){
  let page=atomicLoad(&ctx[select(lp.indirectPagesAt,lp.directPagesAt,c==LG_LIST_DIRECT)+rank]);
  if(all(coord<pageSize(page)/LG_TILE)){
   splicedTiles[atomicAdd(&splicedCount,1u)]=page|(coord.x<<24u)|(coord.y<<28u);
  }
 }
 workgroupBarrier();
 let made=atomicLoad(&splicedCount);
 if(thread==0u&&made>0u){splicedAt=atomicAdd(&ctx[CTX_LISTED+c],made);}
 workgroupBarrier();
 if(thread<made){
  atomicStore(&ctx[select(lp.indirectAt,lp.directAt,c==LG_LIST_DIRECT)+splicedAt+thread],splicedTiles[thread]);
 }
}
@compute @workgroup_size(SPLICE_EDGE,SPLICE_EDGE)
fn spliceDirect(@builtin(local_invocation_index) thread:u32,@builtin(workgroup_id) g:vec3u,@builtin(num_workgroups) n:vec3u){
 splice(LG_LIST_DIRECT,thread,flatGroup(g,n));
}
@compute @workgroup_size(SPLICE_EDGE,SPLICE_EDGE)
fn spliceIndirect(@builtin(local_invocation_index) thread:u32,@builtin(workgroup_id) g:vec3u,@builtin(num_workgroups) n:vec3u){
 splice(LG_LIST_INDIRECT,thread,flatGroup(g,n));
}
`,
  [
    lightingCommonWgsl({
      tables: 1,
      context: { binding: SPLICE_CONTEXT_BINDING, access: 'atomic' },
    }),
    zOrderDecode,
  ],
)
