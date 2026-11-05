import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { bitIsSet, bitWord } from '../../../../math/src/wgsl/integer.ts'
import { VISIBLE_LAYOUT_WGSL } from '../../geometry/dag/visible/layout.ts'
import { PAGE_INFO_STRUCT_WGSL } from '../shader/pageWgsl.ts'
import {
  FLAT_INDEX_WGSL,
  GROUP_GRID_WGSL,
  indirectArgsWgsl,
  WORKGROUP_THREADS_WGSL,
} from '../../gpu/dispatch/grid.ts'

/** The kernels' entry points: the command's head and the rows' dispatch (`SELECTION_HEAD_WGSL`),
 *  the rows, then the instances held to the list (`SELECTION_ROWS_WGSL`). */
export const SELECTION_ROWS_HEAD = 'selectionRowsHead',
  SELECTION_ROWS_ENTRY = 'selectionRows',
  SELECTION_ROWS_CLAMP = 'selectionRowsClamp'

/** The words of the list before its entries: a draw command (corners, instances, first corner,
 *  first instance). */
export const SELECTION_ROWS_HEADER = 4

/** The head of the list and the rows' dispatch (`rowsArgs`, x, y, z), a program of its own: the
 *  arguments a dispatch reads may not be bound writable by its own group, and the rows' is. */
export const SELECTION_HEAD_WGSL = wgslProgram(
  `
@group(0) @binding(0) var<storage,read> visible:array<u32>;
@group(0) @binding(1) var<storage,read_write> drawn:array<u32>;
@group(0) @binding(2) var<uniform> selection:array<vec4u,4>;
@group(0) @binding(3) var<storage,read_write> rowsArgs:array<u32>;
@compute @workgroup_size(1) fn ${SELECTION_ROWS_HEAD}(){
 drawn[0]=selection[3].y;
 for(var w=1u;w<${SELECTION_ROWS_HEADER}u;w++){drawn[w]=0u;}
 let cap=(arrayLength(&visible)-VISIBLE_HEADER_WORDS)/VISIBLE_RECORD_WORDS;
 let sw=min(visible[VIS_SW],cap);let hw=min(visible[VIS_HW],cap-sw);
 let grid=groupGrid(ceilDiv(sw+hw,WORKGROUP_THREADS));
 writeIndirectArgs(0u,grid.x,grid.y,1u);
}
`,
  [VISIBLE_LAYOUT_WGSL, GROUP_GRID_WGSL, WORKGROUP_THREADS_WGSL, indirectArgsWgsl('rowsArgs')],
)

/**
 * THE ROWS OF THE CHOSEN ROOTS this image decoded, listed apart for the selection's mask
 * (`selectionMask.ts`), as Unreal draws the instances of its selection again with the main view's
 * visibility (`Nanite::DrawEditorSelection`). `selectionRowsHead` (`SELECTION_HEAD_WGSL`) writes the
 * command's head — the corners an instance draws, none counted — and the rows' dispatch, a thread a
 * row the image listed, not a row the list has room for; then one thread a row of the visible list — its
 * software clusters from the bottom, `[0, VIS_SW)`, its hardware ones from the top,
 * `[cap − VIS_HW, cap)`, both passes' (`decodePlan` splits the same two ranges) — keeps a row that
 * draws (`indexCount`) and whose root's bit `selected` sets, one instance a batch of `corners` of its
 * corners, each entry `row · perRow + batch` (`perRow` the most batches of a row); `selectionRowsClamp`
 * then holds the instances to the list's room. No bin or slot is
 * read: the list is the image's own decode. The selection's uniform (`Selection`) gives `perRow` and
 * `corners` (its words 12 and 13).
 */
export const SELECTION_ROWS_WGSL = wgslProgram(
  `
@group(0) @binding(0) var<storage,read> visible:array<u32>;
@group(0) @binding(1) var<storage,read> pages:array<PageInfo>;
@group(0) @binding(2) var<storage,read> selected:array<u32>;
@group(0) @binding(3) var<storage,read_write> drawn:array<atomic<u32>>;
@group(0) @binding(4) var<uniform> selection:array<vec4u,4>;
@compute @workgroup_size(1) fn ${SELECTION_ROWS_CLAMP}(){
 let room=arrayLength(&drawn)-${SELECTION_ROWS_HEADER}u;
 atomicStore(&drawn[1],min(atomicLoad(&drawn[1]),room));
}
@compute @workgroup_size(WORKGROUP_THREADS) fn ${SELECTION_ROWS_ENTRY}(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let t=flatIndex(id,n,WORKGROUP_THREADS);
 let cap=(arrayLength(&visible)-VISIBLE_HEADER_WORDS)/VISIBLE_RECORD_WORDS;
 let sw=min(visible[VIS_SW],cap);let hw=min(visible[VIS_HW],cap-sw);
 if(t>=sw+hw){return;}
 let v=select(cap-hw+(t-sw),t,t<sw);
 let page=pages[v];
 if(page.indexCount==0u){return;}
 let word=bitWord(page.placement);
 if(word>=arrayLength(&selected)||!bitIsSet(selected[word],page.placement)){return;}
 let perRow=selection[3].x;let corners=selection[3].y;
 // Its batches, a row's at most: a loop of at most \`perRow\` steps.
 var batches=0u;
 for(var c=0u;c<page.indexCount&&batches<perRow;c+=corners){batches++;}
 let first=atomicAdd(&drawn[1],batches);
 let room=arrayLength(&drawn)-${SELECTION_ROWS_HEADER}u;
 for(var b=0u;b<batches;b++){
  if(first+b<room){atomicStore(&drawn[${SELECTION_ROWS_HEADER}u+first+b],v*perRow+b);}
 }
}
`,
  [
    VISIBLE_LAYOUT_WGSL,
    PAGE_INFO_STRUCT_WGSL,
    bitWord,
    bitIsSet,
    WORKGROUP_THREADS_WGSL,
    FLAT_INDEX_WGSL,
  ],
)
