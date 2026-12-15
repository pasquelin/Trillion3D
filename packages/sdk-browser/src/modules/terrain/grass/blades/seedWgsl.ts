import { wgslBlock, wgslFn, wgslStruct } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { rand4dPcg32 } from '../../../../../../math/src/wgsl/sampling.ts'
import { ndcToPixel } from '../../../../../../math/src/wgsl/projection.ts'
import { boxBehindPlane } from '../../../../../../math/src/wgsl/geometry.ts'
import { fieldLayout } from '../../../../gpu/core/fieldLayout.ts'
import {
  FLAT_INDEX_WGSL,
  GROUP_GRID_WGSL,
  indirectArgsWgsl,
  WORKGROUP_THREADS_WGSL,
} from '../../../../gpu/dispatch/grid.ts'
import { HIZ_HIDDEN_WGSL } from '../../../../visibility/hiz/gpu/rectWgsl.ts'
import { hizDepthWgsl } from '../../../../visibility/hiz/gpu/pyramidTexture.ts'
import {
  GROUND_CLIPMAP_LEVELS,
  GROUND_CLIPMAP_SIDE,
  groundAtWgsl,
  groundBlockMaxWgsl,
  groundBlockRangeWgsl,
  groundClipmapBindings,
  groundRangesBinding,
} from './groundClipmapWgsl.ts'
import {
  bladeUnderObjectWgsl,
  undersideBindings,
  undersideTileClearsWgsl,
} from './undersideWgsl.ts'

/**
 * THE BLADES SOWN ON THE GPU, with no memory: every blade a world-anchored lattice holds is found
 * again from its cell alone at each image, so the work is the same at a still eye and a fast one
 * and nothing is kept between images (`seed.ts` is the TypeScript twin, step for step).
 *
 * The lattice: level 0's cells are `cell` metres a side (`10 / √density`, one blade a cell where
 * the layer weighs 1), the terrain's local metres; a cell of level `k` is `2^k` of them a side and
 * carries the blade of one of its four children, chosen by its hash (`bladeChild`), down to a
 * level-0 cell (`bladeCell`) whose blade stands at a hashed point of it. So the blades of level `k`
 * are a subset of those of level `k − 1`, at the same places: no blade ever moves between levels.
 *
 * The rings: the cells a frame evaluates are the leaves of a quadtree about the eye — a cell of
 * level `k` is opened into its children while its centre lies nearer than `d0 · 2^(k−1)`, its parent
 * opened (`bladeLeaf`); distances count the eye's height over the ground (`lift`). Each ring holds
 * about the same number of cells, `(3π/4)(d0/cell)²`, whatever the eye's place or speed.
 *
 * The thinning: past `d0 / 2`, a blade of a level-`k` leaf is kept while `log2(d / d0) + 1 − k`
 * stays under its own hash, unless its level-`(k + 1)` parent carries it too (`bladeThinKeeps`):
 * the density falls smoothly, by about four from ring to ring, the same blades always taken first;
 * past `start` they thin out to none at `end`, again by their own hash (`bladeCullKeeps`). A blade's
 * height and width never move with the distance nor the quality; only its colour joins the
 * ground's, past `start` (`bladeTint`). A blade thinner than a pixel is drawn a pixel wide and kept
 * with the chance of its width in pixels, so its expected coverage is its own (`bladeRange`).
 */

/** Cells a side of a tile, the first pass's unit (`bladeTiles`) and the second's workgroup. */
export const BLADE_TILE = 16
/** Rings at most: level `k` up to `BLADE_MAX_RINGS − 1`. */
export const BLADE_MAX_RINGS = 16
/** The vertices of a blade of each level of detail, nearest first: the three draws' counts. */
export const BLADE_LOD_VERTICES = [13, 9, 5] as const
/** The height in pixels from which a blade is drawn with 13 vertices, then with 9; 5 below. */
export const BLADE_LOD_PIXELS = [32, 10] as const
/** The narrowest a blade is drawn, in pixels: a thinner one is widened to it and kept with the
 *  chance of its width over it. */
export const BLADE_MIN_PIXELS = 1
/** Metres across the patches of dryness (`drynessVariation`). */
export const BLADE_DRY_PATCH = 9
/** How far apart a blade's root and the ground drawn at its pixel may lie, as a share of their
 *  depth, for the root to take the ground's colour (`bladeTint`). */
export const BLADE_TINT_DEPTH = 0.02
/** The flags of `BladeSeedUni.flags`: the depth pyramid is this image's; the variety has a height
 *  layer; the ground's colour is drawn and may be read; the objects' undersides are bound and clear
 *  the blades under them (`bladeCleared`). */
export const BLADE_PYRAMID = 1,
  BLADE_HEIGHT_LAYER = 2,
  BLADE_ALBEDO = 4,
  BLADE_UNDERSIDE = 8

/** The salts of a cell's hashes beyond the levels' (`bladeChild`, from 1): a blade's place and
 *  thinning, its look, its shape, a clump's point and look, the swells of height and the dryness. */
export const BLADE_SALT = {
  place: -1,
  look: -2,
  shape: -3,
  clump: -4,
  clumpLook: -5,
  swell: -6,
  dry: -7,
} as const

/** No range: the blade is not drawn. */
export const BLADE_NONE = 3

/**
 * The seeding's uniform, one for a variety and a view, written whole at each image
 * (`writeBladeSeed`, `seed.ts`): the terrain's local metres relative to the eye to clip space
 * (`localToClip`) and the frustum's planes there, inward and unit; the eye in the terrain's local
 * metres and its height over the ground (`lift`); the view's forward, its focal length in pixels at a
 * unit depth (`focal`) and its near plane; the blades' root colour, heights and widths; the
 * terrain's lowest and highest ground; the layer weights a blade grows at; the lattice's cell, the
 * first ring's radius `d0`, the thinning's `start` and `end`; the density scale; the clumps' size
 * and share; the height swells' size and share; the dryness and its variation; the variety's seed;
 * the viewport (`width`, `height`, as `hizClipRect` reads them); the rings and their tiles a side;
 * the flags (`BLADE_PYRAMID`…); the ranges' bases then their end (`ranges`: range `r` from
 * `ranges[r]` to `ranges[r + 1]`);
 * each ring's first cell, its tiles' origin.
 */
export const BLADE_SEED = fieldLayout('BladeSeedUni', [
  ['localToClip', 'mat4x4f'],
  ['planes', 'array<vec4f,6>'],
  ['eye', 'vec3f'],
  ['lift', 'f32'],
  ['forward', 'vec3f'],
  ['focal', 'f32'],
  ['rootColor', 'vec3f'],
  ['near', 'f32'],
  ['bladeHeight', 'vec2f'],
  ['bladeWidth', 'vec2f'],
  ['ground', 'vec2f'],
  ['allowed', 'vec2f'],
  ['cell', 'f32'],
  ['d0', 'f32'],
  ['start', 'f32'],
  ['end', 'f32'],
  ['densityScale', 'f32'],
  ['clumpSize', 'f32'],
  ['clumping', 'f32'],
  ['variationScale', 'f32'],
  ['variationAmount', 'f32'],
  ['dryness', 'f32'],
  ['drynessVariation', 'f32'],
  ['seed', 'i32'],
  ['width', 'u32'],
  ['height', 'u32'],
  ['rings', 'u32'],
  ['tileSide', 'u32'],
  ['flags', 'u32'],
  ['ranges', 'vec4u'],
  ['ringOrigin', { wgsl: `array<vec4i,${BLADE_MAX_RINGS}>`, words: 4 * BLADE_MAX_RINGS, align: 4 }],
] as const)

/**
 * A drawn blade, 16 bytes (`BLADE_RECORD_BYTES`): its root in the terrain's local metres, x and z —
 * its height is the ground's there (`groundAt`) —; `packed`, its height (bits 0–7, a share of the
 * variety's tallest), its facing (8–15, a turn in 256ths), its width (16–19, from the narrowest to
 * the widest in fifteenths), its dryness (20–23, in fifteenths) and its tone (24–31, the share of
 * its colour variation); `tint`, the ground's colour under it, square-root encoded, red, green and
 * blue a byte each, and in the top byte how far its colour has joined the ground's.
 */
const BLADE_RECORD = fieldLayout('BladeRecord', [
  ['rootXZ', 'vec2f'],
  ['packed', 'u32'],
  ['tint', 'u32'],
] as const)
/** The record as the raster reads it too (`bladeWgsl.ts`). */
export const BLADE_RECORD_WGSL = wgslStruct(BLADE_RECORD.name, [], BLADE_RECORD.wgsl)
export const BLADE_RECORD_BYTES = 4 * BLADE_RECORD.words

const SEED_STRUCT_WGSL = wgslStruct(BLADE_SEED.name, [], BLADE_SEED.wgsl)

/** The uniform as the seeding's functions name it, `uni`, at binding `binding` of group 0. */
const seedUniform = (binding: number) =>
  wgslBlock(
    `BLADE_SEED_UNIFORM(${binding})`,
    [SEED_STRUCT_WGSL],
    `@group(0) @binding(${binding}) var<uniform> uni:BladeSeedUni;`,
  )

/** The bindings of the seeding's passes (`bladeSeedLayoutEntries`, `seedPass.ts`), group 0. */
export const BLADE_SEED_BINDINGS = {
  uni: 0,
  ground: 1,
  hiz: 4,
  albedo: 7,
  tiles: 8,
  counters: 9,
  records: 10,
  ranges: 11,
  underside: 12,
} as const

/** The counters (`counters`): the tiles listed, then the blades of each range placed — its own and
 *  the surplus the nearer range passed it (`bladePlace`), past its room too: the draws take the room
 *  alone (`bladeDrawArgs`). */
export const BLADE_COUNTERS = 4

/** No record: a blade the farthest range has no room left for (`bladePlace`). */
export const BLADE_NO_RECORD = 0xffffffff

/** Words of the arguments buffer: the second pass's dispatch (three), then the three draws' (four
 *  each: vertices, instances, first vertex, first instance — always 0). */
export const BLADE_ARGS_WORDS = 3 + 4 * 3
/** Where range `r`'s draw arguments start in the arguments buffer, in bytes: past the dispatch's
 *  three words, four words a draw. */
export const bladeDrawArgsOffset = (r: number) => 4 * (3 + 4 * r)

/** A cell's four hashed words, its salt — its level, or a `BLADE_SALT` — and the variety's seed
 *  mixed in. */
const bladeHashWgsl = wgslFn(
  'bladeHash',
  [rand4dPcg32],
  `fn bladeHash(c:vec2i,salt:i32)->vec4u{return rand4dPcg32(vec4i(c.x,c.y,salt,uni.seed));}`,
)

/** A hashed word as a share from 0 to 1: its top 24 bits, exact in `f32`; the raster's own hash
 *  reads it too (`bladeJitter`). */
export const bladeUnitWgsl = wgslFn(
  'bladeUnit',
  [],
  `fn bladeUnit(w:u32)->f32{return f32(w>>8u)*(1.0/16777216.0);}`,
)

/** The rings' measures: a cell's centre, the distance of a point of the ground from the eye — its
 *  height over the ground counted (`lift`) —, ring `k`'s outer radius `d0 · 2^k`. */
const RING_WGSL = wgslBlock(
  'BLADE_RING_WGSL',
  [],
  `fn ringCentre(c:vec2i,k:u32)->vec2f{return (vec2f(c)+0.5)*(uni.cell*exp2(f32(k)));}
fn ringDistance(p:vec2f)->f32{let d=p-uni.eye.xz;return sqrt(dot(d,d)+uni.lift*uni.lift);}
fn ringRadius(k:u32)->f32{return uni.d0*exp2(f32(k));}`,
)

/** Whether cell `c` of level `k` is a leaf of the rings' quadtree: not opened — its centre no nearer
 *  than ring `k − 1`'s radius, or of level 0 —, its parent and every ancestor up to the level past
 *  the last ring opened. TypeScript twin: `bladeLeaf`. */
export const bladeLeafWgsl = wgslFn(
  'bladeLeaf',
  [RING_WGSL],
  `fn bladeLeaf(c:vec2i,k:u32)->bool{
 if(k>0u&&ringDistance(ringCentre(c,k))<ringRadius(k-1u)){return false;}
 var a=c;
 for(var m=k+1u;m<=uni.rings;m++){
  a=a>>vec2u(1u);
  if(ringDistance(ringCentre(a,m))>=ringRadius(m-1u)){return false;}
 }
 return true;
}`,
)

/** The child — x and z, 0 or 1 — whose blade cell `c` of level `k` carries, by its hash. */
const bladeChildWgsl = wgslFn(
  'bladeChild',
  [bladeHashWgsl],
  `fn bladeChild(c:vec2i,k:u32)->vec2i{let h=bladeHash(c,i32(k)).x;return vec2i(i32(h>>31u),i32((h>>30u)&1u));}`,
)

/** The level-0 cell whose blade cell `c` of level `k` carries: the chosen child, level by level. */
const bladeCellWgsl = wgslFn(
  'bladeCell',
  [bladeChildWgsl],
  `fn bladeCell(c:vec2i,k:u32)->vec2i{
 var b=c;
 for(var m=k;m>0u;m--){b=b*2+bladeChild(b,m);}
 return b;
}`,
)

/** Whether cell `c` of level `k`'s parent carries its blade too: the blade is one of level `k + 1`. */
const bladeCarriedWgsl = wgslFn(
  'bladeCarried',
  [bladeChildWgsl],
  `fn bladeCarried(c:vec2i,k:u32)->bool{return all(bladeChild(c>>vec2u(1u),k+1u)==(c&vec2i(1)));}`,
)

/** Whether a blade of a level-`k` leaf at distance `d` is kept by the rings' thinning: its parent
 *  carries it, or its share `u` is no less than how far the thinning went into the level
 *  (`log2(d / d0) + 1 − k`, held from 0 to 1). */
const bladeThinKeepsWgsl = wgslFn(
  'bladeThinKeeps',
  [],
  `fn bladeThinKeeps(d:f32,k:u32,carried:bool,u:f32)->bool{
 let t=clamp(log2(d/uni.d0)+1.0,f32(k),f32(k)+1.0);
 return carried||u>=t-f32(k);
}`,
)

/** How far a blade at distance `d` has thinned out and joined the ground's colour: 0 before
 *  `start`, 1 at `end` and past, smooth between; a step at `end` where `start` is not before it. */
const bladeFadeWgsl = wgslFn(
  'bladeFade',
  [],
  `fn bladeFade(d:f32)->f32{
 if(d>=uni.end){return 1.0;}
 if(uni.start>=uni.end){return 0.0;}
 return smoothstep(uni.start,uni.end,d);
}`,
)

/** Whether a blade at distance `d` of share `u` is kept by the thinning to `end`: its share under
 *  what is left (`1 − bladeFade`); none at `end` or past. */
const bladeCullKeepsWgsl = wgslFn(
  'bladeCullKeeps',
  [bladeFadeWgsl],
  `fn bladeCullKeeps(d:f32,u:f32)->bool{return d<uni.end&&u<1.0-bladeFade(d);}`,
)

/** A value noise of the variety from 0 to 1 at `p`, in its cells, its salt `salt`: the four
 *  corners' hashed shares blended by the quintic fade. */
const bladeNoiseWgsl = wgslFn(
  'bladeNoise',
  [bladeHashWgsl, bladeUnitWgsl],
  `fn bladeNoise(p:vec2f,salt:i32)->f32{
 let i=vec2i(floor(p));
 let f=p-floor(p);
 let u=f*f*f*(f*(f*6.0-15.0)+10.0);
 let a=bladeUnit(bladeHash(i,salt).x);
 let b=bladeUnit(bladeHash(i+vec2i(1,0),salt).x);
 let d=bladeUnit(bladeHash(i+vec2i(0,1),salt).x);
 let e=bladeUnit(bladeHash(i+vec2i(1,1),salt).x);
 return mix(mix(a,b,u.x),mix(d,e,u.x),u.y);
}`,
)

/** The clump a point `p` lies in: the cell of `clumpSize` metres whose hashed point is the nearest
 *  of the nine about `p`'s (a Voronoi cell anchored on the world). */
const bladeClumpWgsl = wgslFn(
  'bladeClump',
  [bladeHashWgsl, bladeUnitWgsl],
  `fn bladeClump(p:vec2f)->vec2i{
 let q=p/uni.clumpSize;
 let i=vec2i(floor(q));
 var best=i;
 var near=1e30;
 for(var y=-1;y<=1;y++){
  for(var x=-1;x<=1;x++){
   let n=i+vec2i(x,y);
   let w=bladeHash(n,${BLADE_SALT.clump});
   let o=vec2f(n)+vec2f(bladeUnit(w.x),bladeUnit(w.y))-q;
   let d=dot(o,o);
   if(d<near){near=d;best=n;}
  }
 }
 return best;
}`,
)

/** A blade found from its cell (`bladeSeed`): whether it grows, its root in the terrain's local
 *  metres, its height and width — never moved by the distance —, its distance, its share against
 *  sub-pixel widening, its packed words (`BladeRecord.packed`). */
const BLADE_SEED_STRUCT_WGSL = wgslStruct(
  'BladeSeed',
  [],
  'struct BladeSeed{kept:bool,root:vec3f,height:f32,width:f32,distance:f32,widen:f32,packed:u32}',
)

/**
 * The blade of leaf `c` of level `k`, or none (`kept` false): its level-0 cell (`bladeCell`), its
 * root at the hashed point of it; kept by the rings' thinning (`bladeThinKeeps`) and the end's
 * (`bladeCullKeeps`), by the ground — no hole, the layer's weight within `allowed`, its share under
 * the weight times the density scale —; its height drawn between the variety's, shared with its
 * clump by `clumping`, lowered by the swells (`variationScale`, `variationAmount`) and by the height
 * layer's weight, none under a 255th of the tallest; its width, facing, dryness and tone. Every
 * hash is the blade's own: the same blade, the same answer, whatever the eye. Its host lists
 * `groundClipmapBindings`. TypeScript twin: `bladeSeed`.
 */
export const bladeSeedWgsl = wgslFn(
  'bladeSeed',
  [
    BLADE_SEED_STRUCT_WGSL,
    bladeCellWgsl,
    bladeCarriedWgsl,
    bladeThinKeepsWgsl,
    bladeCullKeepsWgsl,
    bladeUnitWgsl,
    bladeNoiseWgsl,
    bladeClumpWgsl,
    groundAtWgsl,
    RING_WGSL,
  ],
  `fn bladeSeed(c:vec2i,k:u32)->BladeSeed{
 var s=BladeSeed(false,vec3f(0.0),0.0,0.0,0.0,0.0,0u);
 let b=bladeCell(c,k);
 let a=bladeHash(b,${BLADE_SALT.place});
 let xz=(vec2f(b)+vec2f(bladeUnit(a.x),bladeUnit(a.y)))*uni.cell;
 let d=ringDistance(xz);
 s.distance=d;
 if(!bladeThinKeeps(d,k,bladeCarried(c,k),bladeUnit(a.w))){return s;}
 let e=bladeHash(b,${BLADE_SALT.look});
 if(!bladeCullKeeps(d,bladeUnit(e.x))){return s;}
 let g=groundAt(xz);
 if(g.hole||!(g.weight>uni.allowed.x&&g.weight<=uni.allowed.y)){return s;}
 if(bladeUnit(a.z)>=g.weight*uni.densityScale){return s;}
 let clump=bladeHash(bladeClump(xz),${BLADE_SALT.clumpLook});
 let share=uni.clumping;
 var h=mix(uni.bladeHeight.x,uni.bladeHeight.y,mix(bladeUnit(e.z),bladeUnit(clump.x),share));
 if(uni.variationScale>0.0){h=h*(1.0-uni.variationAmount*bladeNoise(xz/uni.variationScale,${BLADE_SALT.swell}));}
 if((uni.flags&${BLADE_HEIGHT_LAYER}u)!=0u){h=h*g.heightWeight;}
 let hq=u32(saturate(h/uni.bladeHeight.y)*255.0+0.5);
 if(hq==0u){return s;}
 let f=bladeHash(b,${BLADE_SALT.shape});
 let wq=f.x>>28u;
 let yaw=u32(fract(bladeUnit(clump.y)+(bladeUnit(f.y)-0.5)*(1.0-share))*256.0)&255u;
 let tone=u32(mix(bladeUnit(f.z),bladeUnit(clump.z),share)*255.0+0.5);
 let dry=saturate(uni.dryness+uni.drynessVariation*(2.0*bladeNoise(xz*${1 / BLADE_DRY_PATCH},${BLADE_SALT.dry})-1.0));
 let dq=u32(dry*15.0+0.5);
 s.kept=true;
 s.root=vec3f(xz.x,g.height,xz.y);
 s.height=f32(hq)/255.0*uni.bladeHeight.y;
 s.width=mix(uni.bladeWidth.x,uni.bladeWidth.y,f32(wq)/15.0);
 s.widen=bladeUnit(e.y);
 s.packed=hq|(yaw<<8u)|(wq<<16u)|(dq<<20u)|(tone<<24u);
 return s;
}`,
)

/** A point of the terrain's local metres in clip space. */
const bladeClipWgsl = wgslFn(
  'bladeClip',
  [],
  `fn bladeClip(p:vec3f)->vec4f{return uni.localToClip*vec4f(p-uni.eye,1.0);}`,
)

/** Whether the box `[lo, hi]` of the terrain's local metres lies wholly outside a frustum plane. */
const bladeBoxOutsideWgsl = wgslFn(
  'bladeBoxOutside',
  [boxBehindPlane],
  `fn bladeBoxOutside(lo:vec3f,hi:vec3f)->bool{
 let a=lo-uni.eye;
 let b=hi-uni.eye;
 for(var i=0;i<6;i++){if(boxBehindPlane(uni.planes[i],a,b)){return true;}}
 return false;
}`,
)

/**
 * Whether the image's depth pyramid hides the box `[lo, hi]` of the terrain's local metres: its
 * corners projected, the rectangle they span a pixel wider each side, their nearest depth (reverse-Z,
 * the largest), tested as every box the engine tests (`hiddenByPyramid`). Nothing is hidden while
 * the pyramid is not this image's, nor a box reaching the near plane. Its host binds the pyramid
 * (`hizDepthWgsl`).
 */
const bladeBoxHiddenWgsl = wgslFn(
  'bladeBoxHidden',
  [bladeClipWgsl, ndcToPixel, HIZ_HIDDEN_WGSL],
  `fn bladeBoxHidden(lo:vec3f,hi:vec3f)->bool{
 if((uni.flags&${BLADE_PYRAMID}u)==0u){return false;}
 var low=vec2f(1e30);
 var high=vec2f(-1e30);
 var nearest=0.0;
 for(var k=0;k<8;k++){
  let p=vec3f(select(lo.x,hi.x,(k&1)!=0),select(lo.y,hi.y,(k&2)!=0),select(lo.z,hi.z,(k&4)!=0));
  let c=bladeClip(p);
  if(c.w<=uni.near){return false;}
  let n=c.xyz/c.w;
  low=min(low,n.xy);
  high=max(high,n.xy);
  nearest=max(nearest,n.z);
 }
 let size=vec2f(f32(uni.width),f32(uni.height));
 let a=ndcToPixel(vec2f(low.x,high.y),size);
 let b=ndcToPixel(vec2f(high.x,low.y),size);
 return hiddenByPyramid(vec4i(vec2i(floor(a))-vec2i(1),vec2i(ceil(b))+vec2i(1)),nearest);
}`,
)

/**
 * The ground under the tile `[lo, hi]` (metres) as `groundAt` reads it: the most weight the layer
 * may have there (`x`), the least and most height of its roots (`y`, `z`) — at the finest level
 * whose window holds the tile whole, when no finer window meets it, over its blocks
 * (`groundBlockMax`, `groundBlockRange`), three a side at most; weight 1 and the terrain's
 * lowest and highest ground (`uni.ground`) where nothing is known. TypeScript twin:
 * `bladeTileGround`.
 */
export const bladeTileGroundWgsl = wgslFn(
  'bladeTileGround',
  [groundBlockMaxWgsl, groundBlockRangeWgsl],
  `fn bladeTileGround(lo:vec2f,hi:vec2f)->vec3f{
 let none=vec3f(1.0,uni.ground);
 for(var l=0;l<${GROUND_CLIPMAP_LEVELS};l++){
  let s=groundBlock.quad.x*exp2(f32(l));
  let a=vec2i(floor(lo/s));
  let b=vec2i(floor(hi/s));
  let o=groundBlock.origin[l].xy;
  if(any(a<o)||any(b+vec2i(1)>=o+vec2i(${GROUND_CLIPMAP_SIDE}))){continue;}
  if(l>0){
   let fa=vec2i(floor(lo/(0.5*s)));
   let fb=vec2i(floor(hi/(0.5*s)));
   let fo=groundBlock.origin[l-1].xy;
   if(all(fb>=fo)&&all(fa<fo+vec2i(${GROUND_CLIPMAP_SIDE}))){return none;}
  }
  let ba=a>>vec2u(2u);
  let bb=b>>vec2u(2u);
  if(any(bb-ba>vec2i(2))){return none;}
  var g=vec3f(0.0,1e30,-1e30);
  for(var v=ba.y;v<=bb.y;v++){
   for(var u=ba.x;u<=bb.x;u++){
    let c=vec2i(u,v);
    let r=groundBlockRange(c,l);
    g=vec3f(max(g.x,groundBlockMax((vec2f(c*4)+0.5)*s,l)),min(g.y,r.x),max(g.z,r.y));
   }
  }
  return g;
 }
 return none;
}`,
)

/**
 * Whether the tile of `BLADE_TILE`² cells of level `k` from cell `first` may hold a drawn blade: one
 * of its cells may be a leaf — not all opened, the parents not all past ring `k` —, it lies before
 * `end`, the layer may weigh more there than the least it grows at (`bladeTileGround`), and its box —
 * the cells, the reach of a blade about them, the ground under the tile to its highest blade — is
 * neither outside the frustum nor hidden by the pyramid, its tallest blade rising by the terrain's
 * rise (`UndersideBlock`, as `bladeUnderObject` reads it); the box over the terrain's whole ground
 * tested first, outside the frustum, before the clipmap is read; and, the objects' undersides bound
 * (`BLADE_UNDERSIDE`), not every root of it under an object lower than it (`undersideTileClears`).
 * Its host lists `undersideBindings`. TypeScript twin: `bladeTileShown`.
 */
export const bladeTileShownWgsl = wgslFn(
  'bladeTileShown',
  [
    RING_WGSL,
    bladeTileGroundWgsl,
    bladeBoxOutsideWgsl,
    bladeBoxHiddenWgsl,
    undersideTileClearsWgsl,
  ],
  `fn bladeTileShown(k:u32,first:vec2i)->bool{
 let s=uni.cell*exp2(f32(k));
 let lo=vec2f(first)*s;
 let hi=lo+${BLADE_TILE}.0*s;
 let clo=lo+0.5*s;
 let chi=hi-0.5*s;
 let e=uni.eye.xz;
 let nearest=ringDistance(clamp(e,clo,chi));
 let farthest=ringDistance(select(clo,chi,abs(chi-e)>abs(clo-e)));
 if(k>0u&&farthest<ringRadius(k-1u)){return false;}
 if(nearest-s>=ringRadius(k)){return false;}
 if(ringDistance(clamp(e,lo,hi))>=uni.end){return false;}
 let reach=uni.bladeHeight.y+uni.bladeWidth.y;
 let tall=uni.bladeHeight.y*undersideBlock.texel.y;
 if(bladeBoxOutside(vec3f(lo.x-reach,uni.ground.x,lo.y-reach),vec3f(hi.x+reach,uni.ground.y+tall,hi.y+reach))){return false;}
 let g=bladeTileGround(lo,hi);
 if(g.x<=uni.allowed.x){return false;}
 if((uni.flags&${BLADE_UNDERSIDE}u)!=0u&&undersideTileClears(lo,hi,g.y)){return false;}
 let blo=vec3f(lo.x-reach,g.y,lo.y-reach);
 let bhi=vec3f(hi.x+reach,g.z+tall,hi.y+reach);
 if(bladeBoxOutside(blo,bhi)){return false;}
 return !bladeBoxHidden(blo,bhi);
}`,
)

/**
 * Whether blade `s` is cleared by an object over it, the objects' undersides bound
 * (`BLADE_UNDERSIDE`): its root within an object's outline, the object lower there than its tip —
 * its root plus its height times the rise, the terrain stretched up or not (`bladeUnderObject`). The one test of the blades' seedings — the image's and the shadows' —, so
 * that a blade cleared from the image casts no shadow. Its host lists `undersideBindings`.
 * TypeScript twin: `bladeCleared`.
 */
export const bladeClearedWgsl = wgslFn(
  'bladeCleared',
  [BLADE_SEED_STRUCT_WGSL, bladeUnderObjectWgsl],
  `fn bladeCleared(s:BladeSeed)->bool{
 return (uni.flags&${BLADE_UNDERSIDE}u)!=0u&&bladeUnderObject(s.root.xz,s.root.y,s.height);
}`,
)

/**
 * The range blade `s` is drawn in — 0, 1, 2 for 13, 9, 5 vertices —, or `BLADE_NONE`: none outside
 * the frustum or hidden by the pyramid, the box of its reach about its root tested; its size in
 * pixels at its depth picks the range (`BLADE_LOD_PIXELS`); one thinner than `BLADE_MIN_PIXELS` is
 * kept with the chance of its width over it (`widen`), the raster widening it to it. TypeScript twin:
 * `bladeRange`.
 */
export const bladeRangeWgsl = wgslFn(
  'bladeRange',
  [BLADE_SEED_STRUCT_WGSL, bladeBoxOutsideWgsl, bladeBoxHiddenWgsl],
  `fn bladeRange(s:BladeSeed)->u32{
 let reach=s.height+s.width;
 let lo=s.root-vec3f(reach,0.0,reach);
 let hi=s.root+vec3f(reach,s.height,reach);
 if(bladeBoxOutside(lo,hi)||bladeBoxHidden(lo,hi)){return ${BLADE_NONE}u;}
 let pixels=uni.focal/max(dot(s.root-uni.eye,uni.forward),uni.near);
 let wide=s.width*pixels;
 if(wide<${BLADE_MIN_PIXELS}.0&&s.widen>=wide/${BLADE_MIN_PIXELS}.0){return ${BLADE_NONE}u;}
 let tall=s.height*pixels;
 if(tall>=${BLADE_LOD_PIXELS[0]}.0){return 0u;}
 if(tall>=${BLADE_LOD_PIXELS[1]}.0){return 1u;}
 return 2u;
}`,
)

/** The colour `c` (linear, 0 to 1) and the share `fade` in one word: the colour's square root,
 *  red, green and blue a byte each, the share in the top byte. */
const bladePackTintWgsl = wgslFn(
  'bladePackTint',
  [],
  `fn bladePackTint(c:vec3f,fade:f32)->u32{
 let q=vec4u(vec4f(sqrt(saturate(c)),saturate(fade))*255.0+0.5);
 return q.x|(q.y<<8u)|(q.z<<16u)|(q.w<<24u);
}`,
)

/**
 * Blade `s`'s tint (`BladeRecord.tint`): the colour the image drew at its root's pixel — the
 * ground's, read in the surfaces' base colour `groundAlbedo` — where the depth drawn there lies
 * within `BLADE_TINT_DEPTH` of the root's, else the variety's root colour; and how far it has joined
 * the ground's (`bladeFade`). Its host binds `groundAlbedo` and the depth (`hizDepthWgsl`).
 */
export const bladeTintWgsl = wgslFn(
  'bladeTint',
  [BLADE_SEED_STRUCT_WGSL, bladeClipWgsl, ndcToPixel, bladeFadeWgsl, bladePackTintWgsl],
  `fn bladeTint(s:BladeSeed)->u32{
 var colour=uni.rootColor;
 let c=bladeClip(s.root);
 if((uni.flags&${BLADE_ALBEDO}u)!=0u&&c.w>uni.near){
  let n=c.xyz/c.w;
  let size=vec2f(f32(uni.width),f32(uni.height));
  let p=ndcToPixel(n.xy,size);
  if(all(p>=vec2f(0.0))&&all(p<size)){
   let px=vec2i(p);
   if(abs(hizOpaqueDepth(px)-n.z)<=${BLADE_TINT_DEPTH}*n.z){colour=textureLoad(groundAlbedo,px,0).rgb;}
  }
 }
 return bladePackTint(colour,bladeFade(s.distance));
}`,
)

/** Bindings of the seeding's passes beyond the uniform, the clipmap and the pyramid. */
const SEED_RESOURCES_WGSL = wgslBlock(
  'BLADE_SEED_RESOURCES',
  [BLADE_RECORD_WGSL],
  `@group(0) @binding(${BLADE_SEED_BINDINGS.albedo}) var groundAlbedo:texture_2d<f32>;
@group(0) @binding(${BLADE_SEED_BINDINGS.tiles}) var<storage,read_write> tiles:array<u32>;
@group(0) @binding(${BLADE_SEED_BINDINGS.counters}) var<storage,read_write> counters:array<atomic<u32>,${BLADE_COUNTERS}>;
@group(0) @binding(${BLADE_SEED_BINDINGS.records}) var<storage,read_write> records:array<BladeRecord>;`,
)

/**
 * The record a blade of range `range` is written at, its place `at` among the records taken by its
 * workgroup's share of the range's counter: there while the range has room; past it, the blade passes
 * to the next range — 13 vertices to 9, 9 to 5 —, taking a place of that range's counter one at a
 * time, its size the same; `BLADE_NO_RECORD` past the farthest's room. However the workgroups
 * interleave, each range's count is its own blades and the nearer one's surplus: the draws draw as
 * many of each (`bladeDrawArgs`), and no blade is lost while the three rooms hold them all
 * (`bladeRecordsFor`). TypeScript twin: `bladePlace`.
 */
export const bladePlaceWgsl = wgslFn(
  'bladePlace',
  [],
  `fn bladePlace(range:u32,at:u32)->u32{
 var place=at;
 for(var r=range;r<3u;r++){
  if(r>range){place=uni.ranges[r]+atomicAdd(&counters[1u+r],1u);}
  if(place<uni.ranges[r+1u]){return place;}
 }
 return ${BLADE_NO_RECORD}u;
}`,
)

/**
 * THE SEEDING'S TWO PASSES, one program:
 *  - `bladeTiles`, a thread a tile of every ring (`rings · tileSide²`, a count fixed by the rings
 *    alone): the tiles that may hold a drawn blade (`bladeTileShown`) listed, `ring << 16 | rank`;
 *  - `bladeCells`, a workgroup a listed tile (`dispatchWorkgroupsIndirect`), a thread a cell: the
 *    leaves' blades (`bladeLeaf`, `bladeSeed`) that are drawn (`bladeRange`), each workgroup placing
 *    its blades of each range with one atomic of the counters, written from the range's base
 *    (`ranges`), a range's surplus passed to the next (`bladePlace`).
 * A rejection of a blade by what stands on the ground goes in `bladeCells` with the others, before
 * `bladeRange`: a blade dropped there takes no place.
 */
export const BLADE_SEED_WGSL = wgslProgram(
  `var<workgroup> rangeCount:array<atomic<u32>,3>;
var<workgroup> rangeFirst:array<u32,3>;
@compute @workgroup_size(WORKGROUP_THREADS) fn bladeTiles(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let i=flatIndex(id,n,WORKGROUP_THREADS);
 let side=uni.tileSide*uni.tileSide;
 let k=i/side;
 if(k>=uni.rings){return;}
 let j=i-k*side;
 let first=uni.ringOrigin[k].xy+vec2i(i32(j%uni.tileSide),i32(j/uni.tileSide))*${BLADE_TILE};
 if(!bladeTileShown(k,first)){return;}
 tiles[atomicAdd(&counters[0],1u)]=(k<<16u)|j;
}
@compute @workgroup_size(${BLADE_TILE},${BLADE_TILE}) fn bladeCells(@builtin(workgroup_id) block:vec3u,@builtin(num_workgroups) blocks:vec3u,@builtin(local_invocation_id) local:vec3u,@builtin(local_invocation_index) lane:u32){
 if(lane<3u){atomicStore(&rangeCount[lane],0u);}
 workgroupBarrier();
 let rank=flatIndex(block,blocks,1u);
 var range=${BLADE_NONE}u;
 var record=BladeRecord(vec2f(0.0),0u,0u);
 var slot=0u;
 if(rank<atomicLoad(&counters[0])){
  let tile=tiles[rank];
  let k=tile>>16u;
  let j=tile&0xffffu;
  let c=uni.ringOrigin[k].xy+vec2i(i32(j%uni.tileSide),i32(j/uni.tileSide))*${BLADE_TILE}+vec2i(local.xy);
  if(bladeLeaf(c,k)){
   let s=bladeSeed(c,k);
   if(s.kept&&!bladeCleared(s)){
    range=bladeRange(s);
    if(range<${BLADE_NONE}u){
     record=BladeRecord(s.root.xz,s.packed,bladeTint(s));
     slot=atomicAdd(&rangeCount[range],1u);
    }
   }
  }
 }
 workgroupBarrier();
 if(lane<3u){
  let count=atomicLoad(&rangeCount[lane]);
  rangeFirst[lane]=select(0u,atomicAdd(&counters[1u+lane],count),count>0u);
 }
 workgroupBarrier();
 if(range<${BLADE_NONE}u){
  let at=bladePlace(range,uni.ranges[range]+rangeFirst[range]+slot);
  if(at!=${BLADE_NO_RECORD}u){records[at]=record;}
 }
}`,
  [
    seedUniform(BLADE_SEED_BINDINGS.uni),
    groundClipmapBindings(0, BLADE_SEED_BINDINGS.ground),
    groundRangesBinding(0, BLADE_SEED_BINDINGS.ranges),
    hizDepthWgsl(0, BLADE_SEED_BINDINGS.hiz),
    undersideBindings(0, BLADE_SEED_BINDINGS.underside),
    SEED_RESOURCES_WGSL,
    FLAT_INDEX_WGSL,
    WORKGROUP_THREADS_WGSL,
    bladeTileShownWgsl,
    bladeLeafWgsl,
    bladeSeedWgsl,
    bladeClearedWgsl,
    bladeRangeWgsl,
    bladeTintWgsl,
    bladePlaceWgsl,
  ],
)

/** The bindings of the arguments' program: the uniform, the counters, the arguments. */
export const BLADE_ARGS_BINDINGS = { uni: 0, counters: 1, args: 2 } as const

/**
 * THE SEEDING'S ARGUMENTS, a thread each: `bladeTileArgs` the second pass's dispatch over the
 * listed tiles, in rows (`groupGrid`); `bladeDrawArgs` the three draws', each its range's vertices
 * (`BLADE_LOD_VERTICES`) and its blades — the placed ones, no more than its room —, from vertex 0
 * and instance 0: a draw reads its range's base in the uniform, never a first instance.
 */
export const BLADE_ARGS_WGSL = wgslProgram(
  `@group(0) @binding(${BLADE_ARGS_BINDINGS.counters}) var<storage,read> counters:array<u32,${BLADE_COUNTERS}>;
@group(0) @binding(${BLADE_ARGS_BINDINGS.args}) var<storage,read_write> args:array<u32,${BLADE_ARGS_WORDS}>;
@compute @workgroup_size(1) fn bladeTileArgs(){
 let g=groupGrid(counters[0]);
 writeIndirectArgs(0u,g.x,g.y,1u);
}
@compute @workgroup_size(1) fn bladeDrawArgs(){
 let vertices=vec3u(${BLADE_LOD_VERTICES.join('u,')}u);
 for(var r=0u;r<3u;r++){
  args[3u+4u*r]=vertices[r];
  args[4u+4u*r]=min(counters[1u+r],uni.ranges[r+1u]-uni.ranges[r]);
  args[5u+4u*r]=0u;
  args[6u+4u*r]=0u;
 }
}`,
  [seedUniform(BLADE_ARGS_BINDINGS.uni), GROUP_GRID_WGSL, indirectArgsWgsl('args')],
)
