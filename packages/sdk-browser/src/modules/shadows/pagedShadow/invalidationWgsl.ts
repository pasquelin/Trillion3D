import { PAGED_SHADOW_PAGE_MARKS_GATHER_WGSL } from './pageGatherWgsl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
/**
 * Cache invalidation shaders (step 7): the load-balanced instance-page invalidation, with the
 * helpers it needs (frustum box cull, screen rect, mip level of a rect — the render cull's, from
 * `invalidation/boxCullWgsl.ts` —, page overlap, page cache).
 *
 * Everything reads the PREVIOUS frame's paged shadow map state: `pagedShadow` = prev uniforms, prev projection data,
 * prev page marks, prev allocated page rect bounds; the invalidation bits are OR'ed into the prev
 * page requests, which the pool's page carry (step 4) folds into the pool page info.
 *
 * An instance (`PagedShadowInvalidationInstance`) is an oriented world box and one flag (cached as dynamic): its
 * centre and its three half axes, and what says whether its offset puts it in the dynamic layer of a
 * map (`pagedShadowCachesAsStatic`). The one entry that builds them is
 * the shadow changes' (`invalidation/castInvalidationWgsl.ts`), from the list's records.
 */
import {
  MOBILITY_OFFSET_ALWAYS,
  MOBILITY_OFFSET_INVALIDATES,
} from '../../../lighting/shadows/mobilityBits.ts'
import {
  PAGED_SHADOW_BOX_CULL_WGSL,
  PAGED_SHADOW_OFFSET_GROWS_WGSL,
  PAGED_SHADOW_VIEW_LENS_WGSL,
} from './invalidation/boxCullWgsl.ts'
import { DAG_EDGE_SCALES_WGSL } from '../../../geometry/dag/shader/error.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../lighting/shadows/pagedShadow/constants.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from '../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import {
  pagedShadowBindingsWgsl,
  type PagedShadowBindingSpec,
} from '../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../lighting/shadows/pagedShadow/layout.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, type WgslDecl } from '../../../../../math/src/wgsl/decl.ts'

/** The instance flags: its box is cached as dynamic (its casters already moving), else as static; it
 *  is a mover's trail (\`CAST_TRAIL\`, \`../../../lighting/shadows/casters/castChanges.ts\`), staled for the pages that kept their
 *  dynamic layer as the mover passed; it is a cluster's whose finer group came in (\`CAST_FINER\`), told to
 *  the pages it touches at the mips that ask that group: those that wait for one are drawn again, the others
 *  keep their cache (\`pagedShadowCarryPages\`); or its finer shapes' (\`CAST_REACH\`), told as waiting. */
const PAGED_SHADOW_BOX_MOVING = 1,
  PAGED_SHADOW_BOX_TRAIL = 2,
  PAGED_SHADOW_BOX_FINER = 4,
  PAGED_SHADOW_BOX_REACH = 8

/** Group 0: the previous frame's paged shadow map state */
export const PAGED_SHADOW_INVALIDATION_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0, prev: true, name: 'pagedShadow' },
  { resource: 'projectionData', binding: 1, prev: true, name: 'pagedShadowProjectionData' },
  { resource: 'pageMarks', binding: 2, prev: true, name: 'pagedShadowPageMarks' },
  { resource: 'mappedRects', binding: 3, prev: true, name: 'pagedShadowMappedRects' },
  {
    resource: 'pageRequests',
    binding: 4,
    prev: true,
    access: 'atomic',
    name: 'pagedShadowPageRequests',
  },
]

/** The oriented world box an invalidation stales the pages of, and its flag. */
const PAGED_SHADOW_INVALIDATION_INSTANCE_WGSL = wgslBlock(
  'PAGED_SHADOW_INVALIDATION_INSTANCE_WGSL',
  [],
  `
struct PagedShadowInvalidationInstance{centre:vec3f,flags:u32,axisX:vec3f,views:u32,axisY:vec3f,offsetBits:u32,axisZ:vec3f,offsetDisableSq:f32,finerRadius:f32,finerError:f32,}
${wgslConsts({ PAGED_SHADOW_BOX_MOVING, PAGED_SHADOW_BOX_TRAIL, PAGED_SHADOW_BOX_FINER, PAGED_SHADOW_BOX_REACH, MOBILITY_OFFSET_ALWAYS, MOBILITY_OFFSET_INVALIDATES })}
`,
)

/** Page-rect overlap and static caching (the box cull, its rect and the fine-caster test are the
 *  shared `PAGED_SHADOW_BOX_CULL_WGSL`'s), then the stale of one instance's pages (`pagedShadowStaleBoxPages`): what
 *  every invalidation entry runs over the previous frame's maps. */
const PAGED_SHADOW_STALE_PAGES_WGSL = wgslBlock(
  'PAGED_SHADOW_STALE_PAGES_WGSL',
  [
    PAGED_SHADOW_INVALIDATION_INSTANCE_WGSL,
    PAGED_SHADOW_BOX_CULL_WGSL,
    PAGED_SHADOW_VIEW_LENS_WGSL,
    DAG_EDGE_SCALES_WGSL,
    PAGED_SHADOW_OFFSET_GROWS_WGSL,
    PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  ],
  `
/** A page rect that holds no page: its first corner past its last. */
const PAGED_SHADOW_EMPTY_PAGE_RECT:vec4u=vec4u(0xffffffffu,0xffffffffu,0u,0u);
/** Clips the page rect of a pixel rect to the allocated bounds (at map id · 8 + mip). */
fn pagedShadowMappedRectPages(pixels:vec4i,h:PagedShadowHandle,mipLevel:u32)->vec4u{
 let pagesRect=vec4u(pixels)>>vec4u(PAGED_SHADOW_LOG2_PAGE);
 let i=h.id*PAGED_SHADOW_MIPS+mipLevel;
 var bounds=PAGED_SHADOW_EMPTY_PAGE_RECT;
 if(i<arrayLength(&pagedShadowMappedRects)){bounds=pagedShadowMappedRects[i];}
 return vec4u(max(pagesRect.xy,bounds.xy),min(pagesRect.zw,bounds.zw));
}
/** Whether an instance's offset is allowed in a map: its placement's offset invalidates its shadows,
 *  and a surface always evaluates it or the map's level is not past the distance its object stops at. */
fn pagedShadowOffsetAllowed(inst:PagedShadowInvalidationInstance,pd:PagedShadowProjectionData)->bool{
 return pagedShadowOffsetGrows((inst.offsetBits&MOBILITY_OFFSET_INVALIDATES)!=0u,(inst.offsetBits&MOBILITY_OFFSET_ALWAYS)!=0u,inst.offsetDisableSq,pd.wpoThreshold);
}
/** Whether an instance is cached as static in a map: its view is cached, its box does not move, and
 *  its offset is not allowed there. */
fn pagedShadowCachesAsStatic(inst:PagedShadowInvalidationInstance,pd:PagedShadowProjectionData)->bool{
 return !pd.uncached&&(inst.flags&PAGED_SHADOW_BOX_MOVING)==0u&&!pagedShadowOffsetAllowed(inst,pd);
}

fn pagedShadowMarkStale(o:PagedShadowTableCell,flags:u32){
 let i=pagedShadowTableIndex(o.tableXY);
 if(i<arrayLength(&pagedShadowPageRequests)){atomicOr(&pagedShadowPageRequests[i],flags);}
}
/** Whether a map's mip shows an error \`error\`, over the maps' tolerance, judged in a ball of clip centre \`clip\` and radius
 *  \`radius\`: as the render cull judges a cluster behind (\`pagedShadowRenderLodAt\`), the ball holding the cluster's own. */
fn pagedShadowAsksFiner(pd:PagedShadowProjectionData,clip:vec4f,radius:f32,error:f32,mip:u32)->bool{
 let lens=pagedShadowViewLens(pd.lightViewToClip,mip);
 let v=vec3f(clip.x/pd.lightViewToClip[0][0],clip.y/pd.lightViewToClip[1][1],-clip.w);
 return edgeScalesAt(v,radius,lens.near,lens.perspective).x<=lens.focal*error;
}
/** Invalidates the pages of one instance. */
fn pagedShadowStaleBoxPages(pd:PagedShadowProjectionData,inst:PagedShadowInvalidationInstance){
 // A box staled in some views' maps alone (an instance whose cache state turned there).
 if(((inst.views>>pd.viewSlot)&1u)==0u){return;}
 // A map over a receiver cover draws its dynamic layer again each frame: a box cached as dynamic in it stales nothing.
 let staticBox=pagedShadowCachesAsStatic(inst,pd);
 // The coarse pages of such a map keep theirs, a finer level missing there too.
 let finer=(inst.flags&PAGED_SHADOW_BOX_FINER)!=0u;
 if(pd.useCover&&!staticBox&&!finer){return;}
 let sunMap=pd.lightKind==LIGHT_KIND_DIRECTIONAL;
 // The box's centre in the shadow view's shifted space (the origin shift split high and low).
 let translation=(inst.centre+pd.originShiftHigh)+pd.originShiftLow;
 // Its half axes and that translation, as a matrix carrying the unit box (extent one) to the oriented
 // one.
 let localToShifted=mat4x4f(
  vec4f(inst.axisX,0.0),
  vec4f(inst.axisY,0.0),
  vec4f(inst.axisZ,0.0),
  vec4f(translation,1.0));
 let unitExtent=vec3f(1.0);
 // The radius of the box's bounding sphere: the length of its extents scaled by its axes' lengths.
 let boxRadius=sqrt(dot(inst.axisX,inst.axisX)+dot(inst.axisY,inst.axisY)+dot(inst.axisZ,inst.axisZ));
 // Distance cull for local lights, on the bounds' shifted centre — the translation itself: its
 // product with the matrix differs from it in a zero's sign alone, which a length cannot see.
 let shiftedCenter=translation;
 if(!sunMap){
  let r=pd.lightRange+boxRadius;
  if(dot(shiftedCenter,shiftedCenter)>r*r){return;}
 }
 let isOrtho=sunMap;
 let nearClip=!sunMap;
 // The box to clip space through its local-to-shifted, then the view's shifted-to-clip.
 let toClip=pagedShadowShiftedToClip(pd.shiftedToMapUv);
 let boxPoint=pagedShadowBoxCullPoint(vec3f(0.0),unitExtent,isOrtho,nearClip);
 let cull=pagedShadowBoxInView(toClip*(localToShifted*vec4f(boxPoint,1.0)),toClip*localToShifted[0],toClip*localToShifted[1],toClip*localToShifted[2],
  unitExtent,pd.lightViewToClip,isOrtho,nearClip);
 var pixelRadius=pagedShadowClipRadius(isOrtho,boxRadius,shiftedCenter,pd.lightViewToClip)*f32(PAGED_SHADOW_LEVEL0_TEXELS);
 if(!cull.inMapView){return;}
 // A map of one page (a distant light's: its last mip alone) has that page's static layer staled and
 // is done. Over a receiver cover only a box cached as static reaches here (a dynamic one returned
 // above); without a cover a box of either layer does.
 if(pd.distant){
  // Its turn in the schedule draws the finer level, no stale.
  if(finer){return;}
  let lastMip=PAGED_SHADOW_MIPS-1u;
  pagedShadowMarkStale(pagedShadowTableEntryAt(pagedShadowTableLevelOrigin(pd.handle,lastMip),lastMip,vec2u(0u,0u)),PAGED_SHADOW_META_STATIC_STALE);
  return;
 }
 // A mover's trail holds no page but those that kept their dynamic layer as it passed: the coarse pages of a map that
 // keeps theirs. A fine page drew each of its moves again, and one asked fine since it passed was drawn again whole.
 let trail=(inst.flags&PAGED_SHADOW_BOX_TRAIL)!=0u;
 if(trail&&!pd.coarseDynamicCached){return;}
 let staleBits=select(PAGED_SHADOW_META_DYNAMIC_STALE,PAGED_SHADOW_META_STATIC_STALE,staticBox);
 let staleStatic=(staleBits&PAGED_SHADOW_META_STATIC_STALE)!=0u;
 // A page the finer shapes reach out to lacks them whether a coarser cluster was drawn in it or not: it is told it waits.
 let finerBits=PAGED_SHADOW_META_FINER|select(0u,PAGED_SHADOW_META_DEFERRED,(inst.flags&PAGED_SHADOW_BOX_REACH)!=0u);
 let mipCount=select(1,i32(PAGED_SHADOW_MIPS),pd.levelsLeft<=0);
 for(var mipLevel=i32(pd.finestMip);mipLevel<mipCount;mipLevel++){
  let mip=u32(mipLevel);
  // A mip that leaves the coarser cluster's error drew it as it asks: it lacks no finer level.
  if(finer&&!pagedShadowAsksFiner(pd,toClip*vec4f(shiftedCenter,1.0),inst.finerRadius,inst.finerError,mip)){continue;}
  let mapTexels=i32(PAGED_SHADOW_LEVEL0_TEXELS>>mip);
  let pixels=pagedShadowRectPixels(vec4i(0,0,mapTexels,mapTexels),cull);
  // All allocated pages, cached or not, referenced this frame or not.
  let pagesRect=pagedShadowMappedRectPages(pixels,pd.handle,mip);
  // A fine caster is looked for in fine pages alone, in the rect's hierarchical test; then any
  // allocated page of the rect is staled, but for the coarse pages of a map whose coarse pages keep
  // their dynamic layer, which a mover's box leaves.
  // A cluster's box says nothing of its object's size: the pages that lack a finer level are all looked for.
  let fineRect=!finer&&pagedShadowIsFineCaster(staleStatic,pixelRadius);
  pixelRadius*=0.5;
  // Hierarchical test: skip areas without any allocated page.
  if(pagedShadowTouchesMappedPage(pd.handle,mip,pagesRect,PAGED_SHADOW_PAGE_WANTED,fineRect)){
   let hzbRect=pagedShadowHzbRectOf(cull,mapTexels);
   let levelOffset=pagedShadowTableLevelOrigin(pd.handle,mip);
   let wantedBits=PAGED_SHADOW_PAGE_WANTED|select(0u,PAGED_SHADOW_PAGE_FINE,pd.coarseDynamicCached&&!staleStatic&&!finer);
   // The marks a page is told by: a trail's leaves out the fine pages.
   let told=wantedBits|select(0u,PAGED_SHADOW_PAGE_FINE,trail);
   for(var y=pagesRect.y;y<=pagesRect.w;y++){
    for(var x=pagesRect.x;x<=pagesRect.z;x++){
     let markCell=pagedShadowTableEntryAt(levelOffset,mip,vec2u(x,y));
     let pageMarks=pagedShadowPageMarkWord(markCell);
     // Every page the map holds, requested last frame or not.
     // A page the box is hidden on, in the previous frame's depth pyramid, keeps its cache.
     if((pageMarks&told)==wantedBits&&pagedShadowHzbPageSeen(pd.handle,mip,hzbRect,x,y)){
      // Not through the page table: pages not requested last frame are not in it, but still
      // hold cached data. The next page address remap picks the bits up.
      pagedShadowMarkStale(markCell,select(staleBits,finerBits,finer));
     }
    }
   }
  }
 }
}
`,
)

/** The stale of an instance's pages tests no page against a depth pyramid: its hooks
 *  (\`pagedShadowHzbRectOf\`, \`pagedShadowHzbPageSeen\`) always see the page. A module that does gives its own
 *  (\`invalidation/hzbWgsl.ts\`). */
export const PAGED_SHADOW_NO_HZB_WGSL = wgslBlock(
  'PAGED_SHADOW_NO_HZB_WGSL',
  [],
  `
struct PagedShadowHzbRect{unused:u32,}
fn pagedShadowHzbRectOf(cull:PagedShadowBoxInView,mapTexels:i32)->PagedShadowHzbRect{return PagedShadowHzbRect(0u);}
fn pagedShadowHzbPageSeen(h:PagedShadowHandle,mipLevel:u32,r:PagedShadowHzbRect,x:u32,y:u32)->bool{return true;}
`,
)

/** An invalidation module over the previous frame's maps (group 0, `PAGED_SHADOW_INVALIDATION_SPECS`): its
 *  own group 1 and entry point (`text`) with the declarations it names (`deps`), and the stale of
 *  an instance's pages they call (`pagedShadowStaleBoxPages`), which asks the module's hooks
 *  (\`pagedShadowHzbRectOf\`, \`pagedShadowHzbPageSeen\`: \`PAGED_SHADOW_NO_HZB_WGSL\` or the pyramid's) whether a page is seen. */
export function pagedShadowInvalidationProgram(
  layout: PagedShadowLayout,
  text: string,
  deps: readonly WgslDecl[] = [],
) {
  return wgslProgram(text, [
    ...deps,
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_HANDLE_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    PAGED_SHADOW_TABLE_ORIGIN_WGSL,
    PAGED_SHADOW_PROJECTION_DATA_WGSL,
    pagedShadowBindingsWgsl(0, PAGED_SHADOW_INVALIDATION_SPECS, layout),
    PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
    PAGED_SHADOW_PAGE_MARKS_GATHER_WGSL,
    PAGED_SHADOW_STALE_PAGES_WGSL,
    FLAT_INDEX_WGSL,
    WORKGROUP_THREADS_WGSL,
  ])
}
