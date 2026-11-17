import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { TESS_DECLARATIONS as D } from '../../../visibility/tessellation/bindings.ts'
import {
  ARG_WINDOWS,
  OCCLUSION_POST,
  WINDOW_LENS_AT,
  WINDOW_BIAS_AT,
  WINDOW_LENS_WORDS,
  WINDOW_PAGE_SLOTS,
  WINDOW_POOL_AT,
  WINDOW_VIEW_AT,
  WINDOW_WORDS,
} from '../../../visibility/tessellation/contract.ts'
import { TESS_STATE_WGSL, TESS_WORD4_WGSL } from '../queueWgsl.ts'
import {
  atlasTileWgsl,
  DRAW_LIFT_WGSL,
  PAGED_SHADOW_RENDER_PAGE_ORIGIN_WGSL,
  PAGED_SHADOW_RENDER_RECORD_WGSL,
  PAGED_SHADOW_VIEW_LENS_WGSL,
  PAGED_SHADOW_VIEW_WORDS_WGSL,
} from '../../shadows/pagedShadow/engine.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from '../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { PAGED_SHADOW_PAGE_ADDRESS_WGSL } from '../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  pagedShadowBindingsWgsl,
  type PagedShadowBindingSpec,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'

/**
 * THE WINDOWS OF A CHAIN (`WINDOW_WORDS`), as the kernels count them: a chain opens a window for each
 * record the seeding takes (`pagedShadowOpenWindow`, which writes the record's words); the post pass's windows
 * come after the main pass's (`pagedShadowWindowBase`: the count its state says, at `mainArgs`, held to the
 * capacity), which stay for the patches the main pass hid; `pagedShadowWindowCount` is how many this chain opened
 * that fit. Declared with the program's `tu` and its `tess`, written atomically.
 */
export const PAGED_SHADOW_WINDOW_STATE_WGSL = wgslBlock(
  'PAGED_SHADOW_WINDOW_STATE_WGSL',
  [TESS_STATE_WGSL, TESS_WORD4_WGSL],
  `const PAGED_SHADOW_NO_WINDOW:u32=0xFFFFFFFFu;
fn pagedShadowWindowBase()->u32{return select(0u,min(tw(tu.mainArgs+${ARG_WINDOWS}u),tu.maxWindows),tu.occlusion==${OCCLUSION_POST}u);}
fn pagedShadowWindowCount()->u32{return min(tw(tu.args+${ARG_WINDOWS}u),tu.maxWindows-pagedShadowWindowBase());}
fn pagedShadowWindowAt(window:u32)->u32{return tu.windowsAt+window*${WINDOW_WORDS}u;}
fn pagedShadowWindowRecord(window:u32)->vec4u{return tw4(pagedShadowWindowAt(window));}`,
)

/** Group 1 of the kernel that fills the windows: the maps' projections, the page table and the uniforms
 *  the page table's address reads. */
export const PAGED_SHADOW_WINDOW_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'projectionData', binding: 0 },
  { resource: 'pageTable', binding: 1 },
  { resource: 'uniforms', binding: 2 },
]

/** The binding of the atlas buffer in group 2 of the fill: the depth bias of the maps the classic atlas draws, zeros in a frame of paged shadow maps. */
export const PAGED_SHADOW_WINDOW_BIAS_BINDING = 0
/** @internal The fill's group of the bias: the atlas buffer (`atlasTileWgsl`), read in the compute stage. */
export const PAGED_SHADOW_WINDOW_BIAS_GROUP = 2

/**
 * THE WINDOWS' FILL, a group a window the chain opened (`pagedShadowTessShadowArgs` sizes it) once the levels are
 * down: the record the seeding wrote names its map and its window of pages; the group lays in the window the
 * map's view (`pagedShadowPackView`, a vector a lane) and the lens of the record's mip (`pagedShadowViewLens`, the lane after them), then, a lane for each page
 * of the window, the pool address of the page (`pagedShadowRenderPageOrigin`, the casters' own lookup through
 * the page table), `PAGED_SHADOW_RENDER_NO_PAGE` where the page is not one to draw (the slots past the record's rect are left out). The dicing
 * (`shadowDiceWgsl.ts`) reads them there, binding neither the records nor the projections nor the page table.
 *
 * Group 0 the tessellation's (`TESS_PROGRAMS.shadowWindow`: its uniform and `tess`, never the dispatches it is launched from), 1 the maps'
 * (`PAGED_SHADOW_WINDOW_SPECS`), 2 the atlas buffer the bias is read from.
 */
const FILL = `@compute @workgroup_size(WORKGROUP_THREADS) fn pagedShadowTessWindowFill(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32,@builtin(num_workgroups) n:vec3u){
 let index=flatIndex(group,n,1u);
 if(index>=pagedShadowWindowCount()){return;}
 let at=pagedShadowWindowAt(pagedShadowWindowBase()+index);
 let record=pagedShadowWindowRecord(pagedShadowWindowBase()+index);
 let raw=pagedShadowProjectionData[pagedShadowRecordMap(record)];
 var view=pagedShadowPackView(raw);
 if(lane<PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS){
  let words=view[lane];
  for(var k=0u;k<4u;k++){atomicStore(&tess[at+${WINDOW_VIEW_AT}u+lane*4u+k],words[k]);}
 }
 if(lane==PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS){
  let lens=pagedShadowViewLens(raw.lightViewToClip,pagedShadowRecordMip(record));
  let words=vec4u(bitcast<u32>(lens.focal),bitcast<u32>(lens.near),select(0u,1u,lens.perspective),0u);
  for(var k=0u;k<${WINDOW_LENS_WORDS}u;k++){atomicStore(&tess[at+${WINDOW_LENS_AT}u+k],words[k]);}
 }
 if(lane==PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS+1u){
  let bias=pagedShadowDrawBiasOf(pagedShadowRecordMap(record));
  let words=vec4u(bitcast<u32>(bias.x),bitcast<u32>(bias.y),bitcast<u32>(bias.z),bitcast<u32>(pagedShadowDrawDepthPerDistance(raw.lightViewToClip)));
  for(var k=0u;k<4u;k++){atomicStore(&tess[at+${WINDOW_BIAS_AT}u+k],words[k]);}
 }
 if(lane==PAGED_SHADOW_RENDER_SOFTWARE_VIEW_RECORDS+2u){
  let words=bitcast<vec4u>(vec4f(raw.lightDirection,0.0));
  for(var k=0u;k<4u;k++){atomicStore(&tess[at+${WINDOW_BIAS_AT}u+4u+k],words[k]);}
 }
 // Only the slots in the record's rect are written: the dicing takes the others for none (\`pagedShadowRenderWindowHas\`).
 for(var slot=lane;slot<${WINDOW_PAGE_SLOTS}u;slot+=WORKGROUP_THREADS){
  if(pagedShadowRenderWindowHas(record,slot)){atomicStore(&tess[at+${WINDOW_POOL_AT}u+slot],pagedShadowRenderWindowOrigin(record,slot));}
 }
}`

/** The fill's program: its entry point `pagedShadowTessWindowFill`. */
export const pagedShadowWindowFillSource = (layout: PagedShadowLayout) =>
  wgslProgram(`${D.tessUniform}\n${D.tess}\n${FILL}`, [
    PAGED_SHADOW_WINDOW_STATE_WGSL,
    PAGED_SHADOW_RENDER_RECORD_WGSL,
    PAGED_SHADOW_VIEW_WORDS_WGSL,
    PAGED_SHADOW_VIEW_LENS_WGSL,
    PAGED_SHADOW_PROJECTION_DATA_WGSL,
    DRAW_LIFT_WGSL,
    atlasTileWgsl(PAGED_SHADOW_WINDOW_BIAS_GROUP, PAGED_SHADOW_WINDOW_BIAS_BINDING),
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_RENDER_PAGE_ORIGIN_WGSL,
    pagedShadowBindingsWgsl(1, PAGED_SHADOW_WINDOW_SPECS, layout),
    FLAT_INDEX_WGSL,
    WORKGROUP_THREADS_WGSL,
  ])
