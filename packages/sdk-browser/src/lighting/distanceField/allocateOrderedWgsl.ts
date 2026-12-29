import { allocateShader } from './allocateWgsl.ts'

/** The entry that gives a reference's pages, after `allocatePages`. */
export const SETTLE_ENTRY = 'settlePages'

/** Leaves in the table what the page's group found, for `settlePages`: a page of its own keeps its index under two flags. */
const MARK = ` let coord=pageTableCoord(grid);
 let held=textureLoad(pageTable,coord).x;
 var mark=held|PAGE_LISTED|select(PAGE_LEFT,0u,holds);
 if(held==GDF_INVALID_PAGE){mark=select(PAGE_EMPTY,PAGE_WANTED,holds);}
 textureStore(pageTable,coord,vec4u(mark));
`

/**
 * THE ALLOCATION OF A REFERENCE'S PAGES (#1573). The groups of `allocatePages` take the free list's pages in the order the device runs
 * them, which changes from one drawing to the next; a page's place in the atlas changes the rounding of a filtered read of it, so every
 * light that marches the field differed by a display step on some pixels. Here each group only marks its page in the table, and
 * `settlePages`, one thread, gives and takes back the pages of the clipmaps updated in the order of their tiles: one drawing's atlas is
 * laid out as the next one's. A play runs `ALLOCATE_SHADER`.
 */
export const ALLOCATE_ORDERED_SHADER = allocateShader(
  MARK,
  `
const PAGE_WANTED=0xFFFFFFFEu;
const PAGE_EMPTY=0xFFFFFFFDu;
const PAGE_LISTED=0x40000000u;
const PAGE_LEFT=0x20000000u;
@compute @workgroup_size(1) fn ${SETTLE_ENTRY}(){
 let listed=tiles[GDF_LISTED_PAGES];
 var ranks=0u;
 for(var k=0u;k<listed;k++){ranks=max(ranks,(tiles[clips[0].tiles.x+k]>>24u)+1u);}
 let returnedAt=clips[0].maxPages;
 var returned=0u;
 var composed=0u;
 for(var rank=0u;rank<ranks;rank++){
  clip=clips[rank];
  let along=clip.pageGrid;
  for(var k=0u;k<along.x*along.y*along.z;k++){
   let grid=vec3u(k%along.x,(k/along.x)%along.y,k/(along.x*along.y));
   let coord=pageTableCoord(grid);
   let mark=textureLoad(pageTable,coord).x;
   var page=GdfPage(GDF_INVALID_PAGE,false,false);
   if(mark==PAGE_WANTED){
    let taken=takeFreePage();
    if(taken!=GDF_INVALID_PAGE){page=GdfPage(taken,true,false);}
   }else if(mark!=PAGE_EMPTY){
    if(mark==GDF_INVALID_PAGE||(mark&PAGE_LISTED)==0u){continue;}
    page=unpackGdfPage(mark&~(PAGE_LISTED|PAGE_LEFT));
    if((mark&PAGE_LEFT)!=0u){
     lists[returnedAt+returned]=page.index;
     returned++;
     page.valid=false;
    }
   }
   textureStore(pageTable,coord,vec4u(packGdfPage(page)));
   if((clip.flags&FLAG_PARENT)!=0u){
    var combined=page;
    if(!combined.valid){combined=unpackGdfPage(textureLoad(parentTable,coord,0).x);}
    textureStore(combinedTable,coord,vec4u(packGdfPage(combined)));
   }
   if(page.valid){
    tiles[clip.tiles.y+composed]=packRankTile(grid,rank);
    composed++;
   }
  }
 }
 atomicStore(&control[GDF_COMPOSED_TILES],composed);
 atomicAdd(&control[CONTROL_UPDATED],composed);
 let free=u32(max(bitcast<i32>(atomicLoad(&control[GDF_FREE_ALLOCATOR])),0));
 for(var k=0u;k<returned;k++){lists[free+k]=lists[returnedAt+k];}
 atomicStore(&control[GDF_FREE_ALLOCATOR],free+returned);
}`,
)
