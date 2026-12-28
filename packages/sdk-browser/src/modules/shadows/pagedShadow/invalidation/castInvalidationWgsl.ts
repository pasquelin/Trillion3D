/**
 * THE ONE STALE OF THE SHADOW CHANGES (`castInvalidation.ts`), over the previous frame's maps, in
 * two ranges of boxes of one format: the list the diff of the instances' boxes appended
 * (`../../../../lighting/shadows/casters/castChanges.ts`), read where it lies, never by the CPU, then the CPU's boxes
 * (`castBoxes.ts`), read from their own buffer. One thread a (box, map) pair stales a box's pages
 * (`pagedShadowStaleBoxPages`) in every map: a box cached as static there (still, its offset not allowed in
 * the map) stales the static layer of each page it touches, any other box the dynamic layer, but
 * for the coarse pages of a map whose coarse pages keep their dynamic layer
 * (`PAGED_SHADOW_MAP_COARSE_KEEPS_DYNAMIC`): those keep the shadow a mover left until a static change stales
 * both their layers. A map that uses the receiver cover draws its dynamic layer again each frame,
 * so a box cached as dynamic stales nothing there: only a box cached as static stales its pages.
 *
 * A box is four vectors of four words, the same in the list and in the CPU's buffer: its centre and
 * a sign (floats), negative for casters already moving, then its three half axes (floats, one a
 * vector; the first's fourth word the bits of the views whose maps it stales, the second's the bits of
 * its placement's word that say its offset invalidates its shadows or always evaluates, or that it
 * casts no shadow (such a box stales nothing), whether it is a mover's trail (`CAST_TRAIL`) and whether
 * it is a cluster's whose finer group came in (`CAST_FINER`) or its finer shapes' (`CAST_REACH`), the third's
 * the square of the distance past which its object stops evaluating it: the CPU's boxes hold none). A
 * cluster's whose finer group came in holds, for the views and that distance, the radius its error is judged
 * in and the error.
 * A list that overflowed reads as one box holding the world: every page goes stale, never fewer.
 *
 * The dispatch's size is the GPU's: a one-thread kernel (`CAST_ARGS_WGSL`) writes its indirect
 * arguments from the list's count, the CPU's boxes' and the maps', before the CPU could know the
 * list's count.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, wgslFn, wgslStruct } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../../math/src/wgsl/consts.ts'
import { ceilDivWgsl } from '../../../../../../math/src/wgsl/integer.ts'
import { GROUP_GRID_WGSL, WORKGROUP_THREADS_WGSL } from '../../../../gpu/dispatch/grid.ts'
import { PAGED_SHADOW_NO_HZB_WGSL, pagedShadowInvalidationProgram } from '../invalidationWgsl.ts'
import { UNBOUNDED_EXTENT_WGSL } from '../../../../geometry/dag/placement/rootReach.ts'
import { PAGED_SHADOW_OCCLUSION_PAGES_WGSL } from '../occlusion/occlusionTestWgsl.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { MOBILITY_SHADOWLESS } from '../../../../lighting/shadows/mobilityBits.ts'
import {
  CAST_FINER,
  CAST_REACH,
  CAST_TRAIL,
} from '../../../../lighting/shadows/casters/castChanges.ts'

/** Whether a list of `records` records whose header is `header` overflowed, and the boxes the stale
 *  reads: the list's then the CPU's `boxes`; one, the world's, once the list overflowed. The two
 *  kernels read it alike. */
const CASTS_WHOLE = wgslFn(
  'castsWhole',
  [],
  'fn castsWhole(header:vec4u,records:u32)->bool{return header.y!=0u||header.x>records;}',
)
/** The boxes a list of `vectors` vectors of four words holds: its header takes the first, a box four. */
const CAST_RECORDS = wgslFn(
  'castRecords',
  [],
  'fn castRecords(vectors:u32)->u32{return (vectors-1u)/4u;}',
)
const CAST_TOTAL = wgslFn(
  'castTotal',
  [CASTS_WHOLE],
  'fn castTotal(header:vec4u,records:u32,boxes:u32)->u32{return select(header.x+boxes,1u,castsWhole(header,records));}',
)

/** The stale's parameters, which its two kernels read: the maps' count, the CPU's boxes', whether the
 *  pages are tested against the previous frame's pyramid (`shadowCacheInvalidateUseHzb`, the kept
 *  tables bound). */
const CAST_PARAMS = wgslStruct(
  'PagedShadowCastParams',
  [],
  'struct PagedShadowCastParams{mapCount:u32,boxCount:u32,useHzb:u32,_pad1:u32,}',
)

/** The pass's entry, one thread a (record, map) pair. */
export const CAST_INVALIDATION_ENTRY = 'pagedShadowStaleCasts'

/** The pyramid's hooks of the stale (`pagedShadowStaleBoxPages`), the test of an invalidation
 *  against the previous frame's depth pyramid: the box's rect in the map's mip, a hair
 *  nearer (`1e-8`, the allowance for a box parallel to the light's near plane), held at the level where a page is 4x4 texels; a page the pyramid hides it on is not seen, a
 *  page the table does not map is. Group 2: the kept tables of the previous frame, the first cull's. */
const CAST_HZB_WGSL = wgslBlock(
  'CAST_HZB_WGSL',
  [PAGED_SHADOW_OCCLUSION_PAGES_WGSL],
  `
struct PagedShadowHzbRect{rect:PagedShadowScreenRect,}
fn pagedShadowHzbRectOf(cull:PagedShadowBoxInView,mapTexels:i32)->PagedShadowHzbRect{
 var r=pagedShadowScreenRect(vec4i(0,0,mapTexels,mapTexels),cull);
 r.depth+=1e-8;
 return PagedShadowHzbRect(pagedShadowPageLevelRect(r));
}
fn pagedShadowHzbPageSeen(h:PagedShadowHandle,mipLevel:u32,r:PagedShadowHzbRect,x:u32,y:u32)->bool{
 if(pagedShadowCast.useHzb==0u){return true;}
 return pagedShadowPageVisibleHzb(h,mipLevel,r.rect,x,y,false,true);
}
`,
)

/** What a record's fourth words say of its box. */
const CAST_FACTS_TEXT = /* wgsl */ `  if((axes[1].w&CAST_FINER)!=0u){
   // A cluster's whose finer group came in, in every view: the words of the views and of the offset are its error's.
   inst.flags|=select(0u,PAGED_SHADOW_BOX_REACH,(axes[1].w&CAST_REACH)!=0u);
   inst.finerRadius=bitcast<f32>(axes[0].w);
   inst.finerError=bitcast<f32>(axes[2].w);
  }else{
   inst.views=axes[0].w;
   inst.offsetBits=axes[1].w;
   inst.offsetDisableSq=bitcast<f32>(axes[2].w);
  }
`

/** The stale of the list's records, then the CPU's boxes, over the previous frame's maps
 *  (`pagedShadowStaleBoxPages`), the pages tested against the pyramid where the layout holds it. */
export const castInvalidationWgsl = (layout: PagedShadowLayout) =>
  pagedShadowInvalidationProgram(
    layout,
    /* wgsl */ `
${wgslConsts({ MOBILITY_SHADOWLESS, CAST_TRAIL, CAST_FINER, CAST_REACH })}
@group(1) @binding(0) var<uniform> pagedShadowCast:PagedShadowCastParams;
@group(1) @binding(1) var<storage,read> pagedShadowCastMaps:array<u32>;
@group(1) @binding(2) var<storage,read> pagedShadowCasts:array<vec4u>;
@group(1) @binding(3) var<storage,read> pagedShadowCastBoxes:array<vec4u>;
@compute @workgroup_size(WORKGROUP_THREADS)
fn ${CAST_INVALIDATION_ENTRY}(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nwg:vec3u,@builtin(local_invocation_index) lidx:u32){
 let thread=flatIndex(wid,nwg,1u)*WORKGROUP_THREADS+lidx;
 let maps=pagedShadowCast.mapCount;
 if(maps==0u){return;}
 let header=pagedShadowCasts[0];
 let records=castRecords(arrayLength(&pagedShadowCasts));
 let box=thread/maps;
 if(box>=castTotal(header,records,pagedShadowCast.boxCount)){return;}
 var inst=PagedShadowInvalidationInstance(vec3f(0.0),0u,vec3f(UNBOUNDED_EXTENT,0.0,0.0),0xffffffffu,vec3f(0.0,UNBOUNDED_EXTENT,0.0),0u,vec3f(0.0,0.0,UNBOUNDED_EXTENT),0.0,0.0,0.0);
 if(!castsWhole(header,records)){
  var record:vec4u;
  var axes:array<vec4u,3>;
  if(box<header.x){
   let at=1u+4u*box;
   record=pagedShadowCasts[at];
   axes=array<vec4u,3>(pagedShadowCasts[at+1u],pagedShadowCasts[at+2u],pagedShadowCasts[at+3u]);
  }else{
   let at=4u*(box-header.x);
   record=pagedShadowCastBoxes[at];
   axes=array<vec4u,3>(pagedShadowCastBoxes[at+1u],pagedShadowCastBoxes[at+2u],pagedShadowCastBoxes[at+3u]);
  }
  // A placement that casts no shadow stales no page.
  if((axes[1].w&MOBILITY_SHADOWLESS)!=0u){return;}
  inst.centre=bitcast<vec3f>(record.xyz);
  inst.axisX=bitcast<vec3f>(axes[0].xyz);
  inst.axisY=bitcast<vec3f>(axes[1].xyz);
  inst.axisZ=bitcast<vec3f>(axes[2].xyz);
  inst.flags=select(0u,PAGED_SHADOW_BOX_MOVING,bitcast<f32>(record.w)<0.0)|select(0u,PAGED_SHADOW_BOX_TRAIL,(axes[1].w&CAST_TRAIL)!=0u)|select(0u,PAGED_SHADOW_BOX_FINER,(axes[1].w&CAST_FINER)!=0u);
${CAST_FACTS_TEXT} }
 let mapId=pagedShadowCastMaps[thread%maps];
 if(mapId>=arrayLength(&pagedShadowProjectionData)){return;}
 pagedShadowStaleBoxPages(pagedShadowProjectionOf(pagedShadowHandleFromId(mapId)),inst);
}
`,
    [
      CAST_PARAMS,
      CAST_TOTAL,
      CAST_RECORDS,
      UNBOUNDED_EXTENT_WGSL,
      layout.occlusion ? CAST_HZB_WGSL : PAGED_SHADOW_NO_HZB_WGSL,
    ],
  )

/** The arguments' kernel's entry. */
export const CAST_ARGS_ENTRY = 'pagedShadowCastArgs'

/** One thread: the stale's indirect arguments, its workgroups over every (record, map) pair, in
 *  rows (`groupGrid`). */
export const CAST_ARGS_WGSL = wgslProgram(
  /* wgsl */ `
@group(0) @binding(0) var<uniform> pagedShadowCast:PagedShadowCastParams;
@group(0) @binding(1) var<storage,read> casts:array<vec4u>;
@group(0) @binding(2) var<storage,read_write> args:array<u32>;
@compute @workgroup_size(1) fn ${CAST_ARGS_ENTRY}(){
 let count=castTotal(casts[0],castRecords(arrayLength(&casts)),pagedShadowCast.boxCount);
 let grid=groupGrid(ceilDiv(count*pagedShadowCast.mapCount,WORKGROUP_THREADS));
 args[0]=grid.x;
 args[1]=grid.y;
 args[2]=1u;
}`,
  [CAST_PARAMS, GROUP_GRID_WGSL, CAST_TOTAL, CAST_RECORDS, ceilDivWgsl, WORKGROUP_THREADS_WGSL],
)
