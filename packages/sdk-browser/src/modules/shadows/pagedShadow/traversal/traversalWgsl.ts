/**
 * THE SHADOW VIEWS' DESCENT: the camera's level-by-level descent of the cut hierarchy
 * (`../../../../geometry/dag/shader/levelWgsl.ts`, its lists, the placement tree's share) run over a
 * list of views, as the reference's persistent hierarchy culling runs over every view of a pass, each
 * candidate node carrying the view that tests it. The kernels are the camera's, written for a views
 * descent (`PAGED_SHADOW_DESCENT_SHAPE`, `../../../../geometry/dag/shader/descentShape.ts`); what is the
 * shadow views' own is how a view tests a node.
 *
 * A VIEW is a map of a light and a mip of it that has a page to draw (`pagedShadowDescentViews`: its stale
 * rect is not empty, `pagedShadowRenderMapMips`), as the raster's views are (`render/renderViewsWgsl.ts`). Queue
 * 0 holds every view's roots — a placement's, or the placement tree's top nodes and the members
 * drawn whatever the view — and each level tests an entry's children against its view:
 * - in the view's map (`outsideFrustum`, `pagedShadowDescentBoxInMap`): a local light's range first, on the
 *   box's axis-aligned bound (`pagedShadowCasterPastRange`, the casters' own), then the box itself, the
 *   oriented box the casters' kernel gives a cluster (`casterSphere`'s axes, `pagedShadowCasterBoxInView`),
 *   against the map's box cull (`pagedShadowBoxInView`): the box of a node holds the boxes of the clusters
 *   below it (the compiler's hierarchy is the box of their boxes), so what it misses they miss; a
 *   cell of the tree alike, its world box (`pagedShadowDescentCellOutside`). The boxes of a placement are
 *   grown by the reach of its deformation, and by its offsets' only in the maps that allow them
 *   (`pagedShadowDescentGrowth`), as the cull grows a cluster's;
 * - drawn in the layer its placement's casters draw into (`pagedShadowDescentNotDrawn`): in the dynamic
 *   layer, within the map's dynamic depth range (`pagedShadowCasterInDepthRange`, the cull's own test on
 *   the node's oriented box, whose clip depths hold its clusters'); then on a page to draw of the
 *   layer, looked for under the node's box (`pagedShadowStalePixels`, the cull's own), and, in a map that
 *   keeps a receiver cover, over a receiver of it where the layer is not the static one
 *   (`pagedShadowCasterUsesCover`, `pagedShadowTouchesMappedPixels`, the cull's own). A cell of the tree takes the
 *   same test in each layer one of its members may draw into (`pagedShadowDescentCellDraws`), the cover
 *   left out, as the reference tests a chunk of its instance hierarchy against the uncached pages
 *   of the view, its static chunks apart: a cell whose members draw into the static layer alone
 *   asks for its stale pages alone. What its members may draw into is its class, rebuilt each frame
 *   before the levels (`pagedShadowDescentGroupClasses`, `pagedShadowDescentCellClasses`). A kept group hands its
 *   members the layers of its class that draw under its box (`pagedShadowDescentGroupDraws`), and a member
 *   whose own class draws in none of them is left there, untested (`pagedShadowDescentMemberTested`): a group
 *   kept for the car it holds would else have every still member beside it tested whole in each view,
 *   for pages none of them draws;
 * - its subtree needed at the view's mip (`pagedShadowDescentNeeded`): the error its clusters replace
 *   (`maxParentError`) shown at the edge scale of the node's ball (`pagedShadowRenderEdgeScale`), multiplied
 *   out as the cull's own comparison is (`pagedShadowRenderErrorShows`). A scale that only grows as the ball
 *   holds more and the error does, so no node it drops holds a cluster the cull would draw in that
 *   mip (`pagedShadowRenderLodAt` asks its parent's error to show). The error and the radius are taken at
 *   the placement's largest axis scale (`maxAxisScale`), as the cull and the camera's cut take them;
 * - a leaf not too coarse (`viewFloor`): a leaf none of whose clusters waits for a finer group
 *   (`leafClosed`, the child bits of all its pages), whose floor (`minError`) shows past the
 *   threshold even at the ball's largest edge scale, is dropped, as the reference's cluster cull
 *   drops it (`cutMinLodCulling` turns it off): no cluster of it is drawn in that mip;
 * - not hidden by the pyramid of the view's map (`boxSight`): while the previous frame's pyramid and
 *   tables are kept (`OCCLUSION_TWO_PASS` in the block), the node's box, where the previous image
 *   drew it, is tested against that pyramid at the view's mip (`pagedShadowHiddenBefore`, in both layers of
 *   the map): hidden, the node waits for the post pass
 *   (`BOX_OCCLUDED`, `postNode`, with its view) and its subtree is not walked. Once the main pass's
 *   clusters are drawn and the pyramid built over them, the post pass (`dagPostNodes`, `heldHere`
 *   the views of the running view pass) tests the nodes held again against this frame's
 *   (`pagedShadowHiddenNow`): seen, a node enters queue 0 and every level runs again on it; hidden in both
 *   layers, it is gone. A box that hides holds every box under it, so no cluster the cull would
 *   draw is lost. A box whose rect lies past the pyramid level where a page is 4x4 texels — more
 *   than 2x2 pages: a car's root at the finest levels, a cell over a district, a group a car has
 *   driven away from — is seen untested in either pass (`pagedShadowBoxPastPageLevel`), as the reference's
 *   culls of its nodes, instances and chunks leave such a rect: its test reads its pages one by
 *   one, in one thread, and a box hidden on every page — a car in a building's shade — reads them
 *   all, for a box its children narrow, each tested in turn, down to the clusters the cull tests
 *   page by page. A box seen walks more, never draws less: the pages hold the same depths.
 * A kept leaf asks for its pages in each view that keeps it (`depositLeaf`, `requestPage`, the
 * shadow views' priority word, `pagedShadowDescentPriority`, at the category the reference gives them),
 * and lists its resident pages once, whichever views keep it (`candAppend`): the casters' kernel
 * builds them (`../render/renderCandidatesWgsl.ts`; the post pass's, behind the main pass's) and the
 * cull judges each against every map of the view pass, its level of detail its own.
 *
 * What the casters' kernel tests of an object — the main view's filter, its draw distances, its
 * world's switch, a sun's far shadows, an assembly's parent group — is tested there, a cluster at a
 * time: the descent tests none of it (`filteredOut`, `outsideDrawDistance`, … none): it drops no
 * cluster the casters would keep.
 *
 * Group 0: the cut's tables at the culling's bindings (`DAG_BINDINGS_WGSL`): the nodes, the
 * descent's uniform block (`cutView`, the main view's with the descent's caps), its flags, its readout
 * (`out`, the requests), its `work` (which also holds the frame's lights, copied in at the start of
 * the frame, `descentLight`), the worlds, the frame words, the cold words, the tree, the poses the
 * previous image drew. Group 1: 0 the raster's parameters (uniform, dynamic), 1 the maps' records,
 * 2 the stale rects, 3 the receiver cover, 4 the raster's counters (rw atomic), 5 the paged shadow map uniforms,
 * 6 the page marks, 8 the placements' words (`rootWords`): eight storage buffers in all, the most a
 * stage is sure to hold. Group 2: the occlusion's (`PAGED_SHADOW_OCCLUSION_TEST_WGSL`), the previous frame's
 * pyramid and tables in the main pass, this frame's in the post pass.
 */
import { PEAK_NODES } from '../../../../geometry/dag/readoutWords.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { FLOAT32_MAX } from '../../../../../../math/src/wgsl/constants.ts'
import { wgslConsts } from '../../../../../../math/src/wgsl/consts.ts'
import {
  NODE_CHILD_COUNT,
  NODE_FIRST_CHILD,
  NODE_KIND,
} from '../../../../geometry/dag/nodeLayout.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../../gpu/dispatch/grid.ts'
import { CLUSTER_LAYOUT } from '../../../../geometry/dag/layout.ts'
import { CLUSTER_INFO } from '../../../../geometry/dag/info/clusterInfoLayout.ts'
import { VIEW_UNIFORM_STRUCT } from '../../../../geometry/dag/viewLayout.ts'
import { markReachWgsl } from '../../../../geometry/dag/placement/rootReach.ts'
import { DAG_ACCESS_WGSL } from '../../../../geometry/dag/shader/bindings.ts'
import { DAG_RECORD_WGSL } from '../../../../geometry/dag/shader/recordWgsl.ts'
import { DAG_WORLD_GATE_WGSL } from '../../../../geometry/dag/shader/worldGateWgsl.ts'
import { DAG_NO_GATES_WGSL } from '../../../../geometry/dag/shader/noGatesWgsl.ts'
import { DAG_READING_WGSL } from '../../../../geometry/dag/shader/snapshotWgsl.ts'
import { DAG_VIEWS_WGSL } from '../../../../geometry/dag/shader/viewsWgsl.ts'
import { DAG_ARM_WGSL } from '../../../../geometry/dag/shader/armWgsl.ts'
import { DRAW_MASK_ACCESS_WGSL } from '../../../../geometry/dag/shader/drawMaskWgsl.ts'
import {
  BLOCK_MASK_WORDS_WGSL,
  DAG_FLOOR_GUARD_WGSL,
  FRAME_COUNTERS,
} from '../../../../geometry/dag/shader/floorWgsl.ts'
import { DAG_AXIS_SCALES_WGSL } from '../../../../geometry/dag/shader/primitiveWgsl.ts'
import { DAG_CUT_PASS_WGSL } from '../../../../geometry/dag/shader/occlusionWgsl.ts'
import { dagPostPassWgsl } from '../../../../geometry/dag/shader/postPassWgsl.ts'
import { dagLevelWgsl } from '../../../../geometry/dag/shader/levelWgsl.ts'
import { dagListsWgsl } from '../../../../geometry/dag/shader/listsWgsl.ts'
import {
  DAG_TREE_PREPARE_WGSL,
  dagTreeDescentWgsl,
} from '../../../../geometry/dag/shader/placementTreeWgsl.ts'
import {
  CULL_NODE_STRUCT,
  DAG_OUTPUT_STRUCT,
  DAG_PRIMITIVE_READS,
} from '../../../../geometry/dag/shader/shader.ts'
import { ASIDE_REQUEST_CATEGORY } from '../../../../geometry/dag/request/request.ts'
import { requestPriorityOf } from '../../../../geometry/dag/shader/error.ts'
import { worldAtEyeWgsl } from '../../../../geometry/dag/shader/worldPoseWgsl.ts'
import type { DescentShape } from '../../../../geometry/dag/shader/descentShape.ts'
import {
  PAGED_SHADOW_BOX_VIEW_WGSL,
  PAGED_SHADOW_CASTER_BOX_CULL_WGSL,
  PAGED_SHADOW_OFFSET_GROWS_WGSL,
} from '../invalidation/boxCullWgsl.ts'
import {
  MOBILITY_DEFORMS,
  MOBILITY_MOVING,
  MOBILITY_OFFSET_ALWAYS,
  MOBILITY_OFFSET_INVALIDATES,
  MOBILITY_SHADOWLESS,
} from '../../../../lighting/shadows/mobilityBits.ts'
import { ROOT_WORDS_WGSL } from '../../../../lighting/shadows/casters/rootWordsWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_LIGHT_WORDS } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_HANDLE_WGSL } from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_READ_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { type PagedShadowBindingSpec, pagedShadowBindingsWgsl } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { PAGED_SHADOW_RENDER_PARAMS_WGSL } from '../render/renderParamsWgsl.ts'
import { pagedShadowRenderOverlapBlock } from '../render/renderOverlapWgsl.ts'
import { pagedShadowCasterLayerBlock, PAGED_SHADOW_RENDER_EDGE_SCALE_WGSL } from '../render/renderCullWgsl.ts'
import { PAGED_SHADOW_CASTER_SPHERE_WGSL, PAGED_SHADOW_PREV_SHIFT_WGSL } from '../render/renderCandidatesWgsl.ts'
import { PAGED_SHADOW_OCCLUSION_TEST_WGSL } from '../occlusion/occlusionTestWgsl.ts'
import { PAGED_SHADOW_RENDER_MAP_VIEW_WGSL } from '../render/renderViewsWgsl.ts'
import { descentDrawnText } from './descentDrawnWgsl.ts'

/** The shadow views' descent (`../../../../geometry/dag/shader/descentShape.ts`). */
export const PAGED_SHADOW_DESCENT_SHAPE: DescentShape = {
  views: true,
  begin: 'pagedShadowDescentBegin(w,node.minimum,node.maximum);',
  subtreeNeeded: 'pagedShadowDescentNeeded(node,w)',
  cameraSubtree: false,
  floor: 'views',
  cellOutside: 'pagedShadowDescentCellOutside(t,lo,hi)',
  members: { groupWord: 'pagedShadowDescentGroupDraws(t)', memberTested: 'pagedShadowDescentMemberTested(k,held)' },
  priority: 'pagedShadowDescentPriority(node,w)',
  resets: '',
}

/** Group 1's paged shadow map resources (`pagedShadowBindingsWgsl`). */
export const PAGED_SHADOW_DESCENT_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'projectionData', binding: 1 },
  { resource: 'staleRects', binding: 2 },
  { resource: 'uniforms', binding: 5 },
  { resource: 'pageMarks', binding: 6 },
  { resource: 'receiverCover', binding: 3 },
]

/** The category of the shadow views' requests, the priority word's top two bits: the reference's
 *  for a paged shadow map's views, below the camera's (`REQUEST_CATEGORY`). */
const PAGED_SHADOW_REQUEST_CATEGORY = ASIDE_REQUEST_CATEGORY

/** The bits of a view's word (\`descentViewWord\`): its mip above the map's sixteen, the light's channels
 *  above the mip's three. */
const VIEW_MIP_SHIFT = 16
const VIEW_CHANNELS_SHIFT = VIEW_MIP_SHIFT + 3

/** The bits of a class of the placement tree's nodes (`pagedShadowDescentMemberClass`): the layers a member
 *  may draw into in a view — the static one, the static one where its cache state turned in the view,
 *  the dynamic one (`CELL_LAYERS`, the three) —, a member the levels keep whatever the pages, and, from
 *  `CELL_CHANNELS_SHIFT`, the light groups of the members that cast. A node's class is the union
 *  of its members'. The word a kept group hands its members (`pagedShadowDescentGroupDraws`) holds the layers
 *  that draw under its box, and `GROUP_DRAWS_ASKED`, past every bit of a class. */
const CELL_CLASS_BITS = {
  CELL_STATIC: 1,
  CELL_TURNED: 2,
  CELL_DYNAMIC: 4,
  CELL_LAYERS: 7,
  CELL_UNTESTED: 8,
  CELL_CHANNELS_SHIFT: 4,
  GROUP_DRAWS_ASKED: 1 << 16,
}
/** The most levels a walk down the placement tree takes before its groups: past any tree's depth. */
const TREE_MAX_LEVELS = 8

/** The kernels' entry points, by role. */
export const PAGED_SHADOW_DESCENT_ENTRY = {
  views: 'pagedShadowDescentViews',
  prepare: 'pagedShadowDescentPrepare',
  classes: 'pagedShadowDescentGroupClasses',
  cellClasses: 'pagedShadowDescentCellClasses',
  levels: ['dagLevel0', 'dagLevel1', 'dagLevel2'],
  postPrepare: 'dagPostPrepare',
  postNodes: 'dagPostNodes',
  close: 'pagedShadowDescentClose',
  arm: 'dagArm',
} as const
const descentDeclarationsText = () => /* wgsl */ `${CLUSTER_LAYOUT.wgsl}
${CLUSTER_INFO.wgsl}
${CULL_NODE_STRUCT}
${VIEW_UNIFORM_STRUCT}
${DAG_OUTPUT_STRUCT}
${DAG_PRIMITIVE_READS}
@group(1) @binding(0) var<uniform> params:PagedShadowRenderParams;
@group(1) @binding(4) var<storage,read_write> counts:array<atomic<u32>>;
/** The placements' words (\`../../../../lighting/shadows/casters/rootWords.ts\`): the mobility words, the instances' state
 *  per view, the offsets' distances and the deformations' reach, a section each
 *  (\`pagedShadowRootWords\`). */
@group(1) @binding(8) var<storage,read> rootWords:array<u32>;
/** The descent's \`work\`: the frame counters first (\`counterBase\`), the camera cut's, at the words
 *  its arming kernel reads whatever the cut; the views' list behind them — its count, then each
 *  view's map, mip and light's light groups (\`descentMap\`, \`descentMip\`, \`descentChannels\`),
 *  \`params.viewCap\` of them —; the frame's lights,
 *  \`PAGED_SHADOW_LIGHT_WORDS\` words each, the raster's table of them (\`descentLight\`); then the pages'
 *  mask, a bit a packed page, which lists a page once (\`candAppend\`), a block of
 *  \`BLOCK_MASK_WORDS\` words a workgroup's pages; then the placement tree's classes: a word that
 *  says this frame made them, then a word a node of the tree (\`pagedShadowDescentCellClass\`). */
fn counterBase()->u32{return 0u;}
fn viewBase()->u32{return ${FRAME_COUNTERS}u;}
fn lightBase()->u32{return viewBase()+1u+params.viewCap;}
fn drawMaskBase()->u32{return lightBase()+${PAGED_SHADOW_LIGHT_WORDS}u*params.lightCount;}
fn classBase()->u32{return drawMaskBase()+BLOCK_MASK_WORDS*blockCount();}
fn descentViews()->u32{return min(atomicLoad(&work[viewBase()]),params.viewCap);}
/** View \`view\`: the map in the low half of its word, its mip in the three bits above, the light
 *  groups of the map's light, as a mask, in the three above those. */
fn descentViewWord(view:u32)->u32{return atomicLoad(&work[viewBase()+1u+view]);}
/** The running entry's map, mip and light's channels. */
fn descentMap()->u32{return descentViewWord(descentView)&0xFFFFu;}
fn descentMip()->u32{return (descentViewWord(descentView)>>${VIEW_MIP_SHIFT}u)&7u;}
fn descentChannels()->u32{return (descentViewWord(descentView)>>${VIEW_CHANNELS_SHIFT}u)&LIGHT_GROUPS_ALL;}
/** Light \`rank\` of the frame: its first map's id and its map count. */
fn descentLight(rank:u32)->vec2u{
 let at=lightBase()+${PAGED_SHADOW_LIGHT_WORDS}u*rank;
 return vec2u(atomicLoad(&work[at]),atomicLoad(&work[at+1u]));
}
/** Light \`rank\`'s light groups, as a mask (\`pagedShadowWriteLights\`). */
fn descentLightChannels(rank:u32)->u32{return atomicLoad(&work[lightBase()+${PAGED_SHADOW_LIGHT_WORDS}u*rank+2u]);}
fn descentMapsEnd(light:vec2u)->u32{return min(light.x+light.y,pagedShadow.mapCount);}
/** Whether view \`view\`, held for the post pass, is a map of the view pass running (\`params.viewFirst\`,
 *  \`params.viewCount\`: the ids of its maps), whose pyramid the pass has just built. */
fn heldHere(view:u32)->bool{
 let map=descentViewWord(view)&0xFFFFu;
 return map>=params.viewFirst&&map<params.viewFirst+params.viewCount;
}
/** The box of shifted world centre \`high\` + \`low\` and world half axes \`axes\` in map space \`pd\`'s:
 *  its centre, its half axes and its box cull as the cull takes a cluster's (\`pagedShadowRenderCullViews\`), with
 *  the map's shifted-to-clip matrix it is taken by. */`

const descentViewsText = /* wgsl */ `
struct PagedShadowDescentBox{center:vec3f,axes:array<vec3f,3>,shiftedToClip:mat4x4f,cull:PagedShadowBoxInView,high:vec4f,low:vec3f,}
fn pagedShadowDescentBox(pd:PagedShadowProjectionData,high:vec4f,low:vec3f,axes:array<vec3f,3>)->PagedShadowDescentBox{
 var box:PagedShadowDescentBox;
 box.high=high;
 box.low=low;
 box.axes=axes;
 box.shiftedToClip=pagedShadowShiftedToClip(pd.shiftedToMapUv);
 box.center=pagedShadowShiftedCentre(high.xyz,low,pd);
 let viewToClip=pd.lightViewToClip;
 let isOrtho=viewToClip[3][3]>=1.0;
 let nearClip=pd.lightKind!=LIGHT_KIND_DIRECTIONAL;
 box.cull=pagedShadowCasterBoxInView(box.center,axes[0],axes[1],axes[2],box.shiftedToClip,viewToClip,isOrtho,nearClip);
 return box;
}
/** Whether map \`pd\` holds a node's box \`box\`: a local light's range on the box, then the map's box
 *  cull, the cull's own (\`pagedShadowRenderCullCandidate\`, \`pagedShadowRenderCullViews\`), on the box. */
fn pagedShadowDescentBoxInMap(pd:PagedShadowProjectionData,box:PagedShadowDescentBox)->bool{
 if(pd.lightKind!=LIGHT_KIND_DIRECTIONAL&&pagedShadowCasterPastRange(box.center,box.axes[0],box.axes[1],box.axes[2],pd.lightRange)){return false;}
 return box.cull.inMapView;
}
/** A node's ball (its \`sphere\`) centre in the shifted space of the map \`box\` is of, from the
 *  box's centre: the placement's linear part on the node's offset from the box's centre, as the
 *  casters lay a cluster's (\`pagedShadowRenderCaster\`). */
fn pagedShadowDescentBall(box:PagedShadowDescentBox,node:CullNode,w:u32)->vec3f{
 return box.center+worldsLinear(w)*(node.sphere.xyz-(node.minimum+node.maximum)*0.5);
}
`

/** The growth of a placement's bounds and its box in a map's space. */
const descentGrowthText = `
/** The reach that grows the bounds of placement \`w\` in the map of wpo threshold \`wpoThreshold\`, from
 *  its mark's whole reach \`deformReach\` (the deformation's and the offsets' together): the whole
 *  where the map grows them by the offsets' (\`pagedShadowOffsetGrows\`, the cull's rule for the placement's
 *  casters), else the deformation's alone (\`pagedShadowBareReach\`). */
fn pagedShadowDescentGrowth(w:u32,wpoThreshold:f32)->f32{
 let roots=pagedShadowRootWords(w);
 if(pagedShadowOffsetGrows((roots.word&${MOBILITY_OFFSET_INVALIDATES}u)!=0u,(roots.word&${MOBILITY_OFFSET_ALWAYS}u)!=0u,roots.disableSq,wpoThreshold)){return deformReach;}
 return pagedShadowBareReach(roots,deformReach);
}
/** The box \`lo\`..\`hi\` of placement \`w\` in map \`pd\`'s space, grown by \`growth\`, the reach the map
 *  allows (\`pagedShadowDescentGrowth\`), with its sphere. */
fn pagedShadowDescentBoxOf(pd:PagedShadowProjectionData,w:u32,lo:vec3f,hi:vec3f,growth:f32)->PagedShadowDescentBox{
 var high:vec4f;var low:vec3f;var axes:array<vec3f,3>;
 casterSphere(w,lo,hi,growth,&high,&low,&axes);
 return pagedShadowDescentBox(pd,high,low,axes);
}`

/** What the running entry's view holds of a node's box; whether it draws any of it is
 *  `descentDrawnText`'s (`./descentDrawnWgsl.ts`), which follows it. */
const descentViewText = `/** What the running entry's view holds of a node's box: whether the placement is out of the view for
 *  want of a light group the light shares (\`shut\`, the other fields then unset), its map's record,
 *  the box in that map (grown by the reach \`growth\` the map allows), the lens of its mip and, once a
 *  hook asks them, the edge scales of the node's ball (\`pagedShadowDescentScales\`). A node is tested by
 *  several hooks in a row — the frustum, the subtree, the floor, the pyramid, the priority —, so the
 *  view is built once for the node (\`pagedShadowDescentBegin\`, which the level runs before them) and kept. */
struct PagedShadowDescentView{shut:bool,pd:PagedShadowProjectionData,box:PagedShadowDescentBox,lens:PagedShadowViewLens,growth:f32,scales:vec2f,scaled:bool,}
var<private> descentHeld:PagedShadowDescentView;
/** Whether placement \`w\` casts none into the running entry's map: its word says it casts no shadow into the maps
 *  (\`MOBILITY_SHADOWLESS\`), or it shares no light group with the map's light. None of its clusters is walked, as the
 *  reference's instance cull drops it before them. A cell of the tree asks its casters' channels (\`pagedShadowDescentCellDraws\`). */
fn pagedShadowDescentChannelMismatch(w:u32)->bool{
 if(w>=pagedShadowRootCount()){return false;}
 let word=pagedShadowRootWords(w).word;
 return (word&${MOBILITY_SHADOWLESS}u)!=0u||(pagedShadowRootChannels(word)&descentChannels())==0u;
}
/** Makes \`descentHeld\` the running entry's view of the node box \`lo\`..\`hi\` of placement \`w\`; a
 *  placement that casts none into the map or is in none of the light's channels (\`pagedShadowDescentChannelMismatch\`) is shut,
 *  and builds none. */
fn pagedShadowDescentBegin(w:u32,lo:vec3f,hi:vec3f){
 descentHeld.shut=pagedShadowDescentChannelMismatch(w);
 if(descentHeld.shut){return;}
 let pd=pagedShadowProjectionOf(pagedShadowHandleFromId(descentMap()));
 let growth=pagedShadowDescentGrowth(w,pd.wpoThreshold);
 descentHeld=PagedShadowDescentView(false,pd,pagedShadowDescentBoxOf(pd,w,lo,hi,growth),pagedShadowViewLens(pd.lightViewToClip,descentMip()),growth,vec2f(0.0),false);
}
/** Whether the running entry's map does not hold the box \`lo\`..\`hi\` of placement \`w\`, grown by the
 *  reach the map allows (\`pagedShadowDescentBoxInMap\`: the frustum and the range on the oriented box), or
 *  draws none of the clusters under it (\`pagedShadowDescentNotDrawn\`), or the placement is shut. */
fn outsideFrustum(w:u32,lo:vec3f,hi:vec3f)->bool{
 return descentHeld.shut||!pagedShadowDescentBoxInMap(descentHeld.pd,descentHeld.box)||pagedShadowDescentNotDrawn(w,descentHeld.pd.handle,descentHeld.pd,descentHeld.box);
}`

/** The scales of a node's ball and whether its error shows. */
const descentScalesText = `/** The smallest and the largest edge scale of the ball of node \`node\` of placement \`w\` in the running
 *  entry's mip view (\`pagedShadowRenderEdgeScales\`), the radius at the placement's largest stretch, projected
 *  once for the node; the view \`descentHeld\` is the node's. */
fn pagedShadowDescentScales(node:CullNode,w:u32)->vec2f{
 if(!descentHeld.scaled){
  let stretch=bitcast<f32>(framesStretchBits(w));
  let box=descentHeld.box;
  descentHeld.scales=pagedShadowRenderEdgeScales(pagedShadowDescentBall(box,node,w),node.sphere.w*stretch,box.shiftedToClip,descentHeld.pd.lightViewToClip,descentHeld.lens);
  descentHeld.scaled=true;
 }
 return descentHeld.scales;
}
/** Whether the error \`error\` of node \`node\` of placement \`w\` shows in the running entry's mip view
 *  (\`pagedShadowRenderErrorShows\`), the error taken at the placement's largest axis scale as the cull and
 *  the camera's cut take it. */
fn pagedShadowDescentShows(node:CullNode,w:u32,error:f32)->bool{
 return pagedShadowRenderErrorShows(pagedShadowDescentScales(node,w).x,error*maxAxisScale(worldsLinear(w)),descentHeld.lens.focal);
}
/** The pixels the running entry's map spans of the error the subtree of \`node\` replaces, the
 *  reference's priority of a node (its threshold over the edge scale): none where the map does not
 *  hold the node (\`pagedShadowDescentBoxInMap\`), unbounded for a ball wholly behind the near plane. */
fn pagedShadowDescentReach(node:CullNode,w:u32)->f32{
 if(!pagedShadowDescentBoxInMap(descentHeld.pd,descentHeld.box)){return 0.0;}
 let scale=pagedShadowDescentScales(node,w).x;
 if(!(scale>0.0)){return FLOAT32_MAX;}
 return node.maxParentError*maxAxisScale(worldsLinear(w))*descentHeld.lens.focal/scale;
}
/** Whether the running entry's view needs the subtree of \`node\`: the error it replaces shows (\`pagedShadowDescentShows\`),
 *  or none bounds it; a node the map does not hold is not. */
fn pagedShadowDescentNeeded(node:CullNode,w:u32)->bool{
 if(node.maxParentError<0.0){return true;}
 return pagedShadowDescentBoxInMap(descentHeld.pd,descentHeld.box)&&pagedShadowDescentShows(node,w,node.maxParentError);
}`

/** The view floor and the request priority. */
const descentFloorText = `/** Whether the running entry's view drops the leaf \`node\` as too coarse (\`cutMinLodCulling\`): its
 *  floor (\`minError\`) shows even at the largest edge scale of its ball, \`far · t < focal · floor\`
 *  multiplied out as the reference's cluster cull has it — and no cluster of it waits for a finer
 *  group, its share's child bits read at its cluster records (\`leafClosed\`): a leaf one of whose
 *  clusters waits is kept (the reference's sign of \`MinLODError\`). The clusters of such a leaf are
 *  all drawn at their parents' level in this mip. The scale is asked before the bits. */
fn viewFloor(node:CullNode,w:u32)->bool{
 if(!floorApplies(node)){return false;}
 if(!(pagedShadowDescentScales(node,w).y*params.threshold<descentHeld.lens.focal*node.minError*maxAxisScale(worldsLinear(w)))){return false;}
 return leafClosed(infoOf(pageBaseOf(w)+node.firstPage,w),node.pageCount);
}
/** A kept leaf's request priority: the reach of the error its pages replace over the threshold, as
 *  the camera's (\`leafPriority\`), at the shadow views' category; unbounded without a ceiling. */
fn pagedShadowDescentPriority(node:CullNode,w:u32)->u32{
 var reach=FLOAT32_MAX;
 if(node.maxParentError>=0.0){reach=pagedShadowDescentReach(node,w)/max(params.threshold,1e-30);}
 return ${requestPriorityOf(PAGED_SHADOW_REQUEST_CATEGORY, 'reach')};
}`

/** A cell of the placement tree against the running entry's map and the pages it draws. */
const descentCellText = `/** Whether the running entry's view does not need cell \`t\` of the placement tree, its render-frame
 *  box \`lo\`..\`hi\` (the main view's eye taken off its world box, \`cellLow\`), its box and its sphere
 *  carried to the map's shifted space by the eye: its map does not hold the box, or no caster of its
 *  class could be drawn under it (\`pagedShadowDescentCellDraws\`). */
fn pagedShadowDescentCellOutside(t:u32,lo:vec3f,hi:vec3f)->bool{
 let h=pagedShadowHandleFromId(descentMap());
 let pd=pagedShadowProjectionOf(h);
 let box=pagedShadowDescentCellBox(pd,lo,hi);
 return !pagedShadowDescentBoxInMap(pd,box)||!pagedShadowDescentCellDraws(h,pd,box,pagedShadowDescentCellClass(t));
}
/** A cell's render-frame box \`lo\`..\`hi\` in map \`pd\`'s shifted space: its sphere and its half
 *  extents (\`pagedShadowDescentBox\`), the eye carrying it. */
fn pagedShadowDescentCellBox(pd:PagedShadowProjectionData,lo:vec3f,hi:vec3f)->PagedShadowDescentBox{
 return pagedShadowDescentBox(pd,pagedShadowDescentCellBall(lo,hi),vec3f(0.0),pagedShadowDescentCellAxes(lo,hi));
}
/** The word kept group \`t\` hands the members it deposits (\`openCell\`): the layers of its class
 *  (\`pagedShadowDescentCellClass\`) that draw under its box in the running entry's view, each asked alone in
 *  the group's channels as its cell test asks a class (\`pagedShadowDescentCellDraws\`), a class bit each, with
 *  \`GROUP_DRAWS_ASKED\`; none where its class is untested, its members then tested whole. */
fn pagedShadowDescentGroupDraws(t:u32)->u32{
 let held=pagedShadowDescentCellClass(t);
 if((held&CELL_UNTESTED)!=0u){return 0u;}
 let h=pagedShadowHandleFromId(descentMap());
 let pd=pagedShadowProjectionOf(h);
 let box=pagedShadowDescentCellBox(pd,cellLow(t),cellHigh(t));
 var draws=GROUP_DRAWS_ASKED;
 for(var k=0u;k<3u;k++){
  let layer=CELL_STATIC<<k;
  if((held&layer)!=0u&&pagedShadowDescentCellDraws(h,pd,box,layer|(held&~CELL_LAYERS))){draws|=layer;}
 }
 return draws;
}
/** Whether member \`k\` of a kept group whose entries carry \`draws\` (\`pagedShadowDescentGroupDraws\`) is
 *  tested: its own class (\`pagedShadowDescentMemberClass\`) asked of its group's box as the cell test asks a
 *  class (\`pagedShadowDescentCellDraws\`) — untested, or in a channel of the view's light with a layer that
 *  draws there. That test keeps every member the levels keep (a member's box lies in its group's),
 *  so a member it leaves is one its own test drops (\`pagedShadowDescentNotDrawn\`): a still member beside a
 *  mover in a cached view is left at its group, as the reference's chunk cull leaves a static chunk,
 *  where it cost a level its whole test. Every member of a group whose layers were not asked. */
fn pagedShadowDescentMemberTested(k:u32,draws:u32)->bool{
 if((draws&GROUP_DRAWS_ASKED)==0u){return true;}
 let held=pagedShadowDescentMemberClass(k);
 if((held&CELL_UNTESTED)!=0u){return true;}
 return ((held>>CELL_CHANNELS_SHIFT)&descentChannels())!=0u&&(held&draws&CELL_LAYERS)!=0u;
}
/** Whether a member of a cell of class \`held\` (\`pagedShadowDescentMemberClass\`) could be drawn under the
 *  cell's box \`box\` into the running entry's map \`h\` (\`pd\`): one of the light's channels held, and a
 *  page to draw under the box in a layer one of them may draw into (\`pagedShadowDescentDraws\`) — the
 *  static layer's, the layer of one whose cache state turned in the map's view (every wanted page
 *  of either layer), the dynamic layer's —, each the layer \`pagedShadowCasterLayer\` gives such a member,
 *  over any receiver: the cell leaves the cover out, as the reference's chunk cull does in a cached
 *  view. A member's box lies in the cell's, so its clip depths reach no farther and its pixels cover
 *  no page the cell's miss: a cell this rejects holds no member the levels would keep. A class
 *  untested keeps it. */
fn pagedShadowDescentCellDraws(h:PagedShadowHandle,pd:PagedShadowProjectionData,box:PagedShadowDescentBox,held:u32)->bool{
 if((held&CELL_UNTESTED)!=0u){return true;}
 let view=descentViewWord(descentView);
 if(((held>>CELL_CHANNELS_SHIFT)&(view>>${VIEW_CHANNELS_SHIFT}u))==0u){return false;}
 let mip=(view>>${VIEW_MIP_SHIFT}u)&7u;
 let pixels=pagedShadowMipPixels(box.cull,mip);
 // The dynamic layer first, where the sun's cover leaves every asked page stale; an uncached map
 // draws every member into it, so its other layers are the same.
 let layers=select(held,select(0u,CELL_DYNAMIC,(held&(CELL_STATIC|CELL_TURNED|CELL_DYNAMIC))!=0u),pd.uncached);
 if((layers&CELL_DYNAMIC)!=0u&&pagedShadowDescentDrawsAt(h,pd,box,pixels,mip,pagedShadowCasterLayer(true,0u,pd),false)){return true;}
 if((layers&CELL_STATIC)!=0u&&pagedShadowDescentDrawsAt(h,pd,box,pixels,mip,pagedShadowCasterLayer(false,0u,pd),false)){return true;}
 // The state of a member whose cache state turned in the map's view (\`castInstanceState\`).
 let turned=1u<<(16u+pd.viewSlot);
 return (layers&CELL_TURNED)!=0u&&pagedShadowDescentDrawsAt(h,pd,box,pixels,mip,pagedShadowCasterLayer(false,turned,pd),false);
}
/** The half axes of a cell's render-frame box: its half extents on the world's axes. */
fn pagedShadowDescentCellAxes(lo:vec3f,hi:vec3f)->array<vec3f,3>{
 let side=0.5*(hi-lo);
 return array<vec3f,3>(vec3f(side.x,0.0,0.0),vec3f(0.0,side.y,0.0),vec3f(0.0,0.0,side.z));
}
/** The sphere of a cell's render-frame box in the world. */
fn pagedShadowDescentCellBall(lo:vec3f,hi:vec3f)->vec4f{
 let world=0.5*(lo+hi)+cutView.cameraWorld;
 return vec4f(world,length(0.5*(hi-lo)));
}`

const descentBallText = (prefiltered: boolean) =>
  /* wgsl */ `${descentGrowthText}\n${descentViewText}${descentDrawnText(prefiltered)}\n${descentScalesText}\n${descentFloorText}\n${descentCellText}`

/** The classes of the placement tree's nodes, made each frame the descent runs, before its levels. */
const descentClassesText = /* wgsl */ `
${wgslConsts({ ...CELL_CLASS_BITS, TREE_MAX_LEVELS })}
/** What member \`k\` of the tree's order may draw into, as the levels judge it (\`testMember\`, then
 *  \`outsideFrustum\`): nothing where its group's level never tests it or it casts no shadow into the
 *  maps (\`MOBILITY_SHADOWLESS\`); untested where the placements' words do not hold it, which the
 *  levels keep whatever the pages (\`pagedShadowDescentNotDrawn\`); else its light groups and the layers
 *  it may draw into in some view (\`pagedShadowCasterLayer\`): the static one, still; the static one with every
 *  wanted page, still and turned in a view; the dynamic one, moving or deforming, wearing an offset
 *  that invalidates, or cached as dynamic in a view. */
fn pagedShadowDescentMemberClass(k:u32)->u32{
 let w=treeMember(k);
 if(w==NO_INDEX||!opensRoot(w)||drawnAlways(w)){return 0u;}
 if(w>=pagedShadowRootCount()){return CELL_UNTESTED;}
 let roots=pagedShadowRootWords(w);
 if((roots.word&${MOBILITY_SHADOWLESS}u)!=0u){return 0u;}
 let moves=(roots.word&${MOBILITY_MOVING | MOBILITY_DEFORMS}u)!=0u;
 var held=pagedShadowRootChannels(roots.word)<<CELL_CHANNELS_SHIFT;
 if(!moves){held|=CELL_STATIC;}
 if(!moves&&(roots.viewBits>>16u)!=0u){held|=CELL_TURNED;}
 if(moves||(roots.word&${MOBILITY_OFFSET_INVALIDATES}u)!=0u||(roots.viewBits&0xFFFFu)!=0u){held|=CELL_DYNAMIC;}
 return held;
}
/** The word of node \`t\` of the tree's classes, in the descent's \`work\` behind the word that says
 *  this frame made them. */
fn classWord(t:u32)->u32{return classBase()+1u+t;}
/** The class of node \`t\` of the tree: the union of its members' (\`pagedShadowDescentMemberClass\`), untested
 *  where this frame made none. */
fn pagedShadowDescentCellClass(t:u32)->u32{
 if(atomicLoad(&work[classBase()])==0u){return CELL_UNTESTED;}
 return atomicLoad(&work[classWord(t)]);
}
/** The tree's groups, its last level, under its nodes \`first\` to \`last\` of one level: walked down along
 *  the first child of the first and the last child of the last, as \`openCell\` reads a cell's
 *  children — the first group's node and the one past the last. */
fn pagedShadowTreeGroupsUnder(first:u32,last:u32)->vec2u{
 var low=first;var high=last;
 for(var level=0u;level<TREE_MAX_LEVELS&&treeWord(low,${NODE_KIND}u)!=TREE_GROUP;level++){
  low=treeWord(low,${NODE_FIRST_CHILD}u);
  high=treeWord(high,${NODE_FIRST_CHILD}u)+treeWord(high,${NODE_CHILD_COUNT}u)-1u;
 }
 return vec2u(low,high+1u);
}
/** The tree's groups (\`pagedShadowTreeGroupsUnder\` its top), none where its classes would pass the end of
 *  the descent's \`work\`. */
fn pagedShadowTreeGroups()->vec2u{
 let groups=pagedShadowTreeGroupsUnder(0u,cutView.treeTop-1u);
 if(classWord(groups.y-1u)>=arrayLength(&work)){return vec2u(0u);}
 return groups;
}
var<workgroup> classHeld:atomic<u32>;
var<workgroup> classViews:u32;
/** Whether this frame's descent has a view, read once a workgroup: none, the classes are left unmade
 *  (every cell untested) and cost a word. */
fn pagedShadowClassesAsked(lane:u32)->bool{
 if(lane==0u){classViews=descentViews();}
 return workgroupUniformLoad(&classViews)!=0u&&hasTree();
}
/** A workgroup a group of the placement tree, a thread a member \`openCell\` deposits: the group's
 *  class, the union of its members' (\`pagedShadowDescentMemberClass\`). The first group's first thread says
 *  the classes are made, once the walk down the tree reached its groups and their words fit; a frame
 *  with no view makes none (\`pagedShadowClassesAsked\`). */
@compute @workgroup_size(WORKGROUP_THREADS) fn ${PAGED_SHADOW_DESCENT_ENTRY.classes}(@builtin(workgroup_id) at:vec3u,@builtin(num_workgroups) n:vec3u,@builtin(local_invocation_index) lane:u32){
 if(!pagedShadowClassesAsked(lane)){return;}
 let groups=pagedShadowTreeGroups();
 let t=groups.x+at.x+at.y*n.x;
 let live=t<groups.y;
 if(live&&lane<treeWord(t,${NODE_CHILD_COUNT}u)){atomicOr(&classHeld,pagedShadowDescentMemberClass(treeWord(t,${NODE_FIRST_CHILD}u)+lane));}
 workgroupBarrier();
 if(lane!=0u||!live){return;}
 atomicStore(&work[classWord(t)],atomicLoad(&classHeld));
 if(t==groups.x&&treeWord(t,${NODE_KIND}u)==TREE_GROUP){atomicStore(&work[classBase()],1u);}
}
/** Once the groups' classes are made, a workgroup a cell of the tree — every node before its groups
 *  —: the union of the classes of the groups under it, its class. */
@compute @workgroup_size(WORKGROUP_THREADS) fn ${PAGED_SHADOW_DESCENT_ENTRY.cellClasses}(@builtin(workgroup_id) at:vec3u,@builtin(num_workgroups) n:vec3u,@builtin(local_invocation_index) lane:u32){
 if(!pagedShadowClassesAsked(lane)){return;}
 let t=at.x+at.y*n.x;
 let live=t<pagedShadowTreeGroups().x;
 var under=vec2u(0u);
 if(live){under=pagedShadowTreeGroupsUnder(t,t);}
 for(var g=under.x+lane;g<under.y;g+=WORKGROUP_THREADS){atomicOr(&classHeld,atomicLoad(&work[classWord(g)]));}
 workgroupBarrier();
 if(lane==0u&&live){atomicStore(&work[classWord(t)],atomicLoad(&classHeld));}
}
`

const descentHiddenText = /* wgsl */ `
/** Whether the pyramid of map \`h\` (\`pd\`) hides the box \`box\` of the running entry (its centre
 *  \`prev\` further on and its half axes \`prevAxes\` where the previous image drew it) in its mip: in the
 *  main pass the previous frame's, the box tested where the previous image drew it (the casters'
 *  cull tests a cluster so: \`pagedShadowHiddenBefore\`), in both layers of the map; in the post
 *  pass this frame's, each layer's stale rect clipped as the cull clips it, and a layer with no
 *  page to draw under the box hides it. A box too wide for a test of its pages
 *  (\`pagedShadowBoxPastPageLevel\`: its rect under the previous view in the main pass, under this one in
 *  the post pass) is hidden by no pyramid. */
fn pagedShadowDescentHidden(h:PagedShadowHandle,pd:PagedShadowProjectionData,box:PagedShadowDescentBox,prev:vec3f,prevAxes:array<vec3f,3>)->bool{
 let mip=descentMip();
 let texels=i32(PAGED_SHADOW_LEVEL0_TEXELS>>mip);
 let nearClip=pd.lightKind!=LIGHT_KIND_DIRECTIONAL;
 if(cutPass()==CUT_POST){
  let wide=pagedShadowBoxPastPageLevel(box.cull,texels);
  return pagedShadowDescentHiddenNow(h,mip,box.cull,texels,true,wide)&&pagedShadowDescentHiddenNow(h,mip,box.cull,texels,false,wide);
 }
 if(!pagedShadowPrevViewHolds(pd,mip)){return false;}
 let cull=pagedShadowPrevBoxInView(pd,box.center+prev,prevAxes[0],prevAxes[1],prevAxes[2],nearClip);
 // A box too wide for a test of its pages is seen (\`pagedShadowBoxPastPageLevel\`): its children are tested.
 if(pagedShadowBoxPastPageLevel(cull,texels)){return false;}
 return pagedShadowHiddenBefore(pd,cull,mip,texels,true)&&pagedShadowHiddenBefore(pd,cull,mip,texels,false);
}
/** The post pass's test in one layer of the map: the box's pixels clipped to the layer's stale rect,
 *  hidden if none is left or, unless the box is too wide for a test of its pages (\`wide\`,
 *  \`pagedShadowBoxPastPageLevel\`), the pyramid hides every page of the layer's the box lies on. */
fn pagedShadowDescentHiddenNow(h:PagedShadowHandle,mip:u32,cull:PagedShadowBoxInView,texels:i32,staticLayer:bool,wide:bool)->bool{
 let pixels=pagedShadowStalePixels(cull,h,mip,staticLayer,false);
 if(any(pixels.zw<pixels.xy)){return true;}
 if(wide){return false;}
 let marks=select(PAGED_SHADOW_PAGE_DYNAMIC_STALE,PAGED_SHADOW_PAGE_STATIC_STALE,staticLayer);
 return pagedShadowHiddenNow(h,mip,cull,texels,pixels,marks,staticLayer);
}
/** The verdict on the box \`lo\`..\`hi\` of placement \`w\` (\`NO_INDEX\`, a cell of the tree, a box of
 *  the render frame), grown by the deformation's reach, once it passed the running view's frustum
 *  and level of detail: seen where the previous frame holds no pyramid to test (the block's
 *  \`OCCLUSION_TWO_PASS\`); else hidden by the previous frame's, held for the post pass
 *  (\`BOX_OCCLUDED\`), or, in the post pass, hidden by this frame's, gone (\`BOX_CULLED\`). */
fn boxSight(lo:vec3f,hi:vec3f,w:u32)->u32{
 if((cutView.occlusion&OCCLUSION_TWO_PASS)==0u){return BOX_SEEN;}
 let h=pagedShadowHandleFromId(descentMap());
 var hidden:bool;
 if(w==NO_INDEX){
  let pd=pagedShadowProjectionOf(h);
  let box=pagedShadowDescentCellBox(pd,lo,hi);
  hidden=pagedShadowDescentHidden(h,pd,box,vec3f(0.0),box.axes);
 }else{
  let box=descentHeld.box;
  // The box where the previous image drew it: its centre moved, its half axes the current ones unless
  // the placement's linear part changed.
  var prevAxes=box.axes;
  if(!pagedShadowRenderPrevStill(w)){pagedShadowRenderPrevAxes(w,lo,hi,descentHeld.growth,&prevAxes);}
  hidden=pagedShadowDescentHidden(h,descentHeld.pd,box,pagedShadowRenderPrevShift(w,0.5*(lo+hi),box.high.xyz,box.low),prevAxes);
 }
 if(!hidden){return BOX_SEEN;}
 return select(BOX_OCCLUDED,BOX_CULLED,cutPass()==CUT_POST);
}`

const descentGateStubsText = /* wgsl */ `
// The tests the casters' kernel makes of an object, a cluster at a time: none here (\`DAG_NO_GATES_WGSL\`).
`

const descentKernelsText = () => /* wgsl */ `
/** A thread a light of the frame: its maps' views listed — a map and a mip of it, where the mip
 *  has a page to draw (\`pagedShadowRenderMapMips\`) —, in the room the parameters name (\`viewCap\`). */
@compute @workgroup_size(WORKGROUP_THREADS) fn ${PAGED_SHADOW_DESCENT_ENTRY.views}(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let rank=flatIndex(id,n,WORKGROUP_THREADS);
 if(rank>=params.lightCount){return;}
 let light=descentLight(rank);
 let end=descentMapsEnd(light);
 let channels=descentLightChannels(rank)<<${VIEW_CHANNELS_SHIFT}u;
 var listed=0u;
 for(var map=light.x;map<end;map++){listed+=countOneBits(pagedShadowRenderMapMips(map));}
 if(listed==0u){return;}
 var at=atomicAdd(&work[viewBase()],listed);
 for(var map=light.x;map<end;map++){
  var mips=pagedShadowRenderMapMips(map);
  while(mips!=0u){
   let mip=firstTrailingBit(mips);
   mips&=mips-1u;
   if(at<params.viewCap){atomicStore(&work[viewBase()+1u+at],map|(mip<<${VIEW_MIP_SHIFT}u)|channels);}
   at++;
  }
 }
}
/** The descent's reset and queue 0: the readout's counters, the lists', the pages' mask; then each
 *  view's roots, a thread a slot (\`rootSlots\` a view), as the camera's \`dagPrepare\` writes its own. */
@compute @workgroup_size(WORKGROUP_THREADS) fn ${PAGED_SHADOW_DESCENT_ENTRY.prepare}(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let i=flatIndex(id,n,WORKGROUP_THREADS);
 if(i==0u){
  atomicStore(&out.count,0u);atomicStore(&out.overflow,0u);atomicStore(&out.occluded,0u);atomicStore(&out.postHidden,0u);
  atomicStore(&out.frustumRejected,0u);atomicStore(&out.lodLevel,0u);resetCounters();
  out.pages[cutView.listCap+${PEAK_NODES}u]=0u;
  // The tree's classes unmade until this frame's kernels make them: a cell is judged untested meanwhile.
  atomicStore(&work[classBase()],0u);
 }
 if(i<blockCount()){for(var k=0u;k<BLOCK_MASK_WORDS;k++){atomicStore(&work[drawMaskBase()+BLOCK_MASK_WORDS*i+k],0u);}}
 let slots=rootSlots();
 if(slots==0u||i/slots>=descentViews()){return;}
 descentView=i/slots;
 let r=i%slots;
 if(hasTree()){prepareTreeRoots(r);return;}
 openRoot(r,r);
}
/** Once a pass of the descent ran, the main pass or the post pass: the pages it listed (held to the
 *  room) for the casters' kernel, from the first this pass listed, and the casters found so far. */
@compute @workgroup_size(1) fn ${PAGED_SHADOW_DESCENT_ENTRY.close}(){
 atomicStore(&counts[PAGED_SHADOW_RENDER_COUNT_LISTED_FIRST],atomicLoad(&work[candFirstWord()]));
 atomicStore(&counts[PAGED_SHADOW_RENDER_COUNT_LISTED],min(atomicLoad(&work[candCounter()]),cutView.candCap));
 atomicStore(&counts[PAGED_SHADOW_RENDER_COUNT_CAST_FIRST],atomicLoad(&counts[0]));
 // The most nodes a pass of the image asked where they passed its budget, none within it, kept over the
 // view passes' post passes (\`pagedShadowDescentPeakNodes\`).
 let asked=max(atomicLoad(&work[nodeTotalWord(CUT_MAIN)]),atomicLoad(&work[nodeTotalWord(CUT_POST)]));
 let peak=cutView.listCap+${PEAK_NODES}u;
 out.pages[peak]=max(out.pages[peak],select(0u,asked,asked>cutView.nodeBudget));
}`

/** The shadow views' descent over `layout`'s paged shadow map tables (above). */
export const pagedShadowDescentWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(
    /* wgsl */ `
${descentDeclarationsText()}${descentViewsText}${descentBallText(layout.prefilteredDistant)}${descentClassesText}${descentHiddenText}${descentGateStubsText}${descentKernelsText()}
`,
    [
      DAG_ACCESS_WGSL,
      DAG_RECORD_WGSL,
      dagLevelWgsl(PAGED_SHADOW_DESCENT_SHAPE),
      dagListsWgsl(PAGED_SHADOW_DESCENT_SHAPE),
      dagTreeDescentWgsl(PAGED_SHADOW_DESCENT_SHAPE),
      dagPostPassWgsl(PAGED_SHADOW_DESCENT_SHAPE),
      DAG_TREE_PREPARE_WGSL,
      DAG_WORLD_GATE_WGSL,
      DAG_NO_GATES_WGSL,
      PAGED_SHADOW_OFFSET_GROWS_WGSL,
      ROOT_WORDS_WGSL,
      DAG_AXIS_SCALES_WGSL,
      DAG_CUT_PASS_WGSL,
      BLOCK_MASK_WORDS_WGSL,
      DAG_FLOOR_GUARD_WGSL,
      DAG_READING_WGSL,
      DAG_VIEWS_WGSL,
      DAG_ARM_WGSL,
      markReachWgsl,
      worldAtEyeWgsl('worlds'),
      PAGED_SHADOW_CASTER_SPHERE_WGSL,
      PAGED_SHADOW_PREV_SHIFT_WGSL,
      PAGED_SHADOW_RENDER_EDGE_SCALE_WGSL,
      PAGED_SHADOW_RENDER_MAP_VIEW_WGSL,
      pagedShadowRenderOverlapBlock(layout.prefilteredDistant),
      PAGED_SHADOW_BOX_VIEW_WGSL,
      PAGED_SHADOW_CASTER_BOX_CULL_WGSL,
      pagedShadowCasterLayerBlock(layout.prefilteredDistant),
      PAGED_SHADOW_OCCLUSION_TEST_WGSL,
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_RENDER_PARAMS_WGSL,
      pagedShadowBindingsWgsl(1, PAGED_SHADOW_DESCENT_SPECS, layout),
      FLOAT32_MAX,
      DRAW_MASK_ACCESS_WGSL,
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
    ],
  )
