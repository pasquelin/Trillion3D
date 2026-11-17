import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { zOrderDecode } from '../../../../../math/src/wgsl/integer.ts'
import { lightingCommonWgsl } from './commonWgsl.ts'

/**
 * THE SPLICE: `spliceDirect` and `spliceIndirect` cut the pages each update listed (`contextWgsl.ts`) into tiles, a program of
 * their own — a dispatch cannot take its size from a buffer it is bound to write, and the context writes the arguments
 * (`contextPageArgs`) these dispatches are made from: a workgroup of 8 × 8 threads takes a quarter of a page of 16 × 16 tiles, a
 * thread a tile, and appends its tiles to the update's list.
 */

/** The side, in tiles, of the square of tiles a splice workgroup cuts: a page is cut by four of them. */
const SPLICE_EDGE = 8
/** The workgroups that cut a page. */
export const SPLICE_GROUPS_PER_PAGE = 4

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
