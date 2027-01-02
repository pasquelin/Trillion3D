import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../../gpu/dispatch/grid.ts'
import { CUT_RULE_WGSL } from '../../../../geometry/cut/rule.ts'
import { DAG_EDGE_SCALES_WGSL } from '../../../../geometry/dag/shader/error.ts'
import {
  pagedShadowBoxCullBlock,
  PAGED_SHADOW_BOX_VIEW_WGSL,
  PAGED_SHADOW_CASTER_BOX_CULL_WGSL,
  PAGED_SHADOW_OFFSET_GROWS_WGSL,
  PAGED_SHADOW_VIEW_LENS_WGSL,
} from '../invalidation/boxCullWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_PAGE_MARKS_GATHER_WGSL } from '../pageGatherWgsl.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_PAGE_LOOKUP_WGSL,
} from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { prefilteredDeps } from '../../../../lighting/shadows/pagedShadow/prefilteredWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import {
  type PagedShadowBindingSpec,
  pagedShadowBindingsWgsl,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, wgslVariants } from '../../../../../../math/src/wgsl/decl.ts'
import {
  PAGED_SHADOW_FEEDBACK_WGSL,
  PAGED_SHADOW_RENDER_PARAMS_WGSL,
  PAGED_SHADOW_RENDER_RECORD_WGSL,
} from './renderParamsWgsl.ts'
import { pagedShadowRenderOverlapBlock } from './renderOverlapWgsl.ts'
import { PAGED_SHADOW_OCCLUSION_TEST_WGSL } from '../occlusion/occlusionTestWgsl.ts'
import { LIGHT_GROUPS_WGSL } from '../../../../lighting/lightGroupsWgsl.ts'

/**
 * THE SHADOW RASTER'S CULL: every caster the candidates list (`renderCandidatesWgsl.ts`) against
 * every map of the view pass, in one dispatch. The page overlap and page cache it reads
 * live in `renderOverlapWgsl.ts`, the box cull in `../invalidation/boxCullWgsl.ts`, the bin that
 * follows in `renderBinWgsl.ts`.
 *
 * A thread a (caster, listed map): the light groups the two share (a caster in none of the
 * light's casts none into its maps), the light's culling volume — a local light's range sphere, a
 * sun's far-shadow distance — then the map's listed mip views (`pagedShadowRenderCullViews`): the caster's
 * layer, and the map's frustum (the box frustum test with the dynamic depth cull range) once for all its
 * views, then,
 * for each mip, a view of its own: the level of detail the view takes of the caster
 * (`pagedShadowRenderLodAt`), its page rect clipped to the layer's stale rect, its overlap with a page to
 * draw (page-mark pyramid and receiver cover), and the rect walked by windows of
 * `PAGED_SHADOW_RENDER_WINDOW_PAGES` pages a side (`PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE` for the software raster): each page whose flags
 * hold the caster's stale layer joins the window, and a window with one such page at least is
 * emitted, one record, its rect clipped to them. Where the device binds the page table and the raster
 * marks in the cull (`pagedShadowCullMarks`), each page that joins a window is marked drawn there, as the
 * cull marks a page it keeps, and the rect is clipped to the pages that are ones to draw at
 * their level; otherwise the bin that follows marks the pages of the record's rect (`renderBinWgsl.ts`).
 * The raster draws the record's rect in the pages to draw (`pagedShadowRenderPoolTexel`).
 *
 * With the occlusion culling (`../occlusion/occlusionTestWgsl.ts`), the cull runs twice a view pass. The first
 * (`pagedShadowRenderCullFirst`) tests each mip view that overlaps a page to draw against the previous
 * frame's pyramid: a caster hidden there emits nothing, marks nothing, and is held back — the
 * candidate, the view and the mip — from the end of the list (`pagedShadowRenderHold`). The second
 * (`pagedShadowRenderCullSecond`), once the first's records are drawn and the pyramid built over them, a
 * thread a record held back, culls that view and mip again — its level of detail as the first chose
 * it —, tests it against this frame's pyramid and emits it where visible. The post cull
 * (`pagedShadowRenderCullPost`) does the same for the casters the descent found behind the nodes the
 * previous pyramid hid (`../traversal/`), a thread a caster and a listed light: their level of
 * detail chosen here, each mip view tested against this frame's pyramid. Without a previous
 * pyramid, one cull with no test (`pagedShadowRenderCull`).
 *
 * Bounds: a world sphere and a world box per caster. The map's frustum, the light's range, the depth
 * range, the page rect and the previous image's occlusion test all cull the box (its centre and three
 * half axes; the previous image's under the placement's previous pose); the level of detail and the
 * raster choice measure the sphere, and the instance's ball
 * (\`inst\`) is the object's, judged whole.
 */
/** @internal Group 0 of `pagedShadowRenderCull` (paged shadow map resources of the current frame). */
export const PAGED_SHADOW_RENDER_CULL_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'pageMarks', binding: 1 },
  { resource: 'receiverCover', binding: 2 },
  { resource: 'staleRects', binding: 3 },
  { resource: 'projectionData', binding: 4 },
]

/** Group 0 of `pagedShadowRenderCull` where the cull marks the pages it emits drawn (`pagedShadowCullMarks`): the page table, which says
 *  which pages are mapped and which are ones to draw, and the raster marks. */
const PAGED_SHADOW_RENDER_CULL_MARKING_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'pageTable', binding: 5 },
  { resource: 'rasterMarks', binding: 6, access: 'read_write' },
]

/** Group 0 of `pagedShadowRenderCull`, by whether the cull marks the pages drawn (`marks`). */
export const pagedShadowRenderCullSpecs = (marks: boolean): readonly PagedShadowBindingSpec[] =>
  marks
    ? [...PAGED_SHADOW_RENDER_CULL_SPECS, ...PAGED_SHADOW_RENDER_CULL_MARKING_SPECS]
    : PAGED_SHADOW_RENDER_CULL_SPECS

/** The raster marks a drawn page takes, and their store: the cull's (`pagedShadowRenderEmit`) or, on a device
 *  that gives it too few storage buffers, the bin's (`renderBinWgsl.ts`). */
export const PAGED_SHADOW_RASTER_MARKS_WGSL = wgslBlock(
  'PAGED_SHADOW_RASTER_MARKS_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_PAGE_ADDRESS_WGSL],
  `/** The raster marks a drawn page takes: its static or dynamic drawn bit; where the caster invalidates
 *  the page, its stale bit of the layer, else where an offset is allowed on it the offset bit (16); and,
 *  additively, the bit of a level of detail behind (32). */
fn pagedShadowRasterMarkBits(staticLayer:bool,staleAfter:bool,offsetAllowed:bool,lodBehind:bool)->u32{
 var flags=select(1u,2u,staticLayer);
 if(staleAfter){
  flags|=select(4u,8u,staticLayer);
 }else if(offsetAllowed){
  flags|=16u;
 }
 if(lodBehind){flags|=32u;}
 return flags;
}
/** The two drawn bits of \`pagedShadowRasterMarkBits\`, a layer's each: a page no texel of the caster can
 *  reach takes its other marks without them. */
const PAGED_SHADOW_DRAWN_MARK_BITS:u32=3u;
/** Marks a pool page drawn. */
fn pagedShadowMarkDrawnPage(page:PagedShadowTableEntry,markBits:u32){
 if(!page.thisLevelMapped){return;}
 let drawnPool=pagedShadowPoolIndexOf(page.physicalAddress);
 let n=pagedShadow.poolPages;
 for(var s=0u;s<PAGED_SHADOW_DIRTY_SLICES;s++){
  if((markBits&(1u<<s))!=0u){pagedShadowRasterMarksStore(n*s+drawnPool,1u);}
 }
}
`,
)

/** The edge scale and the error comparison of a map's mip view, as the camera's cut makes them (`edgeScalesAt`, `errorShows`): multiplied out, no division. The cull's
 *  level of detail and raster choice and the shadow views' descent's (`../traversal/traversalWgsl.ts`). */
export const PAGED_SHADOW_RENDER_EDGE_SCALE_WGSL = wgslBlock(
  'PAGED_SHADOW_RENDER_EDGE_SCALE_WGSL',
  [DAG_EDGE_SCALES_WGSL, PAGED_SHADOW_VIEW_LENS_WGSL],
  `/** The projected edge scales — the smallest and the largest, over the ball, of a point's depth times the
 *  cosine of its angle to the axis (\`edgeScalesAt\`, the camera cut's own) — of the ball of shifted
 *  centre \`centre\` and world radius \`radius\` in a map's view: the ball in the view's own space, its
 *  clip by \`toClip\`, the depth its weight and the side its x and y over the projection's scale. Zero
 *  for a ball wholly behind the near plane; \`lens\` any mip's (the near plane and the kind of view are
 *  the view's). A scale is the mip's own to read: an error spans \`error · lens.focal / scale\` pixels. */
fn pagedShadowRenderEdgeScales(centre:vec3f,radius:f32,toClip:mat4x4f,viewToClip:mat4x4f,lens:PagedShadowViewLens)->vec2f{
 let clip=toClip*vec4f(centre,1.0);
 let v=vec3f(clip.x/viewToClip[0][0],clip.y/viewToClip[1][1],-clip.w);
 return edgeScalesAt(v,radius,lens.near,lens.perspective);
}
/** The smallest of them: what the level of detail and the raster choice are judged at. */
fn pagedShadowRenderEdgeScale(centre:vec3f,radius:f32,toClip:mat4x4f,viewToClip:mat4x4f,lens:PagedShadowViewLens)->f32{
 return pagedShadowRenderEdgeScales(centre,radius,toClip,viewToClip,lens).x;
}
/** Whether an error \`error\` shows at edge scale \`scale\` of a view whose pixels per unit at depth one
 *  are \`focal\`, at the shadows' threshold: \`scale · t <= focal · error\`, the threshold multiplied
 *  out, a zero error never (the camera's \`errorShows\`). */
fn pagedShadowRenderErrorShows(scale:f32,error:f32,focal:f32)->bool{
 return error>0.0&&scale*params.threshold<=focal*error;
}
`,
)

/** In a level of a prefiltered distant shadow, every caster, static or not, is cut by the level's band
 *  (`dynamicDepthCullRange`: its inner and outer clip depth) and not by the dynamic range: it is drawn
 *  where it reaches in front of the band's outer end. */
const PREFILTERED_DEPTH_RANGE_TEXT = ` if(pagedShadowMapPrefiltered(pd)){return cull.clipLow.z<pd.dynamicDepthCullRange.y;}
`

/** A caster wholly inside the band's inner end (past it from the light) is drawn into the pages the view
 *  asked alone: its mask asks `PAGED_SHADOW_PAGE_PRIMARY` of the pages. */
const PREFILTERED_MARK_MASK_TEXT = `
/** The marks a caster of layer \`layer\` asks of the pages it draws into in map \`pd\`: its layer's, and
 *  in a level of a prefiltered distant shadow the primary request where its box \`cull\` lies wholly
 *  inside the band's inner end. */
fn pagedShadowCasterMarkMask(layer:PagedShadowCasterLayer,cull:PagedShadowBoxInView,pd:PagedShadowProjectionData)->u32{
 if(pagedShadowMapPrefiltered(pd)&&cull.clipHigh.z<pd.dynamicDepthCullRange.x){return layer.markMask|PAGED_SHADOW_PAGE_PRIMARY;}
 return layer.markMask;
}`

/**
 * The layer a caster draws into in a map, the cache-as-static decision made for it (the cull's,
 * \`pagedShadowRenderCullViews\`, and the shadow views' descent's, \`../traversal/traversalWgsl.ts\`): the static layer where the map
 * is cached and the caster is neither dynamic (\`dynamicCaster\`) nor cached as dynamic in the map's view (\`viewBits\` bit
 * \`viewSlot\`), else the dynamic one; one in the static layer whose cache state turned this frame (bit 16 + \`viewSlot\`)
 * draws into every wanted page. With the marks of the pages it draws into, and the two tests the layer
 * decides: the dynamic layer's within the map's dynamic depth range (\`pagedShadowCasterInDepthRange\`) and the
 * receiver cover's, asked of every layer but the static one (\`pagedShadowCasterUsesCover\`).
 */
const casterLayerText = (
  prefiltered: boolean,
) => `struct PagedShadowCasterLayer{staticLayer:bool,transitioned:bool,markMask:u32,}
fn pagedShadowCasterLayer(dynamicCaster:bool,viewBits:u32,pd:PagedShadowProjectionData)->PagedShadowCasterLayer{
 let staticLayer=!pd.uncached&&!dynamicCaster&&((viewBits>>pd.viewSlot)&1u)==0u;
 let transitioned=staticLayer&&((viewBits>>(16u+pd.viewSlot))&1u)!=0u;
 let markMask=select(select(PAGED_SHADOW_PAGE_DYNAMIC_STALE,PAGED_SHADOW_PAGE_STATIC_STALE,staticLayer),PAGED_SHADOW_PAGE_WANTED,transitioned);
 return PagedShadowCasterLayer(staticLayer,transitioned,markMask);
}
/** Whether a box cull \`cull\` of a caster of layer \`layer\` is within map \`pd\`'s dynamic depth range:
 *  only the dynamic layer is cut by it. */
fn pagedShadowCasterInDepthRange(layer:PagedShadowCasterLayer,cull:PagedShadowBoxInView,pd:PagedShadowProjectionData)->bool{
${prefiltered ? PREFILTERED_DEPTH_RANGE_TEXT : ''} return layer.staticLayer||pagedShadowInDynamicDepthRange(cull,pd.dynamicDepthCullRange);
}${prefiltered ? PREFILTERED_MARK_MASK_TEXT : ''}
/** Whether a caster of layer \`layer\` is asked over a receiver of map \`pd\`'s cover: not the static
 *  layer, whose pages may be kept whole. */
fn pagedShadowCasterUsesCover(layer:PagedShadowCasterLayer,pd:PagedShadowProjectionData)->bool{return pd.useCover&&!layer.staticLayer;}
`

/** The caster layer block of a set whose layout says whether it holds the prefiltered distant shadow. */
export const pagedShadowCasterLayerBlock = wgslVariants((prefiltered) =>
  wgslBlock(
    prefiltered ? 'PAGED_SHADOW_CASTER_LAYER_PREFILTERED_WGSL' : 'PAGED_SHADOW_CASTER_LAYER_WGSL',
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_BOX_VIEW_WGSL,
      ...prefilteredDeps(prefiltered),
    ],
    casterLayerText(prefiltered),
  ),
)

/** Where the cull declares the mask its pages are asked by (`markMask`), and what its hidden test takes.
 *  Plain, the layer's, declared with the layer. In a level of a prefiltered distant shadow it is
 *  declared past the box cull, wholly inside the band's inner end asking the primary request of the
 *  pages the view asked alone (`pagedShadowCasterMarkMask`), and the hidden test is the layer's. */
const markMaskOf = wgslVariants((prefiltered) =>
  prefiltered
    ? {
        head: '',
        cull: '\n let markMask=pagedShadowCasterMarkMask(layer,cull,pd);',
        hidden: 'layer.markMask',
      }
    : { head: '\n let markMask=layer.markMask;', cull: '', hidden: 'markMask' },
)

const cullBindingsText = /* wgsl */ `@group(1) @binding(0) var<uniform> params:PagedShadowRenderParams;
@group(1) @binding(1) var<storage,read> views:array<vec4u>;
@group(1) @binding(2) var<storage,read> candidates:array<PagedShadowRenderCandidate>;
@group(1) @binding(3) var<storage,read_write> counts:array<atomic<u32>>;
@group(1) @binding(4) var<storage,read_write> records:array<vec4u>;
/**
 * Whether the raster emits the candidate's triangles in this map with corners 1 and 2 swapped, so
 * that a face toward the light is counter-clockwise as the rasterizer reads it (\`pagedShadowRenderVs\`). A
 * triangle's projected winding is its facing times the sign of D: for a perspective map, D = −det
 * of the UV matrix's u, v, w rows (the light at the shifted origin, those rows linear), for an
 * orthographic one det of its u, v, z rows (z toward the light, reversed Z); the page's NDC y turns
 * it once, and the rasterizer reads the winding in NDC, its framebuffer flip not counted. Swapped
 * where D > 0, against a row whose faces turn (\`PAGED_SHADOW_RENDER_CAND_FLIPPED\`); a two-sided row's tiers
 * cull no face, where the swap changes no covered pixel.
 */
fn pagedShadowRenderSwapped(m:mat4x4f,ortho:bool,flags:u32)->bool{
 let r3=select(vec3f(m[0].w,m[1].w,m[2].w),vec3f(m[0].z,m[1].z,m[2].z),ortho);
 let d=dot(vec3f(m[0].x,m[1].x,m[2].x),cross(vec3f(m[0].y,m[1].y,m[2].y),r3));
 let perspectiveSwap=d<0.0;
 let orthoSwap=d>0.0;
 return select(perspectiveSwap,orthoSwap,ortho)!=((flags&PAGED_SHADOW_RENDER_CAND_FLIPPED)!=0u);
}
/** Whether a map's mip view draws a candidate at its own level of detail: the engine's cut rule
 *  (\`drawsCompared\`) on its group's error and its parent's, shown or not at the edge scales of their
 *  balls in the view (\`ownScale\`, \`parentScale\`: \`pagedShadowRenderEdgeScale\`, the same for every mip) and the
 *  mip's pixels per unit \`focal\`, held to the shadows' threshold — each shadow view takes the cut it
 *  sees. The verdict: not drawn, drawn at its own
 *  level of detail, or drawn though its error is over the threshold because the finer level is not
 *  resident — a level of detail behind what the view asks. */
fn pagedShadowRenderLodAt(cand:PagedShadowRenderCandidate,ownScale:f32,parentScale:f32,focal:f32)->u32{
 let parentAbove=cand.errors.y<0.0||pagedShadowRenderErrorShows(parentScale,cand.errors.y,focal);
 let ownWithin=!pagedShadowRenderErrorShows(ownScale,cand.errors.x,focal);
 if(!drawsCompared(true,parentAbove,ownWithin,(cand.flags&PAGED_SHADOW_RENDER_CAND_CHILD_RESIDENT)!=0u)){return PAGED_SHADOW_RENDER_LOD_NOT_DRAWN;}
 return select(PAGED_SHADOW_RENDER_LOD_BEHIND,PAGED_SHADOW_RENDER_LOD_OWN,ownWithin);
}
/** The largest magnitude of a point's coordinates. */
fn pagedShadowMaxAbs(p:vec3f)->f32{return max(max(abs(p.x),abs(p.y)),abs(p.z));}
/** Half axis \`a\` of a candidate's box held to the share \`fit\` of it its tight box takes
 *  (\`tightFit\`), then grown along itself by \`grow\`. */
fn pagedShadowTightAxis(a:vec3f,fit:f32,grow:f32)->vec3f{
 let full=length(a);
 return select(a,a*(fit+grow/full),full>0.0);
}
/** A place of the list, for a record to draw or one held back: false past its capacity, the place
 *  counted all the same — the places asked, past the capacity too, which the argument kernel after the
 *  cull reads to tell a list asked more than it holds (\`pagedShadowRenderArgsBin\`,
 *  \`PAGED_SHADOW_OVERFLOW_RECORDS\`). */
fn pagedShadowRenderTake()->bool{return atomicAdd(&counts[PAGED_SHADOW_RENDER_COUNT_TAKEN],1u)<params.recordCapacity;}
/** A mip view the first cull holds back: candidate \`k\`, its mip view's place \`viewIndex\` (the
 *  views' pass lists a view a map and a mip), from the end of the list. */
fn pagedShadowRenderHold(k:u32,viewIndex:u32){
 if(!pagedShadowRenderTake()){return;}
 let held=atomicAdd(&counts[PAGED_SHADOW_RENDER_COUNT_HELD],1u);
 records[params.recordCapacity-1u-held]=vec4u(k,viewIndex,0u,0u);
}`

/** In the throttled program, a record counts once, for the map and the raster it is drawn by: the
 *  clusters of the performance feedback, in the totals and in the map's entry. */
const cullCountedText = /* wgsl */ `
   if(!counted){
    counted=true;
    let raster=select(PAGED_SHADOW_FEEDBACK_HW,PAGED_SHADOW_FEEDBACK_SW,bin>=PAGED_SHADOW_RENDER_SOFTWARE_BIN);
    atomicAdd(&counts[PAGED_SHADOW_RENDER_FEEDBACK+raster],1u);
    atomicAdd(&counts[PAGED_SHADOW_RENDER_FEEDBACK+PAGED_SHADOW_FEEDBACK_HEADER_WORDS+PAGED_SHADOW_FEEDBACK_ENTRY_WORDS*h.id+raster],1u);
   }`

/** The marks every page of a record takes, from the record's own bits (\`word\`, the record's second word). */
const RECORD_MARK_BITS_TEXT = /* wgsl */ `
 let tagged=vec4u(row,word,0u,0u);
 let markBits=pagedShadowRasterMarkBits(pagedShadowRecordStatic(tagged)!=0u,pagedShadowRecordDeforms(tagged),pagedShadowRecordOffsetAllowed(tagged),pagedShadowRecordLodBehind(tagged));`

/** A page the window's flags matched: marked where it is mapped — drawn only where the caster's
 *  vertices may reach it, inside \`tightRect\`; its other marks, its layer's invalidation among them,
 *  wherever its rect lies —, then left out of the record's rect where it is not a page to draw at its
 *  level; a page to draw inside \`tightRect\` keeps the window's record. */
const PAGE_MARK_TEXT = /* wgsl */ `
     let entry=pagedShadowTableEntryAtOffset(cell);
     let inTight=all(page>=tightRect.xy)&&all(page<=tightRect.zw);
     pagedShadowMarkDrawnPage(entry,select(markBits&~PAGED_SHADOW_DRAWN_MARK_BITS,markBits,inTight));
     if(!entry.thisLevelDrawable){continue;}
     reached=reached||inTight;`

/** A window none of whose pages to draw the caster's vertices may reach: no record, its texels none
 *  of the caster's; counted for the throttle as its record would be. */
const unreachedText = (throttled: boolean) => /* wgsl */ `
   if(!reached){${throttled ? cullCountedText : ''}continue;}`

const cullSoftwareEmitText = (throttled: boolean, marks: boolean) => /* wgsl */ `
/** Whether a caster is the software raster's in a map's mip view: its longest edge spans no more than \`params.hardwareEdge\` pixels at the nearest point of
 *  its level of detail's sphere — of its whole sphere where its vertices move —, \`scale\` the edge scale
 *  of that sphere in the view (\`pagedShadowRenderEdgeScale\`) and \`focal\` the mip's pixels per unit: the hardware
 *  raster's where \`scale · hardwareEdge < edge · focal\`, multiplied out —, its box crosses neither the near nor the far plane (\`cull\`), and it is neither
 *  tessellated nor a voxel row, which the hardware raster alone draws; none while the software raster
 *  is off (\`hardwareEdge\` 0) or the edge unknown. */
fn pagedShadowRenderSoftware(cand:PagedShadowRenderCandidate,scale:f32,focal:f32,cull:PagedShadowBoxInView,tessellated:bool)->bool{
 if(params.hardwareEdge<=0.0||!(cand.edge>0.0)||tessellated||(cand.corners&PAGED_SHADOW_RENDER_VOXEL_BIT)!=0u||cull.pastNear||cull.pastFar){return false;}
 return cand.edge*focal<=scale*params.hardwareEdge;
}
/** The records of a caster's page rect \`pagesRect\` in map \`h\`'s mip \`mipLevel\`, a window of
 *  \`side\` pages a side at a time — \`PAGED_SHADOW_RENDER_WINDOW_PAGES\` for the hardware raster,
 *  \`PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE\` for the software raster —: the window clipped to the pages
 *  whose flags hold the caster's stale layer (\`markMask\`)${marks ? ', each marked (`word` says how: drawn only inside `tightRect`), then to those that are pages to draw' : ''}, and one record a window that holds one${marks ? " and one inside `tightRect`, the pages the caster's vertices may reach (the rect itself for a caster bounded by its box alone): a window past them takes none of its texels" : ''},
 *  in the bin \`bin\` and counted with it — none past the list's capacity, counted all the same. */
fn pagedShadowRenderEmit(row:u32,word:u32,bin:u32,h:PagedShadowHandle,mipLevel:u32,pagesRect:vec4u,markMask:u32,side:u32,tightRect:vec4u){
 let levelOffset=pagedShadowTableLevelOrigin(h,mipLevel);${marks ? RECORD_MARK_BITS_TEXT : ''}${throttled ? '\n var counted=false;' : ''}
 for(var wy=pagesRect.y;wy<=pagesRect.w;wy+=side){
  for(var wx=pagesRect.x;wx<=pagesRect.z;wx+=side){
   let window=vec2u(wx,wy);
   let end=min(window+vec2u(side-1u),pagesRect.zw);
   var found=false;${marks ? '\n   var reached=false;' : ''}
   var first=end;
   var last=window;
   for(var y=wy;y<=end.y;y++){
    for(var x=wx;x<=end.x;x++){
     let page=vec2u(x,y);
     let cell=pagedShadowTableEntryAt(levelOffset,mipLevel,page);
     if(!pagedShadowRecordMarksMatch(pagedShadowPageMarkWord(cell),markMask)){continue;}${marks ? PAGE_MARK_TEXT : ''}
     found=true;
     first=min(first,page);
     last=max(last,page);
    }
   }
   if(!found){continue;}${marks ? unreachedText(throttled) : ''}
   // A place of the list first, as a record held back takes one: the two never share a place, and
   // every place asked is counted (\`pagedShadowRenderTake\`). A place taken is under the capacity, and
   // the records stored with one never pass it: their count starts where the places asked do — none,
   // or the second half's beside the records held (\`pagedShadowRenderArgsSecond\`) — and moves only
   // here, after a place was taken.
   if(!pagedShadowRenderTake()){continue;}
   let slot=atomicAdd(&counts[PAGED_SHADOW_RENDER_COUNT_RECORDS],1u);
   atomicAdd(&counts[PAGED_SHADOW_RENDER_TIER_RECORDS+bin],1u);${throttled ? cullCountedText : ''}
   records[slot]=vec4u(row,word|(bin<<24u),first.x|(first.y<<8u)|(last.x<<16u)|(last.y<<24u),0u);
  }
 }
}`

const cullViewHeadText = (prefiltered: boolean) => /* wgsl */ `
/**
 * One caster (candidate \`k\`) against the mip views of one map of a light that holds it
 * (\`pagedShadowRenderCull\`): \`viewCount\` views from \`firstView\` in \`views\`, all of one map (the views' pass
 * lists a map's mip views one after the other, \`pagedShadowRenderViews\`). The map's layer and its frustum
 * once, then for each mip its level of detail, its page rect and its records — with the occlusion's
 * first cull (\`kind\`), held back where the previous frame's pyramid hides it; its second culls one
 * view, its level of detail as the first chose it, and leaves out what this frame's pyramid hides.
 */
fn pagedShadowRenderCullViews(cand:PagedShadowRenderCandidate,k:u32,firstView:u32,viewCount:u32,mapLayers:u32,kind:u32){
 let mapId=views[firstView].x;
 let h=pagedShadowHandleFromId(mapId);
 let pd=pagedShadowProjectionOf(h);
 let directional=pd.lightKind==LIGHT_KIND_DIRECTIONAL;
 let nearClip=!directional;
 let viewToClip=pd.lightViewToClip;
 let isOrtho=viewToClip[3][3]>=1.0;
 let shiftedToClip=pagedShadowShiftedToClip(pd.shiftedToMapUv);
 let center=pagedShadowShiftedCentre(cand.c.xyz,cand.l,pd);
 // The static layer takes a caster that stands still (the engine's mobility) in a cached map; a
 // moving one draws into the dynamic layer: its mobility decides it, frame by frame.
 // A caster cached as dynamic in this view (its placement's per-view bit) draws as one that moves, as
 // does every cluster of a placement whose offset this map allows and whose object lets it invalidate.
 let offsetAlways=(cand.flags&PAGED_SHADOW_RENDER_CAND_OFFSET_ALWAYS)!=0u;
 let offsetKept=(cand.flags&PAGED_SHADOW_RENDER_CAND_OFFSET_KEEPS)!=0u;
 let offsetEvaluated=(cand.flags&PAGED_SHADOW_RENDER_CAND_OFFSET)!=0u;
 // Whether the offset is allowed in this map: always, else the object evaluates it and the map's
 // level is not past the distance the object stops at.
 let offsetAllowed=offsetAlways||pagedShadowOffsetGrows(offsetEvaluated,false,cand.offsetDisableSq,pd.wpoThreshold);
 let placementAllowed=pagedShadowOffsetGrows((cand.flags&PAGED_SHADOW_RENDER_CAND_PLACEMENT_OFFSET)!=0u,(cand.flags&PAGED_SHADOW_RENDER_CAND_PLACEMENT_ALWAYS)!=0u,cand.offsetDisableSq,pd.wpoThreshold);
 let layer=pagedShadowCasterLayer(placementAllowed||(cand.flags&(PAGED_SHADOW_RENDER_CAND_DYNAMIC|PAGED_SHADOW_RENDER_CAND_DEFORMING))!=0u,cand.viewBits,pd);
 let staticLayer=layer.staticLayer;
 // One that changed its cache state this frame redraws every page it overlaps, the stale ones of both layers.
 let transitioned=layer.transitioned;
 // The receiver cover and the mark mask depend on the cache state.
 let useCover=pagedShadowCasterUsesCover(layer,pd);${markMaskOf(prefiltered).head}
 let layerBit=select(1u,2u,staticLayer);
 // A map none of whose views has a page to draw in the caster's layer is left out, but for a caster that
 // changed its cache state: it redraws the stale pages of both layers.
 if((mapLayers&layerBit)==0u&&!transitioned){return;}
 // @cut layer keep: if(cand.c.x+cand.l.y+cand.a0.x+cand.a1.y+cand.a2.z+cand.inst.w+center.z+shiftedToClip[3].x+select(0.0,1.0,useCover)+f32(cand.flags^cand.viewBits^layerBit^mapId)<-1e30){records[0]=vec4u(k);}`

/** The bit of the record's word that says the window's pages were matched by the primary request mark
 *  too (`pagedShadowRecordMarkPrimary`): a caster in the inner band of a prefiltered level; none otherwise. */
const markPrimaryText = (prefiltered: boolean) =>
  prefiltered ? '|select(0u,1u<<31u,(markMask&PAGED_SHADOW_PAGE_PRIMARY)!=0u)' : ''

const cullViewFrustumText = (prefiltered: boolean) => /* wgsl */ `
 // Frustum cull of the caster's own box; non-static geometry also within the map's dynamic depth range (\`dynamicDepthCullRange\`).
 // The box holds the reach of the placement's offset only where this map grows the bounds by it (\`pagedShadowOffsetGrows\`).
 let fit=select(pagedShadowCandFit(cand),vec3f(1.0),placementAllowed);
 let cull=pagedShadowCasterBoxInView(center,cand.a0*fit.x,cand.a1*fit.y,cand.a2*fit.z,shiftedToClip,viewToClip,isOrtho,nearClip);
 if(!cull.inMapView||!pagedShadowCasterInDepthRange(layer,cull,pd)){return;}${markMaskOf(prefiltered).cull}
 // @cut frustum keep: if(cull.clipLow.x+cull.clipHigh.y+fit.z+f32(markMask)<-1e30){records[0]=vec4u(k);}
 // The pages it draws are invalidated as it draws them where it deforms, or where its offset is evaluated
 // now — within the distance of the main view — and its object lets it invalidate.
 let eyeCentre=cand.c.xyz+cand.l+cand.inst.xyz;
 let offsetNow=offsetEvaluated&&offsetAllowed&&(cand.offsetDisableSq<=0.0||dot(eyeCentre,eyeCentre)<cand.offsetDisableSq);
 let invalidates=(cand.flags&PAGED_SHADOW_RENDER_CAND_DEFORMING)!=0u||((offsetNow||offsetAlways)&&!offsetKept);
 let offsetMarked=offsetAllowed&&!offsetKept;
 // A displaced surface goes to the tessellation where this kind of light's maps ask it.
 let tessKind=select(PAGED_SHADOW_RENDER_TESSELLATE_LOCAL,PAGED_SHADOW_RENDER_TESSELLATE_DIRECTIONAL,directional);
 let tessellated=(cand.flags&PAGED_SHADOW_RENDER_CAND_TESSELLATED)!=0u&&(params.tessellated&tessKind)!=0u;
 let tier=pagedShadowRenderTierOf(cand.corners);
 // A clipmap level (directional) has no near clip: bit 20, \`pagedShadowRecordNoNearClip\`.
 let word=mapId|select(0u,1u<<20u,directional)|select(0u,1u<<21u,staticLayer)
  |select(0u,1u<<22u,pagedShadowRenderSwapped(pd.shiftedToMapUv,isOrtho,cand.flags))
  |select(0u,1u<<23u,tessellated)|select(0u,1u<<28u,invalidates)|select(0u,1u<<29u,offsetMarked)
  |select(0u,1u<<19u,transitioned)${markPrimaryText(prefiltered)};
 // The lens: the near plane and the kind of view, the map's own; each mip view carries its level of
 // detail's scale (\`focal\`, pixels a unit at depth one).
 let lens=pagedShadowViewLens(viewToClip,pd.finestMip);
 // The edge scales of the balls the level of detail and the raster choice measure, once for all the
 // mips and at the first that reaches them (a mip with no page to draw asks none). The raster's is the
 // level of detail's ball, the whole sphere where the vertices move; the parent's is the level of
 // detail's alone.
 var scaled=false;
 var ownScale=0.0;
 var rasterScale=0.0;
 var parentScaled=false;
 var parentScale=0.0;
 // The object is judged whole, not by the cluster: it stays out of the coarse pages by its own ball's
 // footprint, the same for all its clusters; the cluster then takes every page its rect overlaps.
 let objectCentre=center+cand.inst.xyz;
 let objectExtent=vec3f(cand.inst.w);
 let objectPoint=pagedShadowBoxCullPoint(objectCentre,objectExtent,isOrtho,nearClip);
 let objectCull=pagedShadowBoxInView(shiftedToClip*vec4f(objectPoint,1.0),shiftedToClip[0],shiftedToClip[1],shiftedToClip[2],objectExtent,viewToClip,isOrtho,nearClip);
 // One radius for the object, the map's full resolution whatever the mip drawn (the instance cull's).
 // The nearest depth of the object's ball: the base triangles' fallback is judged by the object, as an instance is (1 in an orthographic view).
 let surfaceDepth=select(max((shiftedToClip*vec4f(objectCentre,1.0)).w-cand.inst.w,0.0),1.0,isOrtho);
 let fineObject=pagedShadowIsFineCaster(staticLayer,pagedShadowClipRadius(isOrtho,cand.inst.w,objectCentre,viewToClip)*f32(PAGED_SHADOW_LEVEL0_TEXELS));
 // A skin's cluster its posed box bounds (\`PAGED_SHADOW_RENDER_CAND_TIGHT\`), in a sun's level: the box its
 // vertices lie in this frame, its centre the sum of the shift and grown past that sum's rounding,
 // gives the pages its records are drawn into and marked drawn (\`pagedShadowRenderEmit\`) — never whether it
 // is drawn, which every test above and below judges by its box.
 let tight=(cand.flags&PAGED_SHADOW_RENDER_CAND_TIGHT)!=0u&&directional&&isOrtho;
 var tightCull=cull;
 if(tight){
  let tightCentre=center+cand.tight.xyz;
  let grow=(pagedShadowMaxAbs(center)+pagedShadowMaxAbs(tightCentre))*PAGED_SHADOW_TIGHT_ROUNDING;
  tightCull=pagedShadowCasterBoxInView(tightCentre,pagedShadowTightAxis(cand.a0,cand.tightFit.x,grow),pagedShadowTightAxis(cand.a1,cand.tightFit.y,grow),pagedShadowTightAxis(cand.a2,cand.tightFit.z,grow),shiftedToClip,viewToClip,isOrtho,nearClip);
 }
 // @cut object keep: if(objectCull.clipLow.x+objectCull.clipHigh.y+surfaceDepth+lens.focal+select(0.0,1.0,fineObject||tessellated)+f32(word^tier)<-1e30){records[0]=vec4u(k);}`

/** The head of the view loop: the second cull's level of detail and the stale pixels of each mip. */
const cullMipLoopHeadText = `
 // The second cull keeps the level of detail the first chose.
 let second=kind==PAGED_SHADOW_RENDER_CULL_SECOND;
 // The previous image drew the caster's box under the placement's previous pose (\`prevShift\`, the half
 // axes of \`pagedShadowCandPrevAxes\`), the map's reach grown the same; projected under the map's previous view
 // once for all the mips, at the first that tests it.
 var prevProjected=false;
 var prevCull:PagedShadowBoxInView;
 for(var i=0u;i<viewCount;i++){
  let view=views[firstView+i];
  // A mip with no stale page of the caster's layer draws nothing of it, but for a caster that changed
  // its cache state: it redraws the stale pages of both layers.
  if((view.z&layerBit)==0u&&!transitioned){continue;}
  let mipLevel=view.y;
  let focal=bitcast<f32>(view.w);
  let levelTexels=i32(PAGED_SHADOW_LEVEL0_TEXELS>>mipLevel);
  let pixels=pagedShadowStalePixels(cull,h,mipLevel,staticLayer,transitioned);
  // The pages the caster's vertices may reach: its tight box's, else its box's own.
  var tightPages=vec4u(pixels)>>vec4u(PAGED_SHADOW_LOG2_PAGE);
  if(tight){tightPages=vec4u(pagedShadowStalePixels(tightCull,h,mipLevel,staticLayer,transitioned))>>vec4u(PAGED_SHADOW_LOG2_PAGE);}`

/** The tests of the caster's object and box against the pages and the pyramid of each mip. */
const cullViewTestText = (
  prefiltered: boolean,
) => `  // The object first, by the pages it overlaps (the fine ones alone for a fine object), then the cluster.
  // Before the level of detail: a mip with no page to draw asks none.
  let objectRect=pagedShadowStalePixels(objectCull,h,mipLevel,staticLayer,transitioned);
  // @cut rects keep: if(f32(pixels.x+pixels.w+objectRect.y+objectRect.z+levelTexels)+focal<-1e30){records[0]=vec4u(k);}
  if(!pagedShadowTouchesMappedPixels(h,mipLevel,objectRect,markMask,fineObject,useCover)){continue;}
  if(!pagedShadowTouchesMappedPixels(h,mipLevel,pixels,markMask,false,useCover)){continue;}
  // @cut pages keep: if(f32(pixels.y+objectRect.x)<-1e30){records[0]=vec4u(k);}
  if(!scaled){
   ownScale=pagedShadowRenderEdgeScale(center+cand.own.xyz,cand.own.w,shiftedToClip,viewToClip,lens);
   rasterScale=ownScale;
   if((cand.flags&PAGED_SHADOW_RENDER_CAND_MOVING)!=0u){rasterScale=pagedShadowRenderEdgeScale(center,cand.c.w,shiftedToClip,viewToClip,lens);}
   scaled=true;
  }
  // The second cull keeps the level of detail the first chose: a cluster it draws is behind where its own error shows.
  var lod=PAGED_SHADOW_RENDER_LOD_OWN;
  if(second){
   if(pagedShadowRenderErrorShows(ownScale,cand.errors.x,focal)){lod=PAGED_SHADOW_RENDER_LOD_BEHIND;}
  }else{
   if(!parentScaled){
    if(cand.errors.y>=0.0){parentScale=pagedShadowRenderEdgeScale(center+cand.parent.xyz,cand.parent.w,shiftedToClip,viewToClip,lens);}
    parentScaled=true;
   }
   lod=pagedShadowRenderLodAt(cand,ownScale,parentScale,focal);
  }
  if(lod==PAGED_SHADOW_RENDER_LOD_NOT_DRAWN){continue;}
  // @cut lod keep: if(ownScale+rasterScale+parentScale+f32(lod)<-1e30){records[0]=vec4u(k);}
  // A cluster drawn behind marks the pages it is drawn into, to be invalidated when the finer level is resident.
  let lodBehind=pagedShadow.lodDeltaInvalidates!=0u&&lod==PAGED_SHADOW_RENDER_LOD_BEHIND;
  if(kind==PAGED_SHADOW_RENDER_CULL_FIRST&&pagedShadowPrevViewHolds(pd,mipLevel)){
   if(!prevProjected){
    let prevAxes=pagedShadowCandPrevAxes(cand);
    prevCull=pagedShadowPrevBoxInView(pd,center+cand.prevShift,prevAxes[0]*fit.x,prevAxes[1]*fit.y,prevAxes[2]*fit.z,nearClip);
    prevProjected=true;
   }
   if(pagedShadowHiddenBefore(pd,prevCull,mipLevel,levelTexels,staticLayer)){
    pagedShadowRenderHold(k,firstView+i);
    continue;
   }
  }
  if(kind>=PAGED_SHADOW_RENDER_CULL_SECOND&&pagedShadowHiddenNow(h,mipLevel,cull,levelTexels,pixels,${markMaskOf(prefiltered).hidden},staticLayer)){continue;}
  // @cut hidden keep: if(f32(lod)+select(0.0,1.0,lodBehind)<-1e30){records[0]=vec4u(k);}
  // The hardware raster's tier, or the software raster's bin of the caster's layer and its window.
  // A displaced surface whose displacement is gone from this view is drawn as its base triangles, whole: not as patches (the choice is the instance's, one or the other).
  let fallback=tessellated&&pagedShadowRenderFallsBack(cand,focal,surfaceDepth);
  let software=pagedShadowRenderSoftware(cand,rasterScale,focal,cull,tessellated&&!fallback);
  let bin=select(tier,PAGED_SHADOW_RENDER_SOFTWARE_BIN+select(0u,1u,staticLayer),software);
  // @cut bin keep: if(f32(bin)+select(0.0,1.0,fallback)+rasterScale<-1e30){records[0]=vec4u(k);}
  pagedShadowRenderEmit(cand.row,select(word,word&~(1u<<23u),fallback)|(mipLevel<<16u)|select(0u,1u<<30u,lodBehind),bin,h,mipLevel,vec4u(pixels)>>vec4u(PAGED_SHADOW_LOG2_PAGE),markMask,select(PAGED_SHADOW_RENDER_WINDOW_PAGES,PAGED_SHADOW_RENDER_WINDOW_PAGES_SOFTWARE,software),tightPages);
 }
}`

const cullViewMipText = (prefiltered: boolean) =>
  /* wgsl */ `${cullMipLoopHeadText}\n${cullViewTestText(prefiltered)}`

const cullCandidateText = /* wgsl */ `
/** A caster against the listed mip views of one map of its light (the first cull's, the post cull's or the cull
 *  with no test); the post cull's casters are those found since the descent's post pass opened. */
fn pagedShadowRenderCullCandidate(wid:vec3u,nwg:vec3u,lane:u32,kind:u32){
 let first=select(0u,atomicLoad(&counts[PAGED_SHADOW_RENDER_COUNT_CAST_FIRST]),kind==PAGED_SHADOW_RENDER_CULL_POST);
 let k=first+flatIndex(wid,nwg,1u)*WORKGROUP_THREADS+lane;
 if(k>=atomicLoad(&counts[0])||wid.z>=min(atomicLoad(&counts[PAGED_SHADOW_RENDER_COUNT_VIEWS]),params.viewCount)){return;}
 let cand=candidates[k];
 let listing=views[wid.z];
 // A caster that shares no light group with the light casts none into its maps.
 if(!pagedShadowCandSharesChannel(cand.flags,listing.w)){return;}
 let pd=pagedShadowProjectionOf(pagedShadowHandleFromId(listing.z));
 let directional=pd.lightKind==LIGHT_KIND_DIRECTIONAL;
 // The objects that stand for a first-person one are drawn into the suns' first-person clipmaps and into
 // no other map, which hold every other object but them.
 if(((cand.flags&PAGED_SHADOW_RENDER_CAND_WORLD_SPACE)!=0u)!=pd.firstPerson){return;}
 // Local views enable distance cull and near clip.
 let center=pagedShadowShiftedCentre(cand.c.xyz,cand.l,pd);
 // Range-based culling distance = the light's radius: its culling volume, the same for all its maps
 // (they share the light's origin and range) and tested for each map's thread, on the caster's box.
 if(!directional&&pagedShadowCasterPastRange(center,cand.a0,cand.a1,cand.a2,pd.lightRange)){return;}
 pagedShadowRenderCullViews(cand,k,params.viewCount+listing.x,listing.y,listing.w&PAGED_SHADOW_RENDER_VIEW_LAYERS_MASK,kind);
}
@compute @workgroup_size(WORKGROUP_THREADS) fn pagedShadowRenderCull(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nwg:vec3u,@builtin(local_invocation_index) lane:u32){
 pagedShadowRenderCullCandidate(wid,nwg,lane,PAGED_SHADOW_RENDER_CULL_ALL);
}
@compute @workgroup_size(WORKGROUP_THREADS) fn pagedShadowRenderCullFirst(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nwg:vec3u,@builtin(local_invocation_index) lane:u32){
 pagedShadowRenderCullCandidate(wid,nwg,lane,PAGED_SHADOW_RENDER_CULL_FIRST);
}
@compute @workgroup_size(WORKGROUP_THREADS) fn pagedShadowRenderCullPost(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nwg:vec3u,@builtin(local_invocation_index) lane:u32){
 pagedShadowRenderCullCandidate(wid,nwg,lane,PAGED_SHADOW_RENDER_CULL_POST);
}
/** The second cull, a thread a record the first held back: its light's culling volume again,
 *  then its view and mip (\`pagedShadowRenderCullViews\`). */
@compute @workgroup_size(WORKGROUP_THREADS) fn pagedShadowRenderCullSecond(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nwg:vec3u,@builtin(local_invocation_index) lane:u32){
 let i=flatIndex(wid,nwg,1u)*WORKGROUP_THREADS+lane;
 if(i>=atomicLoad(&counts[PAGED_SHADOW_RENDER_COUNT_HELD])){return;}
 let held=records[params.recordCapacity-1u-i];
 let cand=candidates[held.x];
 let pd=pagedShadowProjectionOf(pagedShadowHandleFromId(views[held.y].x));
 let directional=pd.lightKind==LIGHT_KIND_DIRECTIONAL;
 let center=pagedShadowShiftedCentre(cand.c.xyz,cand.l,pd);
 if(!directional&&pagedShadowCasterPastRange(center,cand.a0,cand.a1,cand.a2,pd.lightRange)){return;}
 pagedShadowRenderCullViews(cand,held.x,held.y,1u,views[held.y].z,PAGED_SHADOW_RENDER_CULL_SECOND);
}`

/**
 * `pagedShadowRenderCull` and `pagedShadowRenderCullFirst`: group 0 = `pagedShadowRenderCullSpecs(marks)`; group 1: 0 params
 * (uniform, dynamic), 1 views (vec4u: the listed maps' groups — run start, run length, map id, the
 * stale layers of its views together and the light's channels —, then, from `params.viewCount`, their runs of mip views — map id, mip, stale
 * layers, level of detail's scale —, `pagedShadowRenderViews`), 2 candidates, 3 counters (rw atomic), 4
 * records (rw). Dispatch: x and y over the candidates (64 each), z = listed map (group) index.
 * `pagedShadowRenderCullSecond`: a thread a record held back (x and y). `pagedShadowRenderCullPost`: over the candidates from
 * `PAGED_SHADOW_RENDER_COUNT_CAST_FIRST`. The occlusion's three read group 2 (`PAGED_SHADOW_OCCLUSION_GROUP`): the
 * pyramid and the kept tables — the previous frame's in the first, this frame's in the second and
 * the post cull.
 *
 * Record (vec4u, `PAGED_SHADOW_RENDER_RECORD_WGSL`): x row; y paged shadow map id | mip << 16 | marks wanted << 19 | no
 * near clip << 20 | static << 21 | swapped << 22 (`pagedShadowRenderSwapped`) | tessellated << 23 | bin << 24 |
 * deforms << 28 | marks primary << 31 (the marks the window's pages were matched by);
 * z the window's first page x | y << 8 and its last page x << 16 | y << 24 (pages of the mip,
 * inclusive); w none (the bin puts the page table there).
 * A record held back, from the list's end: x the candidate, y its mip view's place in `views`.
 *
 * `marks`: the cull marks the pages it emits drawn (`pagedShadowCullMarks`).
 *
 * `throttled` (the compute throttle is on this frame, `../throttle.ts`): the program also counts, in
 * the counters past the frame's own, the clusters it draws in each map (`cullCountedText`); the
 * program without it is the one every frame ran before the throttle.
 *
 * With the prefiltered distant shadow in the layout (`PagedShadowLayout.prefilteredDistant`) the program also
 * cuts a caster in a level of a clipmap that holds one by the level's band, asks the primary
 * request of the pages a caster wholly inside the band's inner end is drawn into
 * (`pagedShadowCasterMarkMask`), and tests each page's marks against all the request bits the mask holds
 * (`pagedShadowMarksMatch`); the program of a layout without it is the one that ran before.
 */
export const pagedShadowRenderCullWgsl = (
  layout: PagedShadowLayout,
  throttled = false,
  marks = false,
) =>
  wgslProgram(
    /* wgsl */ `
${cullBindingsText}${cullSoftwareEmitText(throttled, marks)}${cullViewHeadText(layout.prefilteredDistant)}${cullViewFrustumText(layout.prefilteredDistant)}${cullViewMipText(layout.prefilteredDistant)}${cullCandidateText}
`,
    [
      ...(throttled ? [PAGED_SHADOW_FEEDBACK_WGSL] : []),
      pagedShadowRenderOverlapBlock(layout.prefilteredDistant),
      PAGED_SHADOW_OCCLUSION_TEST_WGSL,
      pagedShadowCasterLayerBlock(layout.prefilteredDistant),
      PAGED_SHADOW_OFFSET_GROWS_WGSL,
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      pagedShadowBindingsWgsl(0, pagedShadowRenderCullSpecs(marks), layout),
      ...(marks
        ? [
            PAGED_SHADOW_PAGE_LOOKUP_WGSL,
            PAGED_SHADOW_RASTER_MARKS_WGSL,
            PAGED_SHADOW_RENDER_RECORD_WGSL,
          ]
        : []),
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_PAGE_MARKS_GATHER_WGSL,
      PAGED_SHADOW_RENDER_PARAMS_WGSL,
      pagedShadowBoxCullBlock(layout.prefilteredDistant),
      PAGED_SHADOW_CASTER_BOX_CULL_WGSL,
      PAGED_SHADOW_RENDER_EDGE_SCALE_WGSL,
      CUT_RULE_WGSL,
      LIGHT_GROUPS_WGSL,
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
    ],
  )
