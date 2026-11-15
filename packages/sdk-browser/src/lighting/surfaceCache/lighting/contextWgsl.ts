import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { WORKGROUP_THREADS, GROUP_GRID_WGSL, indirectArgsWgsl } from '../../../gpu/dispatch/grid.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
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
import { PAGE_PRIORITY_WGSL } from './pagePriorityWgsl.ts'
import { SPLICE_GROUPS_PER_PAGE } from './spliceWgsl.ts'

/**
 * THE UPDATE CONTEXT: which tiles of which pages the image lights, chosen on the GPU from the pages' own records
 * (`lightingMath.ts` holds the laws). In this order, each its own dispatch:
 *
 * - `contextClear` empties the header and the count that opens the shadow traces' buffer (`shadowTraceWgsl.ts`);
 * - `contextHistogram`, a thread a page, puts the page's tiles in the bucket its priority gives it, for each of the two
 *   updates, in one of the update's two queues (`CONTEXT_LISTS`): the moved queue where the page's card moved since the page's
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
 * - `spliceDirect` and `spliceIndirect`, of their own program (`spliceWgsl.ts`), cut the pages of each update into tiles;
 * - `contextArgs` writes the dispatches that follow, a group a tile of each list.
 *
 * The page's view, speed, bucket and lists are `pagePriorityWgsl.ts`'s. The pages' records are the tables' (`pageRecords.ts`):
 * words 16 to 19 of a page's record hold the lighting's own state, the image of the last direct and the last indirect update
 * and the number of each, which this program writes.
 */

const PAGE_STATE = wgslConsts({
  PAGE_TEMPORAL: PAGE_LIGHTING.temporal,
  CLEAR_WORDS: CONTEXT_HEADER_WORDS,
  SPLICE_GROUPS_PER_PAGE,
  PAGE_ARGS_SLOT: PAGE_ARGS_SLOT_WORDS,
  CUT_BLOCKS,
  CUT_CHUNK,
  CUT_NONE,
  CONTEXT_LISTS,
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

/** The context program's bindings beside the tables (1), the context (2) and the rays' feedback (`CONTEXT_FEEDBACK_BINDING`, 4,
 *  the pages' priority's): the shadow traces, whose count it empties. */
export const CONTEXT_TRACES_BINDING = 3
/** The binding of the page-splice dispatch arguments, written. */
export const CONTEXT_PAGE_ARGS_BINDING = 5

/** What the cut's walk does at a page (`cutMark`): the first page whose running total passes the tiles left is the cut (the least index, `atomicMin`). */
const CUT_AT_PAGE = 'cutMark(taken,cursor,left,first+start+g)'

export const CONTEXT_WGSL = wgslProgram(
  `${PAGE_STATE}
@group(0) @binding(${CONTEXT_TRACES_BINDING}) var<storage,read_write> traces:array<atomic<u32>>;
@group(0) @binding(${CONTEXT_PAGE_ARGS_BINDING}) var<storage,read_write> pageArgs:array<u32>;
@compute @workgroup_size(${WORKGROUP_THREADS})
fn contextClear(@builtin(local_invocation_index) lane:u32){
 for(var i=lane;i<CLEAR_WORDS;i+=${WORKGROUP_THREADS}u){atomicStore(&ctx[i],0u);}
 if(lane==0u){atomicStore(&traces[0],0u);}
}
fn pageMapped(page:u32)->bool{return scPageW(page,0u)!=0xffffffffu;}
fn pageTilesOf(page:u32)->u32{let s=pageSize(page);return (s.x*s.y)/(LG_TILE*LG_TILE);}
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
fn cutMark(taken:u32,cursor:u32,left:u32,page:u32){
 if(taken>0u&&cursor+taken>left){atomicMin(&cutAt,page);}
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
    PAGE_PRIORITY_WGSL,
    ARGS_WRITER_WGSL,
    LANE_SCAN_WGSL,
  ],
)
