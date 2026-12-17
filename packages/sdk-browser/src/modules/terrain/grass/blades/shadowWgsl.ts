import { wgslBlock, wgslConst, wgslFn, wgslStruct } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { fieldLayout } from '../../../../gpu/core/fieldLayout.ts'
import {
  FLAT_INDEX_WGSL,
  GROUP_GRID_WGSL,
  indirectArgsWgsl,
  WORKGROUP_THREADS_WGSL,
} from '../../../../gpu/dispatch/grid.ts'
import {
  PAGED_SHADOW_CM_PER_UNIT,
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_PAGE_TEXELS,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { BLADE_SHADOW_WIND_SHARE } from './shadowLevels.ts'
import { PAGED_SHADOW_PAGE_ADDRESS_WGSL } from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import {
  PAGED_SHADOW_FORWARD_LAYOUT,
  pagedShadowBindingsWgsl,
  type PagedShadowBindingSpec,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { PAGED_SHADOW_RENDER_DEPTH_WGSL } from '../../../shadows/pagedShadow/engine.ts'
import { WIND_AT_WGSL, WIND_WGSL } from '../../../../scene/wind/windWgsl.ts'
import {
  BLADE_DRAW,
  bladeCurveWgsl,
  bladeJitterWgsl,
  bladeLookWgsl,
  bladeTiltWgsl,
  bladeVertexAtWgsl,
} from './bladeWgsl.ts'
import { groundClipmapBindings, groundRangesBinding } from './groundClipmapWgsl.ts'
import { pushAtWgsl, pushBendWgsl, pushFieldBindings } from './pushWgsl.ts'
import {
  BLADE_LOD_PIXELS,
  BLADE_SEED,
  BLADE_SEED_BINDINGS,
  bladeClearedWgsl,
  bladeSeedWgsl,
  bladeTileGroundWgsl,
} from './seedWgsl.ts'
import { undersideBindings } from './undersideWgsl.ts'

/**
 * THE BLADES' SHADOWS, cast into the pages of the suns' clipmaps the image clears and draws again
 * (`shadowPass.ts` runs it between the shadows' raster and the pages' merge; `shadow.ts` is the
 * TypeScript twin of its maths; `shadowLevels.ts` says which levels take them and how). Two passes
 * a variety:
 *
 *  - `bladeShadowPages`, a thread a page of the image's list of pages to clear (`pagesToClear`): a
 *    page of a sun's clipmap level no coarser than the variety's last (`lastLevel`) takes the
 *    blades in the layer it clears where the level asks them there (`bladeShadowPose`): a level the
 *    wind moves (finer than `windLevel`), or the push where the blades it bends cast into the page
 *    (finer than `pushLevel`, `bladeShadowBent`), in its dynamic layer, posed by the wind and the
 *    push of this image; a still level in its static layer, posed under the wind's mean, cached until a
 *    change of the blades stales it; every level in the dynamic layer of a map drawn uncached. The
 *    roots whose blades may reach the page lie under it along the sun, between the ground's
 *    lowest and highest: that strip is cut in slabs of height (`bladeShadowSlab`), each slab's box
 *    on the ground narrowed to the ground's own heights under it (`bladeTileGround`), its cells
 *    listed in items of `BLADE_SHADOW_CHUNK`² cells at most. The items a variety lists at an image
 *    are `room` at most: a page whose items find none left is marked to draw again at the next
 *    image (the raster's marks, `rasterMarks`, its layer's invalidation), so a frame that clears
 *    every page — a cut of the camera — spreads the blades over the next images and costs no more
 *    than its room. A static layer whose level moves asks the moving pose, admitted while the moving
 *    pages together ask half the room at most (`bladeShadowAdmitted`), else drawn still in the
 *    static layer — a page the room cannot move keeps its blades still, never loses them —; the
 *    still pages are listed in the room the moving ones do not ask, the moving ones last, in the
 *    room they were admitted to (`BLADE_SHADOW_PHASE_*`). Each page of the pool records
 *    which layer holds the variety's blades (`BLADE_SHADOW_RECORD_*`): the dynamic one draws them
 *    where the static one was drawn without them, and only there. A page takes half the
 *    room at most, its box cut past it and never retried (`bladeShadowList`). A page that takes an
 *    item is marked drawn in the layer the maps would mark it in (`bladeShadowDrawnLayer`), so they
 *    never skip it as still empty.
 *  - `bladeShadowCells`, a workgroup an item, a thread a cell: the blade of the cell sown as the
 *    image's seeding sows it (`bladeSeed` of level 0, the same hashes, the ground, its holes and
 *    weights, the objects over it, `bladeCleared`), the eye's thinning left out — the shadow's
 *    uniform is the seeding's with the rings and the fade made endless —, so a page holds the
 *    same blades whatever the eye; its spine posed by the draw's own tilts and curve
 *    (`bladeTilt`, `bladeCurve`) and its strip by the draw's vertex (`bladeVertexAt`), its width
 *    turned toward the sun as the drawn one turns toward the eye (`BLADE_SHADOW_TURN`), never
 *    widened: a texel's centre is covered by the blade's own width, so a thin blade's shadow keeps
 *    its share of the light at any level. Its triangles are rastered over the page's texels by
 *    their centres, each depth joined to the pool by `atomicMax` in the layer's slice, as the
 *    engine's own software raster joins it.
 */

/** Cells a side of an item at most: 1024 cells, sixteen of a workgroup's turns. */
export const BLADE_SHADOW_CHUNK = 32
/** Slabs of height a page's strip is cut in at most. */
const BLADE_SHADOW_SLABS = 16
/** The items a variety lists at an image at most (`room`), and the cells they hold at most
 *  (`cells`): what bounds a frame's cost, whatever the density and however many pages it clears. */
export const BLADE_SHADOW_ROOM = 2048,
  BLADE_SHADOW_CELLS = 1 << 18
/** The words of the counters, emptied at each image the pass runs for the variety (its lists'
 *  `castAt`, `shadowPass.ts`): the items listed (`items`), the cells' dispatch (three, from word
 *  1), the cells listed (`cells`); then what a proof reads back of the image — the pages listed in
 *  the moving pose (`moving`), the pages the room refused in the moving pose and in the still one
 *  (`movingFull`, `stillFull`), the pages cut at their share (`capped`), the cells and items the
 *  moving pages ask, one word of two fields (`demand`, `bladeShadowDemandOf`), and the pages a
 *  moving level keeps still for want of room (`demoted`). */
export const BLADE_SHADOW_WORD = {
  items: 0,
  cells: 4,
  moving: 5,
  movingFull: 6,
  stillFull: 7,
  capped: 8,
  demand: 9,
  demoted: 10,
} as const
/** The cells and the items the pages kept still ask at this image to move at the next
 *  (`bladeShadowPromoted`), a word of two fields as `demand`, past the proof's (`BLADE_SHADOW_WORD`):
 *  held apart from the moving pages' demand, which the still pages' room is read from in the same
 *  phase. */
const BLADE_SHADOW_PROMOTED = 11
/** Words of the counters (`BLADE_SHADOW_WORD`, `BLADE_SHADOW_PROMOTED`). */
export const BLADE_SHADOW_COUNTERS = 12
/** A demand's word (`BLADE_SHADOW_WORD.demand`, `BLADE_SHADOW_PROMOTED`): its cells in the low
 *  `BLADE_SHADOW_DEMAND_SHIFT` bits, its items above — the moving pages' half of the room at most,
 *  `BLADE_SHADOW_CELLS / 2` (2¹⁷, 18 bits) and `BLADE_SHADOW_ROOM / 2` (1024, 11 bits) —, so that
 *  both are taken by one atomic step (`bladeShadowTake`). */
export const BLADE_SHADOW_DEMAND_SHIFT = 18
const W = BLADE_SHADOW_WORD
/** A demand's word read as its cells and items, and written from them (`BLADE_SHADOW_DEMAND_SHIFT`).
 *  TypeScript twins: `bladeShadowDemandOf`, `bladeShadowDemandWord`. */
const bladeShadowDemandWgsl = wgslFn(
  'bladeShadowDemandOf',
  [],
  `fn bladeShadowDemandOf(word:u32)->vec2u{return vec2u(word&${(1 << BLADE_SHADOW_DEMAND_SHIFT) - 1}u,word>>${BLADE_SHADOW_DEMAND_SHIFT}u);}
fn bladeShadowDemandWord(demand:vec2u)->u32{return demand.x|(demand.y<<${BLADE_SHADOW_DEMAND_SHIFT}u);}`,
)
/** How far a blade's width turns toward the sun, as the drawn blade's turns toward the eye when
 *  it is seen near (`bladeVertexAt`'s `turn`). */
const BLADE_SHADOW_TURN = 0.2
/** The flags of `BladeShadowUni.flags`: the maps keep their pages from frame to frame. */
export const BLADE_SHADOW_CACHED = 1
/** No pose, a still one (the static layer's, or an uncached map's), a moving one (the dynamic
 *  layer's): `bladeShadowPose`. */
export const BLADE_SHADOW_NONE = 0,
  BLADE_SHADOW_STILL = 1,
  BLADE_SHADOW_MOVING = 2

/**
 * What a variety's shadows keep of each page of the pool between images (`records`, a word a pool
 * page, made zero): whether its static layer was drawn without the variety's blades, its level
 * moving there, so that the dynamic layer draws them at each image (`BLADE_SHADOW_RECORD_MOVING`);
 * whether the image clears its dynamic layer (`BLADE_SHADOW_RECORD_CLEARED`, from the first phase
 * to the last); whether its static layer, cleared at this image, asks to leave them to the dynamic
 * one (`BLADE_SHADOW_RECORD_PENDING`, from the first phase to the admission), or takes them in the
 * still pose (`BLADE_SHADOW_RECORD_STILL`, from its decision to its listing); and whether its level
 * moves there though the room kept it still (`BLADE_SHADOW_RECORD_DEMOTED`, till its static layer is
 * decided again: it asks it again where the room frees); and whether the moving pages' half could
 * not hold its dynamic layer's cost at this image (`BLADE_SHADOW_RECORD_SPILLED`, from its count to
 * its listing). A page's layers then never disagree: the
 * dynamic one draws the blades where the static one was drawn without them, and only there.
 */
export const BLADE_SHADOW_RECORD_MOVING = 1,
  BLADE_SHADOW_RECORD_CLEARED = 2
/** @internal The records' flags the shaders alone write and read past the two above. */
export const BLADE_SHADOW_RECORD_PENDING = 4,
  BLADE_SHADOW_RECORD_DEMOTED = 16,
  BLADE_SHADOW_RECORD_SPILLED = 32
const BLADE_SHADOW_RECORD_STILL = 8

/**
 * The phases of the pages' pass (`BLADE_SHADOW_PHASE`), one dispatch each over the pages the image
 * clears, in this order:
 *  - `BLADE_SHADOW_PHASE_MARK`: each dynamic layer cleared marks its page's record; each static
 *    layer cleared is decided — still, or asking to move where its level moves;
 *  - `BLADE_SHADOW_PHASE_COUNT`: each dynamic layer of a cached page recorded moving counts what it
 *    asks (`demand`), its share at most, where the moving pages' half still holds it, the
 *    decisions of this image read: the still pages leave it its room;
 *  - `BLADE_SHADOW_PHASE_UNCACHED_FIRST`, then `BLADE_SHADOW_PHASE_UNCACHED_LAST`: each dynamic
 *    layer of a map drawn uncached counts what it asks the same way, in what the pages already
 *    moving leave of the half: those never spill for it; half the pages first, the others after, by
 *    the parity of their pool index and the image's `turn`, so the pages the half cannot hold
 *    together take turns from image to image, none left out at every one;
 *  - `BLADE_SHADOW_PHASE_NEAR`, then `BLADE_SHADOW_PHASE_FAR`: each static layer that asks to move
 *    is admitted while the moving pages' half of the room holds it (`bladeShadowAdmitted`), else kept
 *    still — never lost; the pages the blades bend or the wind sways first (`near`), those of the
 *    push's box alone after;
 *  - `BLADE_SHADOW_PHASE_STILL`: each static layer kept still takes its blades in the still pose,
 *    the room the moving pages do not ask theirs — the whole of it where none moves; each page the
 *    room kept still whose level moves asks its static layer drawn again at the next image, where
 *    the moving pages' half now holds it (`bladeShadowPromoted`), to be admitted there;
 *  - `BLADE_SHADOW_PHASE_MOVING`: each dynamic layer of a page recorded moving takes its blades in
 *    the moving pose, which the count or the admission made room for; a map drawn uncached takes
 *    them all there; a page the moving pages' half could not hold waits for the next phase;
 *  - `BLADE_SHADOW_PHASE_SPILLED`: each dynamic layer the half could not hold lists after every
 *    other, in what they leave of the room: never in a room the pages it held are filling.
 */
export const BLADE_SHADOW_PHASE_MARK = 0,
  BLADE_SHADOW_PHASE_COUNT = 1,
  BLADE_SHADOW_PHASE_UNCACHED_FIRST = 2,
  BLADE_SHADOW_PHASE_UNCACHED_LAST = 3,
  BLADE_SHADOW_PHASE_NEAR = 4,
  BLADE_SHADOW_PHASE_FAR = 5,
  BLADE_SHADOW_PHASE_STILL = 6,
  BLADE_SHADOW_PHASE_MOVING = 7,
  BLADE_SHADOW_PHASE_SPILLED = 8

/**
 * The shadows' uniform, one a variety and a view, written whole at each image: the eye in the world
 * as two floats (`eyeHigh + eyeLow`), the first level the wind leaves still (`windLevel`, -1 for
 * none) and the last level the blades cast into (`lastLevel`, -1 for none), how far a blade reaches
 * from its root in the world's metres (`reach`, its tallest and widest), the items' room and the
 * cells' (`BLADE_SHADOW_ROOM`, `BLADE_SHADOW_CELLS`), the flags (`BLADE_SHADOW_CACHED`), the
 * shadow's distance in the world's metres (`distance`, each map's last level and the wind's share
 * read from it under the map's own resolution bias, `bladeShadowLevels`) and the wind the still
 * pose leans under (`still`, x and z metres a second: the wind's mean, in steps, so a page drawn
 * later leans as one drawn before); the first level the push leaves still (`pushLevel`, -1 for
 * none) and the world's box that holds every blade it bends, held to whole steps (`bent`,
 * `[x0, z0, x1, z1]` from the eye, empty where `x0 > x1`, between the heights `bentY` from the
 * eye's): a page of a level finer than `pushLevel` asks the moving pose where that box casts into
 * it, the still pose elsewhere (`bladeShadowBent`); and the same box not held to steps (`near`):
 * the pages it casts into are admitted to the moving pose first (`BLADE_SHADOW_PHASE_NEAR`); the
 * variety's casts in the view before this one (`turn`), whose parity says which of the maps drawn
 * uncached are counted first (`BLADE_SHADOW_PHASE_UNCACHED_FIRST`).
 */
export const BLADE_SHADOW = fieldLayout('BladeShadowUni', [
  ['eyeHigh', 'vec3f'],
  ['windLevel', 'i32'],
  ['eyeLow', 'vec3f'],
  ['lastLevel', 'i32'],
  ['reach', 'f32'],
  ['room', 'u32'],
  ['cells', 'u32'],
  ['flags', 'u32'],
  ['distance', 'f32'],
  ['still', 'vec2f'],
  ['pushLevel', 'i32'],
  ['bent', 'vec4f'],
  ['bentY', 'vec2f'],
  ['turn', 'u32'],
  ['near', 'vec4f'],
] as const)

/** An item: its page — its pool index, its slice at bit 30, moving at bit 31 —, its map, its page's
 *  address in the map (x | y << 16) and mip, its first cell, its cells along x and z, and the
 *  height its roots lie between. */
export const BLADE_SHADOW_ITEM_BYTES = 40

/** The bindings of group 0, the seeding's numbers kept for what both read: the seeding's uniform
 *  (made endless, `uni`), the ground clipmap, the draw's uniform (`draw`), the wind, the shadows'
 *  uniform (`shade`), the items and their counters, the ground's ranges, the undersides. Group 1 is
 *  the push field's, group 2 the shadow maps' (`BLADE_SHADOW_PAGES_SPECS`, `BLADE_SHADOW_CELLS_SPECS`). */
export const BLADE_SHADOW_BINDINGS = {
  uni: BLADE_SEED_BINDINGS.uni,
  ground: BLADE_SEED_BINDINGS.ground,
  draw: 4,
  wind: 5,
  shade: 6,
  items: 7,
  counters: 8,
  records: 9,
  ranges: BLADE_SEED_BINDINGS.ranges,
  underside: BLADE_SEED_BINDINGS.underside,
} as const
/** The push field's group (the cells' pass's; in the pages' pass, the phases' dispatch the
 *  `bladeShadowPagesArgs` writes, empty for the phases) and the shadow maps'. */
export const BLADE_SHADOW_PUSH_GROUP = 1,
  BLADE_SHADOW_MAPS_GROUP = 2

/** What the pages' pass reads of the shadow maps, group 2. */
export const BLADE_SHADOW_PAGES_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'clearArgs', binding: 1 },
  { resource: 'pagesToClear', binding: 2 },
  { resource: 'poolPageInfo', binding: 3 },
  { resource: 'projectionData', binding: 4 },
  { resource: 'rasterMarks', binding: 5, access: 'read_write' },
]
/** What the cells' pass reads and writes of the shadow maps, group 2: the pool's two slices. */
export const BLADE_SHADOW_CELLS_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'projectionData', binding: 4 },
  { resource: 'pagePool', binding: 6, access: 'atomic' },
]

const UNIFORMS_WGSL = wgslBlock(
  'BLADE_SHADOW_UNIFORMS',
  [
    wgslStruct(BLADE_SEED.name, [], BLADE_SEED.wgsl),
    wgslStruct(BLADE_DRAW.name, [], BLADE_DRAW.wgsl),
    wgslStruct(BLADE_SHADOW.name, [], BLADE_SHADOW.wgsl),
    WIND_WGSL,
  ],
  `@group(0) @binding(${BLADE_SHADOW_BINDINGS.uni}) var<uniform> uni:BladeSeedUni;
@group(0) @binding(${BLADE_SHADOW_BINDINGS.draw}) var<uniform> draw:BladeDrawUni;
@group(0) @binding(${BLADE_SHADOW_BINDINGS.wind}) var<uniform> wind:Wind;
@group(0) @binding(${BLADE_SHADOW_BINDINGS.shade}) var<uniform> shade:BladeShadowUni;`,
)

const ITEM_WGSL = wgslStruct(
  'BladeShadowItem',
  [],
  'struct BladeShadowItem{page:u32,map:u32,address:u32,mip:u32,lo:vec2i,size:vec2u,y:vec2f}',
)

const CONSTS_WGSL = wgslConst(
  'BLADE_SHADOW_CONSTS',
  [],
  `const BLADE_SHADOW_CHUNK:u32=${BLADE_SHADOW_CHUNK}u;
const BLADE_SHADOW_SLABS:u32=${BLADE_SHADOW_SLABS}u;
const BLADE_SHADOW_TURN:f32=${BLADE_SHADOW_TURN};
const BLADE_SHADOW_CACHED:u32=${BLADE_SHADOW_CACHED}u;`,
)

/**
 * The pose a page cleared in slice `slice` (0 the dynamic layer, 1 the static) of a map of clipmap
 * level `level` takes the blades in: none past the last level; a level the wind moves
 * (`level < windLevel`) in its dynamic layer alone, moving; a still level in its static layer, or
 * in its dynamic layer where its map is drawn uncached (`uncached`), still. TypeScript twin:
 * `bladeShadowPose`.
 *  @internal */
export const bladeShadowPoseWgsl = wgslFn(
  'bladeShadowPose',
  [],
  `fn bladeShadowPose(slice:u32,level:i32,windLevel:i32,lastLevel:i32,uncached:bool)->u32{
 if(level>lastLevel){return ${BLADE_SHADOW_NONE}u;}
 let moving=level<windLevel;
 if(slice!=0u){return select(${BLADE_SHADOW_NONE}u,${BLADE_SHADOW_STILL}u,!moving&&!uncached);}
 if(moving){return ${BLADE_SHADOW_MOVING}u;}
 return select(${BLADE_SHADOW_NONE}u,${BLADE_SHADOW_STILL}u,uncached);
}`,
)

/** The level a pixel `metres` from the clipmaps' origin reads under the resolution bias `bias`,
 *  as the maps sample (`pagedShadowSampledLevel`); -1 at no distance. TypeScript twin:
 *  `shadowLevelOf`. */
const bladeShadowLevelAtWgsl = wgslFn(
  'bladeShadowLevelAt',
  [],
  `fn bladeShadowLevelAt(metres:f32,bias:f32)->i32{
 let cm=metres*${PAGED_SHADOW_CM_PER_UNIT}.0;
 if(cm<1.0){return -1;}
 return i32(floor(log2(cm)+bias));
}`,
)

/** The last level a map of resolution bias `bias` takes the blades in and the first the wind
 *  leaves still there (-1 for none), the variety's bounds `lastLevel` and `windLevel` held to the
 *  shadow's `distance` and its wind's share under the map's own bias. TypeScript twin:
 *  `bladeShadowLevels`.
 *  @internal */
export const bladeShadowLevelsWgsl = wgslFn(
  'bladeShadowLevels',
  [bladeShadowLevelAtWgsl],
  `fn bladeShadowLevels(distance:f32,bias:f32,windLevel:i32,lastLevel:i32)->vec2i{
 let last=min(lastLevel,bladeShadowLevelAt(distance,bias));
 if(last<0){return vec2i(-1);}
 let wind=min(windLevel,min(bladeShadowLevelAt(distance*${BLADE_SHADOW_WIND_SHARE},bias)+1,last+1));
 return vec2i(last,select(-1,wind,wind>0));
}`,
)

/** The layer a page the blades are listed into is marked drawn in (the raster's marks: 0 the
 *  dynamic, 1 the static), as the maps mark a caster's: the moving pose's and every pose of a map
 *  drawn uncached — both land in the dynamic slice, the one the maps read — in the dynamic, the
 *  still pose of a cached map in the static. TypeScript twin: `bladeShadowDrawnLayer`.
 *  @internal */
export const bladeShadowDrawnLayerWgsl = wgslFn(
  'bladeShadowDrawnLayer',
  [],
  `fn bladeShadowDrawnLayer(pose:u32,uncached:bool)->u32{
 return select(1u,0u,pose==${BLADE_SHADOW_MOVING}u||uncached);
}`,
)

/** A map's view of the terrain about the eye (`bladeShadowSpaceOf`): the map's UV and depth at
 *  the eye (`base`), their change by a metre along each of the terrain's local axes (`ex`, `ey`,
 *  `ez`), and the most UV a metre of the world moves (`scale`). */
const SPACE_WGSL = wgslStruct(
  'BladeShadowSpace',
  [],
  'struct BladeShadowSpace{base:vec3f,ex:vec3f,ey:vec3f,ez:vec3f,scale:f32}',
)

/** The map's UV and depth a world vector `v` moves by, under `m` (its matrix's linear part). */
const bladeShadowMapOfWgsl = wgslFn(
  'bladeShadowMapOf',
  [],
  `fn bladeShadowMapOf(m:mat4x4f,v:vec3f)->vec3f{return m[0].xyz*v.x+m[1].xyz*v.y+m[2].xyz*v.z;}`,
)

/**
 * Whether the box `bent` (the world's `[x0, z0, x1, z1]` from the eye, between the heights `y`
 * from the eye's) casts into the page `[lo, hi]` of the map `m` whose UV at the eye is `base`: the
 * UV box of its eight corners meets the page's. Empty (`x0 > x1`), never. The processor tells the
 * static layer over that box grown by the blades' reach wherever it changes (`shadowFrame.ts`), so
 * a page that turns moving or still is drawn again in both layers. TypeScript twin:
 * `bladeShadowBent`.
 *  @internal */
export const bladeShadowBentWgsl = wgslFn(
  'bladeShadowBent',
  [bladeShadowMapOfWgsl],
  `fn bladeShadowBent(m:mat4x4f,base:vec2f,lo:vec2f,hi:vec2f,bent:vec4f,y:vec2f)->bool{
 if(bent.x>bent.z||bent.y>bent.w){return false;}
 var a=vec2f(1e30);
 var b=vec2f(-1e30);
 for(var k=0u;k<8u;k++){
  let p=vec3f(select(bent.x,bent.z,(k&1u)!=0u),select(y.x,y.y,(k&2u)!=0u),select(bent.y,bent.w,(k&4u)!=0u));
  let uv=base+bladeShadowMapOf(m,p).xy;
  a=min(a,uv);
  b=max(b,uv);
 }
 return all(a<=hi)&&all(b>=lo);
}`,
)

/**
 * The view of the map whose shifted world goes to UV by `m` (`shiftedToMapUv`, orthographic: a
 * sun's) and whose shift is `high + low`, over the terrain's local axes (`draw.axisX`…) about the
 * eye: the eye's shifted place summed high parts first, then low, as the maps sum theirs. TypeScript
 * twin: `bladeShadowSpace`.
 *  @internal */
export const bladeShadowSpaceWgsl = wgslFn(
  'bladeShadowSpace',
  [SPACE_WGSL, bladeShadowMapOfWgsl],
  `fn bladeShadowSpace(m:mat4x4f,high:vec3f,low:vec3f,eyeHigh:vec3f,eyeLow:vec3f,ax:vec3f,ay:vec3f,az:vec3f)->BladeShadowSpace{
 let eye=(eyeHigh+high)+(eyeLow+low);
 let u=length(vec3f(m[0].x,m[1].x,m[2].x));
 let v=length(vec3f(m[0].y,m[1].y,m[2].y));
 return BladeShadowSpace(bladeShadowMapOf(m,eye)+m[3].xyz,bladeShadowMapOf(m,ax),bladeShadowMapOf(m,ay),bladeShadowMapOf(m,az),max(u,v));
}`,
)

/** The terrain's local offset along x and z from the eye whose UV is `uv` at the local height
 *  offset `dy` from the eye's: the map's 2 × 2 of x and z inverted (`det` its determinant). */
const bladeShadowGroundAtWgsl = wgslFn(
  'bladeShadowGroundAt',
  [SPACE_WGSL],
  `fn bladeShadowGroundAt(s:BladeShadowSpace,det:f32,uv:vec2f,dy:f32)->vec2f{
 let r=uv-s.base.xy-s.ey.xy*dy;
 return vec2f(s.ez.y*r.x-s.ez.x*r.y,s.ex.x*r.y-s.ex.y*r.x)/det;
}`,
)

/** The determinant of the map's 2 × 2 over the ground's x and z: near 0 where the sun lies along
 *  the ground, and no strip is bounded.
 *  @internal */
export const bladeShadowDetWgsl = wgslFn(
  'bladeShadowDet',
  [SPACE_WGSL],
  `fn bladeShadowDet(s:BladeShadowSpace)->f32{return s.ex.x*s.ez.y-s.ez.x*s.ex.y;}`,
)

/**
 * The box on the ground, the terrain's local metres along x and z (`lo.xy`, `hi.zw`), of the roots
 * whose UV lies within `[lo, hi]` at a height between `y0` and `y1` (the terrain's local metres): the
 * eight points the rect's corners take at both heights, about the eye's place `eye`. TypeScript
 * twin: `bladeShadowSlab`.
 *  @internal */
export const bladeShadowSlabWgsl = wgslFn(
  'bladeShadowSlab',
  [SPACE_WGSL, bladeShadowGroundAtWgsl],
  `fn bladeShadowSlab(s:BladeShadowSpace,det:f32,lo:vec2f,hi:vec2f,y0:f32,y1:f32,eye:vec3f)->vec4f{
 var a=vec2f(1e30);
 var b=vec2f(-1e30);
 for(var k=0;k<8;k++){
  let uv=vec2f(select(lo.x,hi.x,(k&1)!=0),select(lo.y,hi.y,(k&2)!=0));
  let p=bladeShadowGroundAt(s,det,uv,select(y0,y1,(k&4)!=0)-eye.y);
  a=min(a,p);
  b=max(b,p);
 }
 return vec4f(a+eye.xz,b+eye.xz);
}`,
)

/** How far the strip under a page moves along the ground, in the terrain's local metres, for a
 *  local metre of height. */
const bladeShadowShiftWgsl = wgslFn(
  'bladeShadowShift',
  [SPACE_WGSL],
  `fn bladeShadowShift(s:BladeShadowSpace,det:f32)->f32{
 return length(vec2f(s.ez.y*s.ey.x-s.ez.x*s.ey.y,s.ex.x*s.ey.y-s.ex.y*s.ey.x)/det);
}`,
)

/** The UV of the terrain's local point `p` in the view `s` about the eye `eye`. TypeScript twin:
 *  `bladeShadowUv`. */
const bladeShadowUvWgsl = wgslFn(
  'bladeShadowUv',
  [SPACE_WGSL],
  `fn bladeShadowUv(s:BladeShadowSpace,p:vec3f,eye:vec3f)->vec2f{
 let d=p-eye;
 return s.base.xy+s.ex.xy*d.x+s.ey.xy*d.y+s.ez.xy*d.z;
}`,
)

/** Whether a root of the cell centred at `c` (the terrain's local metres, `half` a side), between
 *  the heights `y`, may lie within `[lo, hi]` of UV: its centre's UV at their middle, held to the
 *  cell and the heights' reach on the map. TypeScript twin: `bladeShadowNear`.
 *  @internal */
export const bladeShadowNearWgsl = wgslFn(
  'bladeShadowNear',
  [SPACE_WGSL, bladeShadowUvWgsl],
  `fn bladeShadowNear(s:BladeShadowSpace,c:vec2f,half:f32,y:vec2f,eye:vec3f,lo:vec2f,hi:vec2f)->bool{
 let uv=bladeShadowUv(s,vec3f(c.x,0.5*(y.x+y.y),c.y),eye);
 let e=(abs(s.ex.xy)+abs(s.ez.xy))*half+abs(s.ey.xy)*(0.5*(y.y-y.x));
 return all(uv+e>=lo)&&all(uv-e<=hi);
}`,
)

/**
 * Whether the texel centre `p` lies in the triangle `a`, `b`, `c` (x and y in texels, z the map's
 * depth), either winding, its edges in, and its depth there (`y`): `x` 1 inside, 0 out — 0 for a
 * triangle of no area. TypeScript twin: `bladeShadowCover`.
 *  @internal */
export const bladeShadowCoverWgsl = wgslFn(
  'bladeShadowCover',
  [],
  `fn bladeShadowCover(a:vec3f,b:vec3f,c:vec3f,p:vec2f)->vec2f{
 let area=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
 if(abs(area)<1e-12){return vec2f(0.0);}
 let w0=((b.x-p.x)*(c.y-p.y)-(b.y-p.y)*(c.x-p.x))/area;
 let w1=((c.x-p.x)*(a.y-p.y)-(c.y-p.y)*(a.x-p.x))/area;
 let w2=1.0-w0-w1;
 if(min(w0,min(w1,w2))<0.0){return vec2f(0.0);}
 return vec2f(1.0,w0*a.z+w1*b.z+w2*c.z);
}`,
)

/** The rows of pairs a blade `tall` texels high is cast with: the draw's own by its height in
 *  pixels (`BLADE_LOD_PIXELS`), 6, 4 then 2.
 *  @internal */
export const bladeShadowRowsWgsl = wgslFn(
  'bladeShadowRows',
  [],
  `fn bladeShadowRows(tall:f32)->u32{
 if(tall>=${BLADE_LOD_PIXELS[0]}.0){return 6u;}
 if(tall>=${BLADE_LOD_PIXELS[1]}.0){return 4u;}
 return 2u;
}`,
)

/** The way toward the sun on the ground (x and z, unit) of a light travelling along `d`; the
 *  world's x under a sun overhead, which turns no blade.
 *  @internal */
export const bladeShadowToLightWgsl = wgslFn(
  'bladeShadowToLight',
  [],
  `fn bladeShadowToLight(d:vec3f)->vec2f{
 let g=-d.xz;
 return select(vec2f(1.0,0.0),g*inverseSqrt(dot(g,g)),dot(g,g)>1e-12);
}`,
)

/**
 * The centres along the row at height `y` the triangle `a`, `b`, `c` may hold: the least and the
 * most `x` each edge's side leaves (`x` past `y` where none), the edges read as `bladeShadowCover`
 * reads them, either winding; none for a triangle of no area. A thin blade lying across a page is walked along its own texels,
 * never over the square its corners span. TypeScript twin: `bladeShadowSpan`.
 *  @internal */
export const bladeShadowSpanWgsl = wgslFn(
  'bladeShadowSpan',
  [],
  `fn bladeShadowSpan(a:vec3f,b:vec3f,c:vec3f,y:f32)->vec2f{
 let s=sign((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x));
 if(s==0.0){return vec2f(1.0,0.0);}
 var span=vec2f(-1e30,1e30);
 for(var e=0;e<3;e++){
  let p=select(select(a,c,e==1),b,e==0);
  let q=select(select(b,a,e==1),c,e==0);
  let k=-s*(q.y-p.y);
  let m=s*((q.x-p.x)*(y-p.y)+(q.y-p.y)*p.x);
  if(k>0.0){span.x=max(span.x,-m/k);}
  else if(k<0.0){span.y=min(span.y,-m/k);}
  else if(m<0.0){return vec2f(1.0,0.0);}
 }
 return span;
}`,
)

/** The triangle `a`, `b`, `c` (texels of the page, its depth) rastered over the page's texels by
 *  their centres, row by row along its span (`bladeShadowSpan`, `bladeShadowCover`), each depth
 *  joined to the pool texel of the page at `pool` in `slice` (`pagedShadowPoolAtomicMax`). */
const bladeShadowTriangleWgsl = wgslFn(
  'bladeShadowTriangle',
  [bladeShadowSpanWgsl, bladeShadowCoverWgsl, PAGED_SHADOW_RENDER_DEPTH_WGSL],
  `fn bladeShadowTriangle(a:vec3f,b:vec3f,c:vec3f,pool:vec2u,slice:u32){
 let last=f32(${PAGED_SHADOW_PAGE_TEXELS - 1});
 let y0=i32(clamp(ceil(min(a.y,min(b.y,c.y))-0.5),0.0,last+1.0));
 let y1=i32(clamp(floor(max(a.y,max(b.y,c.y))-0.5),-1.0,last));
 for(var y=y0;y<=y1;y++){
  let span=bladeShadowSpan(a,b,c,f32(y)+0.5);
  let x0=i32(clamp(ceil(span.x-0.5),0.0,last+1.0));
  let x1=i32(clamp(floor(span.y-0.5),-1.0,last));
  for(var x=x0;x<=x1;x++){
   let r=bladeShadowCover(a,b,c,vec2f(f32(x),f32(y))+0.5);
   if(r.x>0.0){pagedShadowPoolAtomicMax(pool+vec2u(u32(x),u32(y)),slice,pagedShadowRenderDepth(r.y));}
  }
 }
}`,
)

/**
 * Blade `s` cast into the page whose first texel lies at `origin` texels of its map of `texels` a
 * side (`m` its shifted world to UV, `space` its view, `toLight` the sun's way on the ground), its
 * pool page at `pool` in `slice`: posed moving — the wind at its root and the push of this image —
 * or still, under the wind's mean, no push; its strip's triangles rastered.
 */
const bladeShadowBladeWgsl = wgslFn(
  'bladeShadowBlade',
  [
    SPACE_WGSL,
    bladeShadowMapOfWgsl,
    bladeShadowRowsWgsl,
    bladeShadowTriangleWgsl,
    bladeLookWgsl,
    bladeJitterWgsl,
    bladeTiltWgsl,
    bladeCurveWgsl,
    bladeVertexAtWgsl,
    WIND_AT_WGSL,
    pushAtWgsl,
    pushBendWgsl,
  ],
  `fn bladeShadowBlade(root:vec3f,packed:u32,m:mat4x4f,space:BladeShadowSpace,toLight:vec2f,texels:f32,origin:vec2f,moving:bool,pool:vec2u,slice:u32){
 let look=bladeLook(packed);
 let u=bladeJitter(root.xz);
 let d=root-draw.eyeLocal;
 let rel=draw.axisX.xyz*d.x+draw.axisY.xyz*d.y+draw.axisZ.xyz*d.z;
 let world=draw.eyeWorld.xz+rel.xz;
 let facing=vec2f(-sin(look.yaw),cos(look.yaw));
 var windV=shade.still;
 var push=vec2f(0.0);
 if(moving){
  windV=windAt(world,wind.now);
  push=pushBend(pushAt(world),draw.trample);
 }
 let curve=bladeCurve(look.height,bladeTilt(facing,windV,push,u));
 let twist=draw.twist*3.141592653589793*select(-1.0,1.0,u>=0.5);
 let rows=bladeShadowRows(look.height*space.scale*texels);
 let at=space.base+bladeShadowMapOf(m,rel);
 let scale=vec3f(texels,texels,1.0);
 let base=at*scale-vec3f(origin,0.0);
 var a=vec3f(0.0);
 var b=vec3f(0.0);
 for(var i=0u;i<=2u*rows;i++){
  let v=bladeVertexAt(i,rows,curve,look.yaw,toLight,BLADE_SHADOW_TURN,twist,look.width);
  let p=base+bladeShadowMapOf(m,v.offset)*scale;
  if(i>=2u){bladeShadowTriangle(a,b,p,pool,slice);}
  a=b;
  b=p;
 }
}`,
)

const RESOURCES_WGSL = (cells: boolean) =>
  wgslBlock(
    `BLADE_SHADOW_RESOURCES(${cells})`,
    [ITEM_WGSL],
    cells
      ? `@group(0) @binding(${BLADE_SHADOW_BINDINGS.items}) var<storage,read> items:array<BladeShadowItem>;
@group(0) @binding(${BLADE_SHADOW_BINDINGS.counters}) var<storage,read> counters:array<u32,${BLADE_SHADOW_COUNTERS}>;`
      : `@group(0) @binding(${BLADE_SHADOW_BINDINGS.items}) var<storage,read_write> items:array<BladeShadowItem>;
@group(0) @binding(${BLADE_SHADOW_BINDINGS.counters}) var<storage,read_write> counters:array<atomic<u32>,${BLADE_SHADOW_COUNTERS}>;`,
  )

/** A map's view of the terrain about the eye, from its record `rec` (`bladeShadowSpace`). */
const bladeShadowSpaceOfWgsl = wgslFn(
  'bladeShadowSpaceOf',
  [bladeShadowSpaceWgsl],
  `fn bladeShadowSpaceOf(rec:PagedShadowProjectionRecord)->BladeShadowSpace{
 return bladeShadowSpace(rec.shiftedToMapUv,rec.originShiftHigh,rec.originShiftLow,shade.eyeHigh,shade.eyeLow,draw.axisX.xyz,draw.axisY.xyz,draw.axisZ.xyz);
}`,
)

/** What `bladeShadowList` answers of a page's box: listed whole, cut at the page's own share
 *  (`BLADE_SHADOW_CAPPED`), or stopped where the image's room ran out (`BLADE_SHADOW_FULL`).
 *  @internal */
export const BLADE_SHADOW_LISTED = 0,
  BLADE_SHADOW_CAPPED = 1,
  BLADE_SHADOW_FULL = 2

/**
 * The counter `counters[word]` moved by `cost` where it then holds `most` at most: its count before,
 * or `BLADE_SHADOW_REFUSED` where it would pass `most` — the counter then never moved, so a cost
 * refused is seen by no other thread and never refuses one the counter holds.
 */
const bladeShadowClaimWgsl = wgslFn(
  'bladeShadowClaim',
  [wgslConst('BLADE_SHADOW_REFUSED', [], 'const BLADE_SHADOW_REFUSED:u32=0xffffffffu;')],
  `fn bladeShadowClaim(word:u32,most:u32,cost:u32)->u32{
 var seen=atomicLoad(&counters[word]);
 while(seen<=most&&cost<=most-seen){
  let r=atomicCompareExchangeWeak(&counters[word],seen,seen+cost);
  if(r.exchanged){return seen;}
  seen=r.old_value;
 }
 return BLADE_SHADOW_REFUSED;
}`,
)

/**
 * The cells of the box `box` (the terrain's local metres, `y` the heights its roots lie between)
 * listed in items for the page of word `page`, map `map`, address `address` and mip `mip`, the
 * page `taken` cells and items in already: each item marks the page drawn (`mark`, its layer's
 * drawn word of the raster's marks), so the maps fold it as drawn and never skip it as still
 * empty. A page takes half the image's room and cells at most, whatever the slope of the sun and
 * the relief under it — past that its box is cut, never retried, so no page lists past the room
 * at every image —; the image's cells and items listed stop at `limit` — the room the moving pages
 * do not ask while the still ones are listed (`BLADE_SHADOW_PHASE_STILL`), the whole after, each
 * claimed only where it holds (`bladeShadowClaim`): the items' count is never past the last written,
 * and an item refused never refuses another. Answers the outcome and the page's cells and items
 * taken after.
 *  @internal */
export const bladeShadowListWgsl = wgslFn(
  'bladeShadowList',
  [ITEM_WGSL, CONSTS_WGSL, bladeShadowClaimWgsl],
  `fn bladeShadowList(page:u32,map:u32,address:u32,mip:u32,box:vec4f,y:vec2f,taken:vec2u,mark:u32,limit:vec2u)->vec3u{
 let c0=vec2i(floor(box.xy/uni.cell));
 let c1=vec2i(floor(box.zw/uni.cell));
 let n=vec2u(c1-c0)/BLADE_SHADOW_CHUNK+1u;
 let share=vec2u(shade.cells,shade.room)/2u;
 var t=taken;
 for(var j=0u;j<n.y;j++){
  for(var i=0u;i<n.x;i++){
   let lo=c0+vec2i(vec2u(i,j)*BLADE_SHADOW_CHUNK);
   let size=vec2u(min(c1-lo+1,vec2i(i32(BLADE_SHADOW_CHUNK))));
   let cells=size.x*size.y;
   if(t.x+cells>share.x||t.y+1u>share.y){return vec3u(${BLADE_SHADOW_CAPPED}u,t);}
   // Refused where the item would end past the limit, its cells given back where its slot is: the
   // next phase lists from the last item written, and the cells' dispatch reads none left unwritten.
   if(bladeShadowClaim(4u,limit.x,cells)==BLADE_SHADOW_REFUSED){return vec3u(${BLADE_SHADOW_FULL}u,t);}
   let at=bladeShadowClaim(0u,limit.y,1u);
   if(at==BLADE_SHADOW_REFUSED){
    atomicSub(&counters[4],cells);
    return vec3u(${BLADE_SHADOW_FULL}u,t);
   }
   items[at]=BladeShadowItem(page,map,address,mip,lo,size,y);
   pagedShadowRasterMarksStore(mark,1u);
   t+=vec2u(cells,1u);
  }
 }
 return vec3u(${BLADE_SHADOW_LISTED}u,t);
}`,
)

/** @internal The cells and the items the box `box` (the terrain's local metres) is listed in
 *  (`bladeShadowList`): its cells along x times along z, and its `BLADE_SHADOW_CHUNK`² blocks of
 *  them. TypeScript twin: `bladeShadowBoxCost`. */
export const bladeShadowBoxCostWgsl = wgslFn(
  'bladeShadowBoxCost',
  [CONSTS_WGSL],
  `fn bladeShadowBoxCost(box:vec4f)->vec2u{
 let c0=vec2i(floor(box.xy/uni.cell));
 let c1=vec2i(floor(box.zw/uni.cell));
 let side=vec2u(c1-c0+1);
 let n=vec2u(c1-c0)/BLADE_SHADOW_CHUNK+1u;
 return vec2u(side.x*side.y,n.x*n.y);
}`,
)

/**
 * Whether a page asking to move, recorded `record` (`BLADE_SHADOW_RECORD_*`) and costing `cost`
 * cells and items (`bladeShadowBoxCost` of its slabs), takes the moving pose at this image: one
 * whose dynamic layer the image does not clear keeps what it was recorded, its dynamic layer
 * holding what it drew last; one already moving was counted with the pages it moves with
 * (`BLADE_SHADOW_PHASE_MARK`); any other is admitted while every moving page together asks half the
 * room at most (`demand`), its cost counted then (`bladeShadowTake`: the cost `cost` claimed at
 * the demand's word `word`, held with `base` in half the room, its cells and items in one atomic
 * step — a cost refused, by its cells or its items, never moves the word, so it refuses no other
 * whatever the threads' order).
 * Every moving page is held in that half by `bladeShadowTake` — the pages recorded moving and those
 * of a map drawn uncached counted at their share at most (`bladeShadowCount`), those admitted here —
 * so the moving pages never ask past their half and the still pages keep theirs, whatever the push,
 * the wind, the density or a second sun drawn uncached; a counted page the half cannot hold lists
 * after every other, in what they leave of the room (`BLADE_SHADOW_PHASE_SPILLED`). TypeScript twin:
 * `bladeShadowAdmitted`.
 */
const bladeShadowAdmittedWgsl = wgslFn(
  'bladeShadowAdmitted',
  [bladeShadowDemandWgsl],
  `fn bladeShadowTake(word:u32,base:vec2u,cost:vec2u)->bool{
 let share=vec2u(shade.cells,shade.room)/2u;
 if(any(base>share)){return false;}
 let most=share-base;
 // Both fields claimed by one exchange, each held below its share: no carry crosses them.
 var seen=atomicLoad(&counters[word]);
 while(all(cost<=most)&&all(bladeShadowDemandOf(seen)<=most-cost)){
  let r=atomicCompareExchangeWeak(&counters[word],seen,seen+bladeShadowDemandWord(cost));
  if(r.exchanged){return true;}
  seen=r.old_value;
 }
 return false;
}
fn bladeShadowAdmitted(record:u32,cost:vec2u)->bool{
 if((record&${BLADE_SHADOW_RECORD_CLEARED}u)==0u){return (record&${BLADE_SHADOW_RECORD_MOVING}u)!=0u;}
 if((record&${BLADE_SHADOW_RECORD_MOVING}u)!=0u){return true;}
 return bladeShadowTake(${W.demand}u,vec2u(0u),cost);
}`,
)

/**
 * What each phase reads and writes of a pool page's record (`records[at]`, `BLADE_SHADOW_RECORD_*`):
 *  - `bladeShadowMarkCleared` (`BLADE_SHADOW_PHASE_MARK`, a dynamic layer cleared): the page
 *    marked; `bladeShadowCounted` (`BLADE_SHADOW_PHASE_COUNT`, then `_UNCACHED_*`): whether it is
 *    a cached page recorded moving, then whether it is of a map drawn uncached (`uncached`), which
 *    lists it in the moving phase at every image, its cost then counted with the moving pages'
 *    (`bladeShadowCount`), taken where their half holds it: the pages already moving first;
 *  - `bladeShadowDecide` (`BLADE_SHADOW_PHASE_MARK`, a static layer cleared): asking to move where
 *    its level moves (`wanted`), left to the admission; else recorded still;
 *  - `bladeShadowAsks`, then `bladeShadowSettle` (`BLADE_SHADOW_PHASE_NEAR`, `_FAR`): a page that
 *    asks to move recorded moving where admitted (`bladeShadowAdmitted`), else recorded still and
 *    counted (`demoted`);
 *  - `bladeShadowStill` (`BLADE_SHADOW_PHASE_STILL`): whether the page's static layer takes its
 *    blades in the still pose, recorded still at this image; `bladeShadowDemoted`, then
 *    `bladeShadowPromoted`: whether a page the room kept still asks to move again, its cost held in
 *    the moving pages' half beside theirs (`BLADE_SHADOW_PROMOTED`); `bladeShadowStillRoom`: the
 *    room the still pages are listed in, what the moving pages do not ask;
 *  - `bladeShadowListing` (`BLADE_SHADOW_PHASE_MOVING`, then `_SPILLED`): whether the page's
 *    dynamic layer lists in the phase — a page the moving pages' half could not hold in the last
 *    alone —, then `bladeShadowLetGo`: the record, the image's marks let go, which says whether it
 *    takes the moving pose;
 *  - `bladeShadowForget`: a static layer cleared that is none of the variety's (another light's,
 *    past its last level, a map drawn uncached) recorded still.
 * Run on the processor phase after phase by `shadowWgslRecords.test.ts`.
 *  @internal */
export const bladeShadowRecordsWgsl = wgslBlock(
  'BLADE_SHADOW_RECORD_FNS',
  [bladeShadowAdmittedWgsl],
  `fn bladeShadowMarkCleared(at:u32){atomicOr(&records[at],${BLADE_SHADOW_RECORD_CLEARED}u);}
fn bladeShadowCounted(at:u32,uncached:bool,phase:u32)->bool{
 if(phase==${BLADE_SHADOW_PHASE_COUNT}u){return !uncached&&(atomicLoad(&records[at])&${BLADE_SHADOW_RECORD_MOVING}u)!=0u;}
 // A map drawn uncached in two turns, a page first at every other image.
 return uncached&&(((at+shade.turn)&1u)==0u)==(phase==${BLADE_SHADOW_PHASE_UNCACHED_FIRST}u);
}
fn bladeShadowCount(at:u32,cost:vec2u){
 // Its share at most, as its listing cuts it; held with the others in the half, whatever the order.
 if(!bladeShadowTake(${W.demand}u,vec2u(0u),min(cost,vec2u(shade.cells,shade.room)/2u))){atomicOr(&records[at],${BLADE_SHADOW_RECORD_SPILLED}u);}
}
fn bladeShadowDecide(at:u32,wanted:bool){
 // Atomic each, the mark of the dynamic layer of the same page, the same phase, kept; a page asking
 // to move keeps whether it moves, counted then with the pages it moves with.
 atomicAnd(&records[at],select(${BLADE_SHADOW_RECORD_CLEARED}u,${BLADE_SHADOW_RECORD_CLEARED}u|${BLADE_SHADOW_RECORD_MOVING}u,wanted));
 atomicOr(&records[at],select(${BLADE_SHADOW_RECORD_STILL}u,${BLADE_SHADOW_RECORD_PENDING}u,wanted));
}
fn bladeShadowAsks(at:u32)->bool{return (atomicLoad(&records[at])&${BLADE_SHADOW_RECORD_PENDING}u)!=0u;}
fn bladeShadowSettle(at:u32,cost:vec2u){
 let asked=atomicLoad(&records[at]);
 let kept=asked&(${BLADE_SHADOW_RECORD_CLEARED}u|${BLADE_SHADOW_RECORD_SPILLED}u);
 if(bladeShadowAdmitted(asked,cost)){
  atomicStore(&records[at],kept|${BLADE_SHADOW_RECORD_MOVING}u);
  return;
 }
 atomicStore(&records[at],kept|${BLADE_SHADOW_RECORD_STILL}u|${BLADE_SHADOW_RECORD_DEMOTED}u);
 atomicAdd(&counters[${W.demoted}u],1u);
}
fn bladeShadowAsked()->vec2u{return bladeShadowDemandOf(atomicLoad(&counters[${W.demand}u]));}
fn bladeShadowDemoted(at:u32)->bool{return (atomicLoad(&records[at])&${BLADE_SHADOW_RECORD_DEMOTED}u)!=0u;}
fn bladeShadowPromoted(at:u32,cost:vec2u)->bool{
 // Counted apart from the moving pages' demand, which stands from the admission on: the still pages
 // listed in the same phase read their room from it, whatever the threads' order.
 if((atomicLoad(&records[at])&${BLADE_SHADOW_RECORD_CLEARED}u)==0u){return false;}
 if(!bladeShadowTake(${BLADE_SHADOW_PROMOTED}u,bladeShadowAsked(),cost)){return false;}
 atomicAnd(&records[at],~${BLADE_SHADOW_RECORD_DEMOTED}u);
 return true;
}
fn bladeShadowStillRoom()->vec2u{
 // The moving pages' demand, which no thread of the phase moves: the promotions count apart.
 let room=vec2u(shade.cells,shade.room);
 return room-min(bladeShadowAsked(),room);
}
fn bladeShadowListing(at:u32,phase:u32)->bool{
 return ((atomicLoad(&records[at])&${BLADE_SHADOW_RECORD_SPILLED}u)!=0u)==(phase==${BLADE_SHADOW_PHASE_SPILLED}u);
}
fn bladeShadowStill(at:u32)->bool{return (atomicAnd(&records[at],~${BLADE_SHADOW_RECORD_STILL}u)&${BLADE_SHADOW_RECORD_STILL}u)!=0u;}
fn bladeShadowLetGo(at:u32)->u32{return atomicAnd(&records[at],~(${BLADE_SHADOW_RECORD_CLEARED}u|${BLADE_SHADOW_RECORD_SPILLED}u));}
fn bladeShadowForget(at:u32){atomicAnd(&records[at],${BLADE_SHADOW_RECORD_CLEARED}u);}`,
)

/** The pages' records (`BLADE_SHADOW_RECORD_*`), a word a pool page: the pages' pass's alone. */
const RECORDS_WGSL = wgslBlock(
  'BLADE_SHADOW_RECORDS',
  [],
  `@group(0) @binding(${BLADE_SHADOW_BINDINGS.records}) var<storage,read_write> records:array<atomic<u32>>;`,
)

/** The workgroups of the pages' phases (`bladeShadowPagesArgs`) over the `listed` pages an image
 *  clears of a pool of `pool`, two words a pool page at most: a thread each, in rows
 *  (`groupGrid`), none where it clears none — every thread a dispatch over the whole list
 *  (`2 * pool` threads) would run below `listed`, the same ranks (`flatIndex`).
 *  @internal */
export const bladeShadowPagesGroupsWgsl = wgslFn(
  'bladeShadowPagesGroups',
  [GROUP_GRID_WGSL, WORKGROUP_THREADS_WGSL],
  `fn bladeShadowPagesGroups(listed:u32,pool:u32)->vec2u{
 return groupGrid(ceilDiv(min(listed,2u*pool),WORKGROUP_THREADS));
}`,
)

/**
 * THE PAGES' PASS (`bladeShadowPages`, above), its phases' dispatch (`bladeShadowPagesArgs`, a
 * thread a page the image clears, written in group 1 apart from what the phases bind) and the
 * cells' dispatch (`bladeShadowArgs`). The
 * override `BLADE_SHADOW_PHASE` picks what a dispatch does (`BLADE_SHADOW_PHASE_MARK`…): the
 * dynamic layers are marked first and listed last, the static ones decided first and admitted
 * between. `bladeShadowWalk` goes over a page's slabs, counting their cost or listing them;
 * `bladeShadowListed` tells the counters and the maps what a listing answered.
 */
export const BLADE_SHADOW_PAGES_WGSL = wgslProgram(
  `override BLADE_SHADOW_PHASE:u32=0u;
fn bladeShadowWalk(space:BladeShadowSpace,det:f32,lo:vec2f,hi:vec2f,page:vec4u,mark:u32,list:bool,limit:vec2u)->vec3u{
 let eye=draw.eyeLocal;
 let g0=uni.ground.x;
 let g1=uni.ground.y;
 let level=bladeShadowSlab(space,det,lo,hi,g0,g0,eye);
 let width=max(min(level.z-level.x,level.w-level.y),uni.cell);
 let slabs=clamp(u32(ceil((g1-g0)*bladeShadowShift(space,det)/width)),1u,BLADE_SHADOW_SLABS);
 let step=(g1-g0)/f32(slabs);
 let extent=vec4f(0.0,0.0,groundBlock.quad.yz);
 var taken=vec2u(0u);
 for(var k=0u;k<slabs;k++){
  var y=vec2f(g0+step*f32(k),select(g0+step*f32(k+1u),g1,k+1u==slabs));
  var box=bladeShadowSlab(space,det,lo,hi,y.x,y.y,eye);
  box=vec4f(max(box.xy,extent.xy),min(box.zw,extent.zw));
  if(any(box.xy>box.zw)){continue;}
  let g=bladeTileGround(box.xy,box.zw);
  if(g.x<=uni.allowed.x){continue;}
  y=vec2f(max(y.x,g.y),min(y.y,g.z));
  if(y.x>y.y){continue;}
  box=bladeShadowSlab(space,det,lo,hi,y.x,y.y,eye);
  box=vec4f(max(box.xy,extent.xy),min(box.zw,extent.zw));
  if(any(box.xy>box.zw)){continue;}
  if(!list){
   taken+=bladeShadowBoxCost(box);
   continue;
  }
  let listed=bladeShadowList(page.x,page.y,page.z,page.w,box,y,taken,mark,limit);
  taken=listed.yz;
  if(listed.x!=${BLADE_SHADOW_LISTED}u){return vec3u(listed.x,taken);}
 }
 return vec3u(${BLADE_SHADOW_LISTED}u,taken);
}
fn bladeShadowListed(outcome:u32,poolIndex:u32,slice:u32,pages:u32,moving:bool){
 if(outcome==${BLADE_SHADOW_FULL}u){
  // No room left at this image: the page is drawn again, whole, at the next.
  atomicAdd(&counters[select(${W.stillFull}u,${W.movingFull}u,moving)],1u);
  pagedShadowRasterMarksStore(poolIndex+(2u+slice)*pages,1u);
 }
 if(outcome==${BLADE_SHADOW_CAPPED}u){atomicAdd(&counters[${W.capped}u],1u);}
}
@compute @workgroup_size(WORKGROUP_THREADS) fn bladeShadowPages(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let i=flatIndex(id,n,WORKGROUP_THREADS);
 if(i>=pagedShadowClearArgsLoad(1u)){return;}
 let pages=pagedShadow.poolPages;
 let entry=pagedShadowPagesToClearLoad(i);
 let slice=select(0u,1u,entry>=pages);
 let poolIndex=entry-slice*pages;
 // The dynamic layers are marked first and listed last; the static ones decided, admitted, listed.
 let dynamic=slice==0u;
 let both=BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_MARK}u||BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_STILL}u;
 let uncachedCount=BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_UNCACHED_FIRST}u||BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_UNCACHED_LAST}u;
 let counting=BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_COUNT}u||uncachedCount;
 let listing=BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_MOVING}u||BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_SPILLED}u;
 if(!both&&dynamic!=(counting||listing)){return;}
 if(BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_STILL}u&&!dynamic&&!bladeShadowStill(poolIndex)){return;}
 var letGo=0u;
 if(listing){
  // A page the moving pages' half could not hold lists in the last phase alone, once the pages it
  // held are listed: its limit never read against a count they are filling.
  if(!bladeShadowListing(poolIndex,BLADE_SHADOW_PHASE)){return;}
  letGo=bladeShadowLetGo(poolIndex);
 }
 let recordedMoving=(letGo&${BLADE_SHADOW_RECORD_MOVING}u)!=0u;
 // A static layer decided anew holds the variety's blades unless it is recorded moving below.
 let deciding=BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_MARK}u&&!dynamic;
 let info=pagedShadowPoolPageInfo[poolIndex];
 let rec=pagedShadowProjectionData[info.mapId];
 let uncached=(shade.flags&BLADE_SHADOW_CACHED)==0u||(info.flags&PAGED_SHADOW_META_VIEW_UNCACHED)!=0u||(rec.flags&PAGED_SHADOW_MAP_UNCACHED)!=0u;
 // A counting phase walks only the pages it counts.
 if(counting&&!bladeShadowCounted(poolIndex,uncached,BLADE_SHADOW_PHASE)){return;}
 let levels=bladeShadowLevels(shade.distance,rec.levelBias,shade.windLevel,shade.lastLevel);
 let space=bladeShadowSpaceOf(rec);
 let det=bladeShadowDet(space);
 let ours=rec.lightKind==LIGHT_KIND_DIRECTIONAL&&(rec.flags&(PAGED_SHADOW_MAP_DISTANT|PAGED_SHADOW_MAP_FIRST_PERSON))==0u&&rec.mapLevel<=levels.x&&abs(det)>=1e-12;
 // A map drawn uncached takes the blades in its dynamic layer alone, at each image, counted with
 // the moving pages after those already moving.
 let uncachedPhase=listing||uncachedCount;
 if(!ours||(uncached&&!uncachedPhase)){
  if(deciding){bladeShadowForget(poolIndex);}
  return;
 }
 let texels=f32(PAGED_SHADOW_LEVEL0_TEXELS>>info.mipLevel);
 let grow=vec2f(shade.reach*space.scale);
 let lo=vec2f(info.pageAddress*PAGED_SHADOW_PAGE_TEXELS)/texels-grow;
 let hi=vec2f((info.pageAddress+1u)*PAGED_SHADOW_PAGE_TEXELS)/texels+grow;
 // The levels the push moves, where the box of the blades it bends casts into the page alone.
 var moving=levels.y;
 let push=bladeShadowLevels(shade.distance,rec.levelBias,shade.pushLevel,shade.lastLevel).y;
 if(rec.mapLevel<push&&push>moving&&bladeShadowBent(rec.shiftedToMapUv,space.base.xy,lo,hi,shade.bent,shade.bentY)){moving=push;}
 let page=vec4u(poolIndex|(slice<<30u),info.mapId,info.pageAddress.x|(info.pageAddress.y<<16u),info.mipLevel);
 let room=vec2u(shade.cells,shade.room);
 if(listing){
  var pose=${BLADE_SHADOW_MOVING}u;
  if(uncached){pose=bladeShadowPose(0u,rec.mapLevel,moving,levels.x,true);}
  else if(!recordedMoving){return;}
  let isMoving=pose==${BLADE_SHADOW_MOVING}u;
  if(isMoving){atomicAdd(&counters[${W.moving}u],1u);}
  let word=vec4u(page.x|select(0u,1u<<31u,isMoving),page.yzw);
  let mark=poolIndex+bladeShadowDrawnLayer(pose,uncached)*pages;
  bladeShadowListed(bladeShadowWalk(space,det,lo,hi,word,mark,true,room).x,poolIndex,slice,pages,isMoving);
  return;
 }
 // The still pose, in the static layer: the room the moving pages do not ask, theirs listed last.
 if(BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_STILL}u){
  if(dynamic){
   // A page kept still whose level moves, where the moving pages' half now holds it: its static
   // layer drawn again at the next image, to be admitted there.
   if(rec.mapLevel<moving&&bladeShadowDemoted(poolIndex)&&bladeShadowPromoted(poolIndex,bladeShadowWalk(space,det,lo,hi,page,0u,false,room).yz)){
    pagedShadowRasterMarksStore(poolIndex+3u*pages,1u);
   }
   return;
  }
  let mark=poolIndex+bladeShadowDrawnLayer(${BLADE_SHADOW_STILL}u,false)*pages;
  bladeShadowListed(bladeShadowWalk(space,det,lo,hi,page,mark,true,bladeShadowStillRoom()).x,poolIndex,slice,pages,false);
  return;
 }
 if(counting){
  bladeShadowCount(poolIndex,bladeShadowWalk(space,det,lo,hi,page,0u,false,room).yz);
  return;
 }
 if(BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_MARK}u){
  if(dynamic){
   bladeShadowMarkCleared(poolIndex);
   return;
  }
  bladeShadowDecide(poolIndex,rec.mapLevel<moving);
  return;
 }
 // The admission: the pages the blades bend or the wind sways first, those of the push's box after.
 if(!bladeShadowAsks(poolIndex)){return;}
 let near=rec.mapLevel<levels.y||bladeShadowBent(rec.shiftedToMapUv,space.base.xy,lo,hi,shade.near,shade.bentY);
 if(near!=(BLADE_SHADOW_PHASE==${BLADE_SHADOW_PHASE_NEAR}u)){return;}
 // No room for it among the moving pages: kept still, its blades listed in the static layer next.
 bladeShadowSettle(poolIndex,bladeShadowWalk(space,det,lo,hi,page,0u,false,room).yz);
}
@group(${BLADE_SHADOW_PUSH_GROUP}) @binding(0) var<storage,read_write> pagesArgs:array<u32,3>;
@compute @workgroup_size(1) fn bladeShadowPagesArgs(){
 let g=bladeShadowPagesGroups(pagedShadowClearArgsLoad(1u),pagedShadow.poolPages);
 pagesArgs[0]=g.x;
 pagesArgs[1]=g.y;
 pagesArgs[2]=1u;
}
@compute @workgroup_size(1) fn bladeShadowArgs(){
 let g=groupGrid(min(atomicLoad(&counters[0]),shade.room));
 writeIndirectArgs(0u,g.x,g.y,1u);
}`,
  [
    UNIFORMS_WGSL,
    groundClipmapBindings(0, BLADE_SHADOW_BINDINGS.ground),
    groundRangesBinding(0, BLADE_SHADOW_BINDINGS.ranges),
    RESOURCES_WGSL(false),
    pagedShadowBindingsWgsl(
      BLADE_SHADOW_MAPS_GROUP,
      BLADE_SHADOW_PAGES_SPECS,
      PAGED_SHADOW_FORWARD_LAYOUT,
    ),
    PAGED_SHADOW_CONSTANTS_WGSL,
    CONSTS_WGSL,
    FLAT_INDEX_WGSL,
    WORKGROUP_THREADS_WGSL,
    GROUP_GRID_WGSL,
    indirectArgsWgsl('counters', { base: '1u', atomic: true }),
    RECORDS_WGSL,
    bladeShadowRecordsWgsl,
    bladeShadowPoseWgsl,
    bladeShadowLevelsWgsl,
    bladeShadowDrawnLayerWgsl,
    bladeShadowSpaceOfWgsl,
    bladeShadowDetWgsl,
    bladeShadowBentWgsl,
    bladeShadowSlabWgsl,
    bladeShadowShiftWgsl,
    bladeTileGroundWgsl,
    bladeShadowBoxCostWgsl,
    bladeShadowListWgsl,
    bladeShadowPagesGroupsWgsl,
  ],
)

/**
 * THE CELLS' PASS (`bladeShadowCells`, above): a workgroup an item listed, dispatched from the
 * counters' arguments (words 1 to 3).
 */
export const BLADE_SHADOW_CELLS_WGSL = wgslProgram(
  `@compute @workgroup_size(WORKGROUP_THREADS) fn bladeShadowCells(@builtin(workgroup_id) block:vec3u,@builtin(num_workgroups) blocks:vec3u,@builtin(local_invocation_index) lane:u32){
 let at=flatIndex(block,blocks,1u);
 if(at>=min(counters[0],shade.room)){return;}
 let item=items[at];
 let rec=pagedShadowProjectionData[item.map];
 let space=bladeShadowSpaceOf(rec);
 let texels=f32(PAGED_SHADOW_LEVEL0_TEXELS>>item.mip);
 let address=vec2u(item.address&0xffffu,item.address>>16u);
 let origin=vec2f(address*PAGED_SHADOW_PAGE_TEXELS);
 let grow=vec2f(shade.reach*space.scale);
 let lo=origin/texels-grow;
 let hi=(origin+f32(PAGED_SHADOW_PAGE_TEXELS))/texels+grow;
 let poolIndex=item.page&0x3fffffffu;
 let slice=(item.page>>30u)&1u;
 let moving=(item.page>>31u)!=0u;
 let pool=pagedShadowPoolPageOf(poolIndex)*PAGED_SHADOW_PAGE_TEXELS;
 let toLight=bladeShadowToLight(rec.lightDirection);
 let eye=draw.eyeLocal;
 let count=item.size.x*item.size.y;
 for(var j=lane;j<count;j+=WORKGROUP_THREADS){
  let c=item.lo+vec2i(vec2u(j%item.size.x,j/item.size.x));
  if(!bladeShadowNear(space,(vec2f(c)+0.5)*uni.cell,0.5*uni.cell,item.y,eye,lo,hi)){continue;}
  let s=bladeSeed(c,0u);
  if(!s.kept||bladeCleared(s)){continue;}
  let uv=bladeShadowUv(space,s.root,eye);
  if(any(uv<lo)||any(uv>hi)){continue;}
  bladeShadowBlade(s.root,s.packed,rec.shiftedToMapUv,space,toLight,texels,origin,moving,pool,slice);
 }
}`,
  [
    UNIFORMS_WGSL,
    groundClipmapBindings(0, BLADE_SHADOW_BINDINGS.ground),
    undersideBindings(0, BLADE_SHADOW_BINDINGS.underside),
    pushFieldBindings(BLADE_SHADOW_PUSH_GROUP),
    RESOURCES_WGSL(true),
    pagedShadowBindingsWgsl(
      BLADE_SHADOW_MAPS_GROUP,
      BLADE_SHADOW_CELLS_SPECS,
      PAGED_SHADOW_FORWARD_LAYOUT,
    ),
    PAGED_SHADOW_CONSTANTS_WGSL,
    PAGED_SHADOW_PAGE_ADDRESS_WGSL,
    CONSTS_WGSL,
    FLAT_INDEX_WGSL,
    WORKGROUP_THREADS_WGSL,
    bladeShadowSpaceOfWgsl,
    bladeShadowUvWgsl,
    bladeShadowNearWgsl,
    bladeShadowToLightWgsl,
    bladeSeedWgsl,
    bladeClearedWgsl,
    bladeShadowBladeWgsl,
  ],
)
