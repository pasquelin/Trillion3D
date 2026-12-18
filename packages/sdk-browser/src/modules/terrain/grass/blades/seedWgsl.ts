import { wgslBlock, wgslFn, wgslStruct } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { TAU } from '../../../../../../math/src/constants.ts'
import { rand4dPcg32 } from '../../../../../../math/src/wgsl/sampling.ts'
import { ndcToPixel } from '../../../../../../math/src/wgsl/projection.ts'
import { boxBehindPlane } from '../../../../../../math/src/wgsl/geometry.ts'
import { octEncode } from '../../../../../../math/src/wgsl/octahedral.ts'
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
 * ground's, past `start` (`bladeTint`). A blade whose width seen across the ray — its width in
 * pixels times the share of its width's axis square to the ray (`bladeFace`) — is under a pixel,
 * thin or seen by its edge, is drawn a pixel wide across the ray and kept with the chance of that
 * seen width, so its expected coverage is its own (`bladeRange`).
 *
 * The near rings: near the eye the ground shows between blades seen from above, so the lattice goes
 * finer there, `fine` levels under level 0 (`BLADE_NEAR_LEVELS` at most): a cell of level `−j` is
 * `cell / 2^j` a side, and carries the blade of its parent where that blade's root lies in it — the
 * root's place read in its hash's top bits, so the parent's blade is found again at the same place —
 * or else a blade of its own, hashed from the fine cell with its salts offset by `BLADE_NEAR_SALT · j`
 * (`bladeNearSeed`). Level `−j`'s ring reaches `nearRadius[j − 1]`, the rings' quadtree opening a
 * cell of level 0 or under as it opens the others (`bladeLeaf`). A blade of its own at level `−j` is
 * kept while its hash stays under its level's share of the density asked at its distance
 * (`bladeNearShare`), a density that rises as `nearSpan / d` toward the eye and comes back to the
 * variety's own, smoothly, by `nearEnd`; one near its threshold takes the ground's colour
 * (`BladeSeed.fade`), so a blade comes and goes by a fade, never a pop: such a blade is placed in a
 * fifth range (`BLADE_DITHER_RANGE`, `bladeDithers`), drawn with that share of its pixels cut by
 * the image's blue noise rather than in the ground's colour — its size never changes, its colour
 * its own, its coverage what the temporal pass averages (`bladeWgsl.ts`). The blades of level 0 are
 * the same at the same places: the shadows, which sow level 0 alone, cast none of the added ones.
 */

/** Cells a side of a tile, the first pass's unit (`bladeTiles`) and the second's workgroup. */
export const BLADE_TILE = 16
/** Rings at most: level `k` up to `BLADE_MAX_RINGS − 1`. */
export const BLADE_MAX_RINGS = 16
/** The near rings at most, levels `−1` to `−BLADE_NEAR_LEVELS` under level 0: up to 64 times the
 *  variety's density near the eye. */
export const BLADE_NEAR_LEVELS = 3
/** The rings' slots in the uniform (`ringOrigin`): the rings from level 0 up, then the near rings
 *  from level `−1` down (`ringLevel`). */
export const BLADE_RING_SLOTS = BLADE_MAX_RINGS + BLADE_NEAR_LEVELS
/** How far apart the salts of a near level's own blades lie from the next level's: past the
 *  `BLADE_SALT`s, so no hash of a blade is another level's. */
export const BLADE_NEAR_SALT = 16
/** The width of the band of a near level's hashes over which a blade goes from cut whole to drawn
 *  whole (`bladeNearFade`): what it keeps or lets go is always nearly all cut. */
export const BLADE_NEAR_FADE = 0.25
/** The vertices of a blade of each level of detail, nearest first: the four ranges' counts, the
 *  nearest's for the fifth and the sixth draws too. The last, 3, is one triangle — its root's two
 *  corners and its tip —, the blade's spine drawn straight. */
export const BLADE_LOD_VERTICES = [13, 9, 5, 3] as const
/**
 * The height in pixels from which a blade is drawn with 13 vertices, then with 9, then with 5; 3
 * below. The last step is spread by the blade's own share `lod` (`BladeSeed.lod`): a blade goes
 * to one triangle under `BLADE_LOD_PIXELS[2] · (1 − BLADE_LOD_SPREAD + 2 · BLADE_LOD_SPREAD ·
 * lod)` pixels, so the blades about that height change one by one, in the order of their own
 * hashes, over a band of distances, never all on one line. The straight spine of 3 vertices lies
 * off the middle vertex of 5 by `|2 p1 − p2| / 4` (`bladeCurve`), `(h / 4) sin(Δ / 2)` for a blade
 * `h` pixels tall whose way turns by `Δ` from its root to its tip, and its edge off the tapered one
 * by `w (1/2 − 2^−p) / 2`, `w` its width in pixels: under the band's top, 5 pixels, both stay within
 * a pixel for a blade the wind bends by up to 50° (`0.53` pixel), its width there a pixel at most.
 */
export const BLADE_LOD_PIXELS = [32, 10, 4] as const
/** The share of `BLADE_LOD_PIXELS[2]` the step to one triangle is spread over, each side. */
export const BLADE_LOD_SPREAD = 0.25
/** The narrowest a blade is drawn across the ray, in pixels: a thinner one, or one seen by its
 *  edge, is widened to it and kept with the chance of its seen width over it (`bladeRange`). */
export const BLADE_MIN_PIXELS = 1
/** Metres across the patches of dryness (`drynessVariation`). */
export const BLADE_DRY_PATCH = 9
/** How far apart a blade's root and the ground drawn at its pixel may lie, as a share of their
 *  depth, for the root to take the ground's colour (`bladeTint`). */
export const BLADE_TINT_DEPTH = 0.02
/** The flags of `BladeSeedUni.flags`: the depth pyramid is this image's; the variety has a height
 *  layer; the ground's colour is drawn and may be read; the objects' undersides are bound and clear
 *  the blades under them (`bladeCleared`); its farthest blades are drawn as tufts (`tuftCards`,
 *  `BLADE_CARD_RANGE`). */
export const BLADE_PYRAMID = 1,
  BLADE_HEIGHT_LAYER = 2,
  BLADE_ALBEDO = 4,
  BLADE_UNDERSIDE = 8,
  BLADE_CARDS = 16

/**
 * The tufts, a variety's `tuftCards` set (`BLADE_CARDS`): a blade under `BLADE_CARD_PIXELS[0]`
 * pixels tall goes to a tuft by its own share `card` — the share of blades gone rising to all from
 * `BLADE_CARD_PIXELS[0]` down to `BLADE_CARD_PIXELS[1]` (`bladeRange`), so they go one by one over
 * a band of distances —; of the blades gone, one in `BLADE_TUFT`, by its share `tuft`, is drawn as
 * a card facing the eye, `BLADE_TUFT` blade silhouettes on it (`bladeWgsl.ts`, `tuftAlpha`), the
 * others not drawn. A blade's expected coverage, `1 / BLADE_TUFT` of a card's `BLADE_TUFT` blades,
 * is its own. The cards take the one-triangle range's room, which the variety then leaves to them
 * (`BLADE_CARD_RANGE`).
 */
export const BLADE_CARD_PIXELS = [8, 4] as const,
  BLADE_TUFT = 4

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

/** `bladeTileCull`'s answer for a tile whose every blade's box lies inside the frustum, and the bit
 *  of the tile's listed word (`bladeTiles`) that says so; the slot from bit 16, the rank under bit
 *  15 — a ring's tiles are fewer than `2¹⁵` (`tileSide` at most 83). */
export const BLADE_TILE_INSIDE = 2
const BLADE_TILE_INSIDE_BIT = 0x8000

/** No range: the blade is not drawn. */
export const BLADE_NONE = BLADE_LOD_VERTICES.length
/** The ranges of the levels of detail, one a count of `BLADE_LOD_VERTICES`. */
const BLADE_LOD_RANGES = BLADE_LOD_VERTICES.length
/** The one-triangle range, the last of the levels of detail: its records from 0 to `ranges[0]`
 *  (`bladeRangeBase`), drawn as the tufts' cards where a variety sows them (`BLADE_CARD_RANGE`). */
export const BLADE_ONE_TRIANGLE_RANGE = BLADE_LOD_RANGES - 1
/** The fifth range: the near blades coming or going (`bladeDithers`), drawn with the nearest
 *  range's vertices and their pixels cut by the blue noise; from `ranges[3]` to `ditherEnd`. */
export const BLADE_DITHER_RANGE = BLADE_LOD_RANGES

/**
 * The seeding's uniform, one for a variety and a view, written whole at each image
 * (`writeBladeSeed`, `seed.ts`): the terrain's local metres relative to the eye to clip space
 * (`localToClip`) and the frustum's planes there, inward and unit; the eye in the terrain's local
 * metres and its height over the ground (`lift`); the view's forward, its focal length in pixels at a
 * unit depth (`focal`) and its near plane; the blades' root colour, heights and widths; the
 * terrain's lowest and highest ground; the layer weights a blade grows at; the lattice's cell, the
 * first ring's radius `d0`, the thinning's `start` and `end`; the density scale; the clumps' size
 * and share; the height swells' size and share; the dryness and its variation; the near rings'
 * density (`nearSpan`, `nearEnd`, `nearMost`: `bladeNearShare`); the variety's seed; the viewport
 * (`width`, `height`, as `hizClipRect` reads them); the rings and their tiles a side; the flags
 * (`BLADE_PYRAMID`…); the near rings (`fine`); the end of the fifth range (`ditherEnd`); the
 * ranges' bounds (`ranges`, `bladeRangeBase`, `bladeRangeEnd`: the records hold the one-triangle
 * range from 0 to `ranges[0]`, then range `r` of the three others from `ranges[r]` to
 * `ranges[r + 1]`, the fifth from `ranges[3]` to `ditherEnd`); the near rings' radii, level `−1`
 * first (`nearRadius`); the terrain's local axes in the world (`axes`, its matrix's linear part, as
 * the raster's `axisX`…: `bladeToEye`); each ring's first cell, its tiles' origin, by its slot
 * (`ringLevel`).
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
  ['nearSpan', 'f32'],
  ['nearEnd', 'f32'],
  ['nearMost', 'f32'],
  ['seed', 'i32'],
  ['width', 'u32'],
  ['height', 'u32'],
  ['rings', 'u32'],
  ['tileSide', 'u32'],
  ['flags', 'u32'],
  ['fine', 'u32'],
  ['ditherEnd', 'u32'],
  ['ranges', 'vec4u'],
  ['nearRadius', 'vec4f'],
  ['axes', 'array<vec4f,3>'],
  [
    'ringOrigin',
    { wgsl: `array<vec4i,${BLADE_RING_SLOTS}>`, words: 4 * BLADE_RING_SLOTS, align: 4 },
  ],
] as const)

/**
 * A drawn blade, 24 bytes (`BLADE_RECORD_BYTES`), every member a word, none aligned past it: its root
 * in the terrain's local metres, x and z; `packed`, its height (bits 0–7, a share of the variety's
 * tallest), its facing (8–15, a turn in 256ths), its width (16–19, from the narrowest to the widest
 * in fifteenths), its dryness (20–23, in fifteenths) and its tone (24–31, the share of its colour
 * variation); `tint`, the ground's colour under it, square-root encoded, red, green and blue a byte
 * each, and in the top byte how far its colour has joined the ground's; the ground at its root as
 * the seeding read it (`groundAt`, `bladeGrow`): its height (`ground`, exact), and in one word its
 * normal in the terrain's local axes and the layer's weight (`normalWeight`, `bladeGroundWord`) —
 * the raster reads them here, not the clipmap again.
 */
const BLADE_RECORD = fieldLayout('BladeRecord', [
  ['rootX', 'f32'],
  ['rootZ', 'f32'],
  ['packed', 'u32'],
  ['tint', 'u32'],
  ['ground', 'f32'],
  ['normalWeight', 'u32'],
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

/** @internal The fifth range's counter (`bladeDitherPlace`), past the four ranges' (`counters`). */
export const BLADE_DITHER_COUNTER = 1 + BLADE_DITHER_RANGE
/** The counters (`counters`): the tiles listed, then the blades of each of the four ranges placed —
 *  its own and the surplus the other ranges passed it (`bladePlace`), past its room too: the draws
 *  take the room alone (`bladeDrawArgs`); the nearest's its own placed alone (`bladeNearest`) —,
 *  then the fifth range's (`BLADE_DITHER_COUNTER`, `bladeDitherPlace`), then the surplus the
 *  nearest range's room takes from its top (`BLADE_TOP_COUNTER`, `bladeSpill`), then the places the
 *  nearest range's room has given either way (`BLADE_NEAR_TAKEN`). */
export const BLADE_TOP_COUNTER = BLADE_DITHER_COUNTER + 1,
  BLADE_NEAR_TAKEN = BLADE_TOP_COUNTER + 1,
  BLADE_COUNTERS = BLADE_NEAR_TAKEN + 1

/** The sixth draw: the other ranges' surplus in the nearest range's room, from its top down
 *  (`bladeSpill`), drawn with its vertices right after it. */
export const BLADE_TOP_RANGE = BLADE_DITHER_RANGE + 1
/** The seventh draw: the tufts' cards (`BLADE_CARDS`), in the one-triangle range's room from
 *  record 0, their counter its own (`counters[4]`), `BLADE_CARD_VERTICES` each; a draw of none
 *  where the variety draws no tufts, the one-triangle range's then drawn alone. */
export const BLADE_CARD_RANGE = BLADE_TOP_RANGE + 1
/** The order the raster draws the ranges in: the nearest first, its room's top with it, the
 *  middle, the farthest, the one-triangle range, then those whose pixels are cut, the tufts'
 *  cards and the fifth. The cards and the one-triangle range are drawn for a variety as it is
 *  sown, one or the other (`encodeBladeDraws`). */
export const BLADE_DRAW_ORDER = [
  0,
  BLADE_TOP_RANGE,
  1,
  2,
  3,
  BLADE_CARD_RANGE,
  BLADE_DITHER_RANGE,
] as const
/** The vertices of a tuft's card: a strip of three pairs, at its root, its middle and its top.
 *  @internal */
export const BLADE_CARD_VERTICES = 6

/** No record: a blade the farthest range has no room left for (`bladePlace`). */
export const BLADE_NO_RECORD = 0xffffffff

/** Words of the arguments buffer: the second pass's dispatch (three), then the seven draws' (four
 *  each: vertices, instances, first vertex, first instance — always 0), by range
 *  (`BLADE_DITHER_RANGE`, `BLADE_TOP_RANGE`, `BLADE_CARD_RANGE`). */
export const BLADE_ARGS_WORDS = 3 + 4 * (BLADE_CARD_RANGE + 1)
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
 *  height over the ground counted (`lift`) —, ring `k`'s outer radius, `d0 · 2^k` from level 0 up and
 *  `nearRadius` under it; the level of slot `r` (`ringOrigin`): the rings up, then the near rings
 *  down. */
const RING_WGSL = wgslBlock(
  'BLADE_RING_WGSL',
  [],
  `fn ringCentre(c:vec2i,k:i32)->vec2f{return (vec2f(c)+0.5)*(uni.cell*exp2(f32(k)));}
fn ringDistance(p:vec2f)->f32{let d=p-uni.eye.xz;return sqrt(dot(d,d)+uni.lift*uni.lift);}
fn ringRadius(k:i32)->f32{if(k<0){return uni.nearRadius[u32(-1-k)];}return uni.d0*exp2(f32(k));}
fn ringLevel(r:u32)->i32{return select(i32(uni.rings)-1-i32(r),i32(r),r<uni.rings);}`,
)

/** Levels of a tile's cells' ancestors that are not the whole tile's: a tile is `BLADE_TILE` cells
 *  a side from a multiple of it (`ringOrigin`), so a cell's ancestor `BLADE_TILE_LEVELS` levels up
 *  or more is its tile's first cell's. */
export const BLADE_TILE_LEVELS = Math.log2(BLADE_TILE)

/** Whether the ancestors of cell `c` from level `start` to `stop` are all opened: `c` halved at each
 *  level, its centre nearer than the ring below's radius. TypeScript twin: `bladeAncestorsOpen`. */
const bladeAncestorsOpenWgsl = wgslFn(
  'bladeAncestorsOpen',
  [RING_WGSL],
  `fn bladeAncestorsOpen(c:vec2i,start:i32,stop:i32)->bool{
 var a=c;
 for(var m=start;m<=stop;m++){
  a=a>>vec2u(1u);
  if(ringDistance(ringCentre(a,m))>=ringRadius(m-1)){return false;}
 }
 return true;
}`,
)

/** Whether cell `c` of level `k`, in a tile `bladeTileOpen` keeps, is a leaf of the rings' quadtree:
 *  not opened — its centre no nearer than ring `k − 1`'s radius, or of the lowest level, `−fine` —,
 *  its parent and its ancestors below its tile's own (`BLADE_TILE_LEVELS`) up to the level past the
 *  last ring opened. TypeScript twin: `bladeCellLeaf`.
 *  @internal */
export const bladeLeafWgsl = wgslFn(
  'bladeLeaf',
  [RING_WGSL, bladeAncestorsOpenWgsl],
  `fn bladeLeaf(c:vec2i,k:i32)->bool{
 if(k>-i32(uni.fine)&&ringDistance(ringCentre(c,k))<ringRadius(k-1)){return false;}
 return bladeAncestorsOpen(c,k+1,min(k+${BLADE_TILE_LEVELS - 1},i32(uni.rings)));
}`,
)

/** @internal Whether the tile of level `k` from cell `first` has its cells' ancestors from
 *  `BLADE_TILE_LEVELS` levels up opened, up to the level past the last ring — the same for its every
 *  cell, `first >> (m − k)`, the test `bladeLeaf` leaves to it: else no cell of it is a leaf.
 *  TypeScript twin: `bladeTileOpen`. */
export const bladeTileOpenWgsl = wgslFn(
  'bladeTileOpen',
  [bladeAncestorsOpenWgsl],
  `fn bladeTileOpen(k:i32,first:vec2i)->bool{
 return bladeAncestorsOpen(first>>vec2u(${BLADE_TILE_LEVELS - 1}u),k+${BLADE_TILE_LEVELS},i32(uni.rings));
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
 *  sub-pixel widening, its packed words (`BladeRecord.packed`), how far its colour joins the
 *  ground's as a near ring takes it or lets it go (`bladeNearSeed`; 0 for the others), the ground's
 *  normal and the layer's weight at its root (`groundAt`), its share against the step to one
 *  triangle (`BLADE_LOD_SPREAD`), and its shares against going to a tuft and being its card
 *  (`BLADE_CARD_PIXELS`). */
const BLADE_SEED_STRUCT_WGSL = wgslStruct(
  'BladeSeed',
  [],
  'struct BladeSeed{kept:bool,root:vec3f,height:f32,width:f32,distance:f32,widen:f32,packed:u32,fade:f32,normal:vec3f,weight:f32,lod:f32,card:f32,tuft:f32}',
)

/** How far a blade `pixels` wide is: 0 from 4 pixels wide, 1 under ¾ of one, smooth between — the
 *  raster turns it toward the eye by it, and takes the ground's normal by it. TypeScript twin:
 *  `bladeFar`. */
export const bladeFarWgsl = wgslFn(
  'bladeFar',
  [],
  `fn bladeFar(pixels:f32)->f32{return 1.0-smoothstep(0.75,4.0,pixels);}`,
)

/**
 * The axis a blade's width lies along at its root, on the ground: its own facing (`yaw`, radians)
 * turned by `turn` toward the line square to `toEye` — the way from its root to the eye on the
 * ground, unit —, on the side its facing already leans to. TypeScript twin: `bladeAcross`.
 */
export const bladeAcrossWgsl = wgslFn(
  'bladeAcross',
  [],
  `fn bladeAcross(yaw:f32,toEye:vec2f,turn:f32)->vec2f{
 let own=vec2f(cos(yaw),sin(yaw));
 let perp=vec2f(toEye.y,-toEye.x);
 let seen=perp*select(-1.0,1.0,dot(own,perp)>=0.0);
 let across=mix(own,seen,turn);
 return select(own,normalize(across),dot(across,across)>1e-12);
}`,
)

/**
 * The share of a blade's width seen across the ray from the eye: its width's axis `across`
 * (`bladeAcross`) less its part along the ray, `√(1 − (across · v)²)`, `v` the unit ray — whose
 * part on the ground is `−toEye` times `level`, the ground's share of the eye's distance. 1 for a
 * blade seen face on or from straight above, under it as it turns its edge to the eye; never under
 * `|across · perp(toEye)|`, which the turn toward the eye (`bladeAcross`, a turn of 0.2 at least)
 * holds over 0.24. TypeScript twin: `bladeFace`.
 */
const bladeFaceWgsl = wgslFn(
  'bladeFace',
  [],
  `fn bladeFace(across:vec2f,toEye:vec2f,level:f32)->f32{
 let a=dot(across,toEye)*level;
 return sqrt(max(1.0-a*a,0.0));
}`,
)

/**
 * The way from a blade's root to the eye on the world's ground, unit (`xy`), and the ground's share
 * of the eye's distance (`z`, `bladeFace`'s `level`), `rel` the root from the eye in the world's
 * metres: what the seeding (`bladeRange`) and the raster (`bladeRootOf`) both read the blade's seen
 * width by, in the one frame its facing turns in — the world's, as the raster draws it —, whatever
 * the terrain's turn. TypeScript twin: `bladeToEye`.
 */
export const bladeToEyeWgsl = wgslFn(
  'bladeToEye',
  [],
  `fn bladeToEye(rel:vec3f)->vec3f{
 let flat=dot(rel.xz,rel.xz);
 let toEye=select(vec2f(1.0,0.0),-rel.xz*inverseSqrt(flat),flat>1e-12);
 return vec3f(toEye,sqrt(flat/max(dot(rel,rel),1e-12)));
}`,
)

/** The share of a blade's width seen across the ray (`bladeFace`), its facing `yaw` turned toward the
 *  eye by how far it is (`far`, `bladeFar`), `eye` its way to the eye and its level (`bladeToEye`):
 *  the one reading of the seeding's chance and the raster's width. TypeScript twin:
 *  `bladeSeenFace`. */
export const bladeSeenFaceWgsl = wgslFn(
  'bladeSeenFace',
  [bladeAcrossWgsl, bladeFaceWgsl],
  `fn bladeSeenFace(yaw:f32,eye:vec3f,far:f32)->f32{return bladeFace(bladeAcross(yaw,eye.xy,mix(0.2,0.8,far)),eye.xy,eye.z);}`,
)

/** The bits a record gives each of the ground normal's two octahedral cells (`bladeGroundWord`). */
export const BLADE_NORMAL_BITS = 12

/**
 * The ground under a blade in one word (`BladeRecord.normalWeight`): its unit normal `normal` on the
 * octahedron about the up axis (`octEncode` of `(x, z, y)`: a ground of any slope, a cliff's or an
 * overhang's too), each of its two cells in `BLADE_NORMAL_BITS` bits, the nearest, and the layer's
 * weight `weight` in the top byte, the nearest 255th — the clipmap holds it in bytes
 * (`groundClipmapWgsl.ts`), blended between them; it only shades the blade's canopy
 * (`bladeOcclusion`). The raster reads it back (`bladeGroundOf`). TypeScript twin:
 * `bladeGroundWord`.
 *  @internal */
export const bladeGroundWordWgsl = wgslFn(
  'bladeGroundWord',
  [octEncode],
  `fn bladeGroundWord(normal:vec3f,weight:f32)->u32{
 let cells=vec2u(saturate(octEncode(normal.xzy)*0.5+0.5)*${(1 << BLADE_NORMAL_BITS) - 1}.0+0.5);
 return cells.x|(cells.y<<${BLADE_NORMAL_BITS}u)|(u32(saturate(weight)*255.0+0.5)<<${2 * BLADE_NORMAL_BITS}u);
}`,
)

/** A blade not kept at distance `d`, its fade `fade`. TypeScript twin: `unkept`. */
const bladeUnkeptWgsl = wgslFn(
  'bladeUnkept',
  [BLADE_SEED_STRUCT_WGSL],
  `fn bladeUnkept(d:f32,fade:f32)->BladeSeed{return BladeSeed(false,vec3f(0.0),0.0,0.0,d,0.0,0u,fade,vec3f(0.0),0.0,0.0,0.0,0.0);}`,
)

/**
 * The blade at `xz` of cell `b` — of level 0, or of near level `−o`, its look's and shape's salts
 * offset by `BLADE_NEAR_SALT · o` —, at distance `d`, its share against the density `dense`, its fade
 * `fade`, or none (`kept` false): kept by the end's thinning (`bladeCullKeeps`), by the ground — no
 * hole, the layer's weight within `allowed`, its share under the weight times the density scale —;
 * its height drawn between the variety's, shared with its clump by `clumping`, lowered by the swells
 * (`variationScale`, `variationAmount`) and by the height layer's weight, none under a 255th of the
 * tallest; its width, facing, dryness and tone: never by its distance nor its level. TypeScript
 * twin: `bladeGrow`.
 */
const bladeGrowWgsl = wgslFn(
  'bladeGrow',
  [
    bladeUnkeptWgsl,
    bladeCullKeepsWgsl,
    bladeUnitWgsl,
    bladeNoiseWgsl,
    bladeClumpWgsl,
    groundAtWgsl,
  ],
  `fn bladeGrow(b:vec2i,o:i32,xz:vec2f,d:f32,dense:u32,fade:f32)->BladeSeed{
 var s=bladeUnkept(d,fade);
 let e=bladeHash(b,${BLADE_SALT.look}-${BLADE_NEAR_SALT}*o);
 if(!bladeCullKeeps(d,bladeUnit(e.x))){return s;}
 let g=groundAt(xz);
 if(g.hole||!(g.weight>uni.allowed.x&&g.weight<=uni.allowed.y)){return s;}
 if(bladeUnit(dense)>=g.weight*uni.densityScale){return s;}
 let clump=bladeHash(bladeClump(xz),${BLADE_SALT.clumpLook});
 let share=uni.clumping;
 var h=mix(uni.bladeHeight.x,uni.bladeHeight.y,mix(bladeUnit(e.z),bladeUnit(clump.x),share));
 if(uni.variationScale>0.0){h=h*(1.0-uni.variationAmount*bladeNoise(xz/uni.variationScale,${BLADE_SALT.swell}));}
 if((uni.flags&${BLADE_HEIGHT_LAYER}u)!=0u){h=h*g.heightWeight;}
 let hq=u32(saturate(h/uni.bladeHeight.y)*255.0+0.5);
 if(hq==0u){return s;}
 let f=bladeHash(b,${BLADE_SALT.shape}-${BLADE_NEAR_SALT}*o);
 let wq=f.x>>28u;
 let yaw=u32(fract(bladeUnit(clump.y)+(bladeUnit(f.y)-0.5)*(1.0-share))*256.0)&255u;
 let tone=u32(mix(bladeUnit(f.z),bladeUnit(clump.z),share)*255.0+0.5);
 let dry=saturate(uni.dryness+uni.drynessVariation*(2.0*bladeNoise(xz*${1 / BLADE_DRY_PATCH},${BLADE_SALT.dry})-1.0));
 let dq=u32(dry*15.0+0.5);
 s.kept=true;
 s.root=vec3f(xz.x,g.height,xz.y);
 s.normal=g.normal;
 s.weight=g.weight;
 s.height=f32(hq)/255.0*uni.bladeHeight.y;
 s.width=mix(uni.bladeWidth.x,uni.bladeWidth.y,f32(wq)/15.0);
 s.widen=bladeUnit(e.y);
 s.lod=bladeUnit(e.w);
 s.card=bladeUnit(f.w);
 s.tuft=f32(f.x&0xffffffu)*(1.0/16777216.0);
 s.packed=hq|(yaw<<8u)|(wq<<16u)|(dq<<20u)|(tone<<24u);
 return s;
}`,
)

/**
 * The blade of leaf `c` of level `k`, or none (`kept` false): its level-0 cell (`bladeCell`), its
 * root at the hashed point of it; kept by the rings' thinning (`bladeThinKeeps`), then grown as
 * every blade (`bladeGrow`). Every hash is the blade's own: the same blade, the same answer, whatever
 * the eye. Its host lists `groundClipmapBindings`. TypeScript twin: `bladeSeed`.
 */
export const bladeSeedWgsl = wgslFn(
  'bladeSeed',
  [bladeUnkeptWgsl, bladeCellWgsl, bladeCarriedWgsl, bladeThinKeepsWgsl, bladeGrowWgsl, RING_WGSL],
  `fn bladeSeed(c:vec2i,k:u32)->BladeSeed{
 let b=bladeCell(c,k);
 let a=bladeHash(b,${BLADE_SALT.place});
 let xz=(vec2f(b)+vec2f(bladeUnit(a.x),bladeUnit(a.y)))*uni.cell;
 let d=ringDistance(xz);
 if(!bladeThinKeeps(d,k,bladeCarried(c,k),bladeUnit(a.w))){return bladeUnkept(d,0.0);}
 return bladeGrow(b,0,xz,d,a.z,0.0);
}`,
)

/**
 * The share of near level `−o`'s own blades kept at distance `d`: the density asked there, as a
 * multiple of the variety's — `nearSpan / d`, where the ground the blades hide stays the same as the
 * eye looks steeper, coming back smoothly to 1 from `nearEnd / 2` to `nearEnd`, `nearMost` at most —
 * less the `4^(o − 1)` the levels above give, over the `3 · 4^(o − 1)` this level adds. So the
 * blades of the near rings sum to the density asked, with no step at `nearEnd` nor between levels.
 * TypeScript twin: `bladeNearShare`.
 */
const bladeNearShareWgsl = wgslFn(
  'bladeNearShare',
  [],
  `fn bladeNearShare(d:f32,o:u32)->f32{
 let asked=min(uni.nearMost,1.0+max(uni.nearSpan/d-1.0,0.0)*(1.0-smoothstep(0.5*uni.nearEnd,uni.nearEnd,d)));
 let above=exp2(2.0*f32(o)-2.0);
 return saturate((asked-above)/(3.0*above));
}`,
)

/**
 * The share of its pixels cut (`BladeSeed.fade`) of a blade of a near level's own whose hash `u`
 * (`[0, 1)`) meets the level's share `keep` (`bladeNearShare`), `1` for one not kept: `0` up to
 * `keep − f/2`, rising across a band of `f` (`BLADE_NEAR_FADE`) to `1` at `keep + f/2`, where it is
 * let go — the band's ends moving as `keep` does, so a step of the eye takes or lets go as few
 * blades. Where the band passes an end of the hashes it is cut there, its share at that end raised
 * (under `f/2`) or lowered (over `1 − f/2`) by what keeps the level's drawn shares, summed over the
 * hashes, at `keep` exactly: none where `keep` is 0, every blade whole where it is 1, its levels
 * summing to the density asked. TypeScript twin: `bladeNearFade`.
 *  @internal */
export const bladeNearFadeWgsl = wgslFn(
  'bladeNearFade',
  [],
  `fn bladeNearFade(keep:f32,u:f32)->f32{
 let lo=max(keep-${BLADE_NEAR_FADE / 2},0.0);
 let hi=min(keep+${BLADE_NEAR_FADE / 2},1.0);
 if(u>=hi){return 1.0;}
 if(u<lo){return 0.0;}
 let start=select(0.0,1.0-2.0*keep/hi,keep<${BLADE_NEAR_FADE / 2});
 let stop=select(1.0,2.0*(1.0-keep)/(1.0-lo),keep>${1 - BLADE_NEAR_FADE / 2});
 return start+(stop-start)*((u-lo)/(hi-lo));
}`,
)

/**
 * The blade of leaf `c` of near level `−j`, or none: from its level-0 cell down, each finer cell
 * carries the blade above it where that blade's root lies in it — read in the top bits of its place's
 * hash, exactly —, or else holds its own; a blade of level 0 is `bladeSeed`'s, the same in every
 * word. A blade of near level `−o`'s own stands at the hashed point of its cell (`cell / 2^o`), its
 * salts offset by `BLADE_NEAR_SALT · o`, kept by its hash against its level's share
 * (`bladeNearShare`), its pixels cut as it nears that share (`bladeNearFade`), and grown as every
 * blade (`bladeGrow`). TypeScript twin: `bladeNearSeed`.
 */
const bladeNearSeedWgsl = wgslFn(
  'bladeNearSeed',
  [bladeSeedWgsl, bladeUnkeptWgsl, bladeNearShareWgsl, bladeNearFadeWgsl, bladeGrowWgsl, RING_WGSL],
  `fn bladeNearSeed(c:vec2i,j:u32)->BladeSeed{
 var o=0u;
 var b=c>>vec2u(j);
 var a=bladeHash(b,${BLADE_SALT.place});
 for(var i=1u;i<=j;i++){
  let f=c>>vec2u(j-i);
  let n=i-o;
  let at=(b<<vec2u(n))+vec2i(vec2u(a.x>>(32u-n),a.y>>(32u-n)));
  if(any(at!=f)){o=i;b=f;a=bladeHash(b,${BLADE_SALT.place}-${BLADE_NEAR_SALT}*i32(i));}
 }
 if(o==0u){return bladeSeed(b,0u);}
 let xz=(vec2f(b)+vec2f(bladeUnit(a.x),bladeUnit(a.y)))*(uni.cell*exp2(-f32(o)));
 let d=ringDistance(xz);
 let fade=bladeNearFade(bladeNearShare(d,o),bladeUnit(a.w));
 if(fade>=1.0){return bladeUnkept(d,1.0);}
 return bladeGrow(b,i32(o),xz,d,a.z,fade);
}`,
)

/** The blade of leaf `c` of level `k`, a near level's (`bladeNearSeed`) or another's (`bladeSeed`).
 *  @internal */
export const bladeLevelSeedWgsl = wgslFn(
  'bladeLevelSeed',
  [bladeSeedWgsl, bladeNearSeedWgsl],
  `fn bladeLevelSeed(c:vec2i,k:i32)->BladeSeed{
 if(k<0){return bladeNearSeed(c,u32(-k));}
 return bladeSeed(c,u32(k));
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
 * Whether the box `[lo, hi]` of the terrain's local metres lies wholly inside every frustum plane:
 * its corner nearest each plane in front of it by a margin of `2⁻¹⁶` of its largest coordinate and a
 * metre, past the rounding of any box within it — a blade's (`bladeRange`), whose roots and reach
 * the binary32 computes apart — so `bladeBoxOutside` holds such a box outside none. TypeScript
 * twin: `bladeBoxInside`.
 */
const bladeBoxInsideWgsl = wgslFn(
  'bladeBoxInside',
  [],
  `fn bladeBoxInside(lo:vec3f,hi:vec3f)->bool{
 let a=lo-uni.eye;
 let b=hi-uni.eye;
 let m=max(max(abs(lo),abs(hi)),abs(uni.eye));
 let margin=(1.0+max(m.x,max(m.y,m.z)))*${2 ** -16};
 for(var i=0;i<6;i++){
  let n=uni.planes[i];
  if(dot(n.xyz,select(b,a,n.xyz>vec3f(0.0)))+n.w<margin){return false;}
 }
 return true;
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
 * Whether the tile of `BLADE_TILE`² cells of level `k` — a near level under 0 — from cell `first` may
 * hold a drawn blade, 0 where it may not, and whether its every blade's box lies inside the frustum
 * (`BLADE_TILE_INSIDE`, else 1): one of its cells may be a leaf — not all opened, the parents not all past ring
 * `k`, the ancestors its cells share opened (`bladeTileOpen`) —, it lies before
 * `end`, the layer may weigh more there than the least it grows at (`bladeTileGround`), and its box —
 * the cells, the reach of a blade about them, the ground under the tile to its highest blade — is
 * neither outside the frustum nor hidden by the pyramid, its tallest blade rising by the terrain's
 * rise (`UndersideBlock`, as `bladeUnderObject` reads it); the box over the terrain's whole ground
 * tested first, outside the frustum, before the clipmap is read; and, the objects' undersides bound
 * (`BLADE_UNDERSIDE`), not every root of it under an object lower than it (`undersideTileClears`).
 * Inside: the box the tile is shown by, its top the highest ground's under it and a whole blade's
 * height, the terrain's rise or not, holds each of its blades' (`bladeRange`'s), inside every plane
 * (`bladeBoxInside`). Its host lists `undersideBindings`. TypeScript twin: `bladeTileCull`.
 *  @internal */
export const bladeTileCullWgsl = wgslFn(
  'bladeTileCull',
  [
    RING_WGSL,
    bladeTileOpenWgsl,
    bladeTileGroundWgsl,
    bladeBoxOutsideWgsl,
    bladeBoxInsideWgsl,
    bladeBoxHiddenWgsl,
    undersideTileClearsWgsl,
  ],
  `fn bladeTileCull(k:i32,first:vec2i)->u32{
 let s=uni.cell*exp2(f32(k));
 let lo=vec2f(first)*s;
 let hi=lo+${BLADE_TILE}.0*s;
 let clo=lo+0.5*s;
 let chi=hi-0.5*s;
 let e=uni.eye.xz;
 let nearest=ringDistance(clamp(e,clo,chi));
 let farthest=ringDistance(select(clo,chi,abs(chi-e)>abs(clo-e)));
 if(k>-i32(uni.fine)&&farthest<ringRadius(k-1)){return 0u;}
 if(nearest-s>=ringRadius(k)){return 0u;}
 if(!bladeTileOpen(k,first)){return 0u;}
 if(ringDistance(clamp(e,lo,hi))>=uni.end){return 0u;}
 let reach=uni.bladeHeight.y+uni.bladeWidth.y;
 let tall=uni.bladeHeight.y*undersideBlock.texel.y;
 if(bladeBoxOutside(vec3f(lo.x-reach,uni.ground.x,lo.y-reach),vec3f(hi.x+reach,uni.ground.y+tall,hi.y+reach))){return 0u;}
 let g=bladeTileGround(lo,hi);
 if(g.x<=uni.allowed.x){return 0u;}
 if((uni.flags&${BLADE_UNDERSIDE}u)!=0u&&undersideTileClears(lo,hi,g.y)){return 0u;}
 let blo=vec3f(lo.x-reach,g.y,lo.y-reach);
 let bhi=vec3f(hi.x+reach,g.z+tall,hi.y+reach);
 if(bladeBoxOutside(blo,bhi)){return 0u;}
 if(bladeBoxHidden(blo,bhi)){return 0u;}
 return select(1u,${BLADE_TILE_INSIDE}u,bladeBoxInside(blo,vec3f(bhi.x,g.z+max(tall,uni.bladeHeight.y),bhi.z)));
}`,
)

/** Whether the tile of level `k` from cell `first` may hold a drawn blade (`bladeTileCull`).
 *  TypeScript twin: `bladeTileShown`.
 *  @internal */
export const bladeTileShownWgsl = wgslFn(
  'bladeTileShown',
  [bladeTileCullWgsl],
  `fn bladeTileShown(k:i32,first:vec2i)->bool{return bladeTileCull(k,first)!=0u;}`,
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

/** Whether blade `s` is drawn in the fifth range (`BLADE_DITHER_RANGE`): a near blade coming or
 *  going, its share `BladeSeed.fade` above 0. TypeScript twin: `bladeDithers`. */
const bladeDithersWgsl = wgslFn(
  'bladeDithers',
  [BLADE_SEED_STRUCT_WGSL],
  `fn bladeDithers(s:BladeSeed)->bool{return s.fade>0.0;}`,
)

/**
 * The range blade `s` is drawn in — 0, 1, 2, 3 for 13, 9, 5, 3 vertices —, or `BLADE_NONE`: none
 * outside the frustum or hidden by the pyramid, the box of its reach about its root tested — the
 * frustum not where its tile's box lies inside it (`inside`, `BLADE_TILE_INSIDE`), which holds it —;
 * its size in pixels at its depth picks the range (`BLADE_LOD_PIXELS`, the last step by its own
 * share, `BLADE_LOD_SPREAD`).
 *
 * The width seen: a blade is a flat leaf whose width `w` pixels (`wide`) shows across the ray by
 * the share `f` of its width's axis square to it (`bladeFace`) — `f` falls toward its least as its
 * leaf turns its edge to the eye —, so it covers `w · f` pixels of each row it crosses. Where that is
 * under `BLADE_MIN_PIXELS` (`m`), it is kept with the chance `w · f / m` — kept while its own hash
 * `widen`, fixed for the blade, is under it — and the raster draws it `m` pixels wide across the ray
 * (`bladeVertex`): its expected coverage, `(w f / m) · m = w f`, is its own, its neighbours' summed
 * the same over any patch, and none of the blades seen by their edge, a sliver under a pixel which
 * the raster would hit or miss pixel by pixel, is drawn so. `f` is read from the eye's place, the
 * blade's facing and its width in pixels — the axis turned toward the eye by how far the blade is
 * (`bladeFar`), as the raster turns it —: the view's way enters it only through that width, by the
 * depth, as it always entered the thin blades' chance; at a given width a turning camera keeps or
 * drops no blade by `f`. The share falls as the blade turns or narrows and `widen` is the blade's
 * own, so the blades kept at a narrower seen width are among those kept at a wider: as the eye
 * moves, blades come and go one by one. A blade face on (`f` 1) is kept as a thin one always was, with the chance of its width.
 * `f` is read in the world's frame, the raster's (`bladeToEye`, `bladeSeenFace`): a terrain turned
 * or stretched keeps the blades the raster's width covers.
 *
 * The tufts (`BLADE_CARDS`): a blade under `BLADE_CARD_PIXELS[0]` goes to one by its share `card`,
 * one in `BLADE_TUFT` drawn as its card, the others not — but a near blade coming or going
 * (`bladeDithers`), which the fifth range draws alone: one in four of them would else be drawn, as
 * a blade, never as a tuft. TypeScript twin: `bladeRange`.
 *  @internal */
export const bladeRangeWgsl = wgslFn(
  'bladeRange',
  [
    BLADE_SEED_STRUCT_WGSL,
    bladeBoxOutsideWgsl,
    bladeBoxHiddenWgsl,
    bladeFarWgsl,
    bladeToEyeWgsl,
    bladeSeenFaceWgsl,
    bladeDithersWgsl,
  ],
  `fn bladeRange(s:BladeSeed,inside:bool)->u32{
 let reach=s.height+s.width;
 let lo=s.root-vec3f(reach,0.0,reach);
 let hi=s.root+vec3f(reach,s.height,reach);
 if((!inside&&bladeBoxOutside(lo,hi))||bladeBoxHidden(lo,hi)){return ${BLADE_NONE}u;}
 let pixels=uni.focal/max(dot(s.root-uni.eye,uni.forward),uni.near);
 let tall=s.height*pixels;
 let wide=s.width*pixels;
 // Its root from the eye in the world's metres, as the raster reads its way to the eye (bladeRootOf).
 let d=s.root-uni.eye;
 let rel=uni.axes[0].xyz*d.x+uni.axes[1].xyz*d.y+uni.axes[2].xyz*d.z;
 let yaw=f32((s.packed>>8u)&255u)*${TAU / 256};
 let seen=wide*bladeSeenFace(yaw,bladeToEye(rel),bladeFar(wide));
 if(seen<${BLADE_MIN_PIXELS}.0&&s.widen>=seen/${BLADE_MIN_PIXELS}.0){return ${BLADE_NONE}u;}
 // A tuft takes the blades kept, its silhouettes as wide as theirs would be drawn (tuftVertex);
 // never a blade coming or going, drawn alone in the fifth range.
 let cards=(uni.flags&${BLADE_CARDS}u)!=0u;
 if(cards&&!bladeDithers(s)&&s.card<saturate((${BLADE_CARD_PIXELS[0]}.0-tall)*${1 / (BLADE_CARD_PIXELS[0] - BLADE_CARD_PIXELS[1])})){
  return select(${BLADE_NONE}u,${BLADE_ONE_TRIANGLE_RANGE}u,s.tuft<${1 / BLADE_TUFT});
 }
 if(tall>=${BLADE_LOD_PIXELS[0]}.0){return 0u;}
 if(tall>=${BLADE_LOD_PIXELS[1]}.0){return 1u;}
 if(cards||tall>=${BLADE_LOD_PIXELS[2]}.0*(${1 - BLADE_LOD_SPREAD}+${2 * BLADE_LOD_SPREAD}*s.lod)){return 2u;}
 return ${BLADE_ONE_TRIANGLE_RANGE}u;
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
 * the ground's (`bladeFade`, or the near rings' fade, `BladeSeed.fade`, the more). A blade of the
 * fifth range (`bladeDithers`) holds two shares in that top byte, fifteenths each: the share of it
 * not yet drawn (`BladeSeed.fade`, its pixels cut) in the high four bits, its colour's toward the
 * ground's by the thinning to the end (`bladeFade`) in the low four — read as one share where the
 * fifth range had no room left. Its host binds `groundAlbedo` and the depth (`hizDepthWgsl`).
 *  @internal */
export const bladeTintWgsl = wgslFn(
  'bladeTint',
  [
    BLADE_SEED_STRUCT_WGSL,
    bladeClipWgsl,
    ndcToPixel,
    bladeFadeWgsl,
    bladePackTintWgsl,
    bladeDithersWgsl,
  ],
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
 if(bladeDithers(s)){
  let q=vec2u(vec2f(saturate(s.fade),saturate(bladeFade(s.distance)))*15.0+0.5);
  return (bladePackTint(colour,0.0)&0xffffffu)|(((q.x<<4u)|q.y)<<24u);
 }
 return bladePackTint(colour,max(bladeFade(s.distance),s.fade));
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

/** The first record of range `r` of the four (`BladeSeedUni.ranges`): the one-triangle range's at
 *  0, the others' at `ranges[r]`. TypeScript twin: `bladeRangeBase`. */
const bladeRangeBaseWgsl = wgslFn(
  'bladeRangeBase',
  [],
  `fn bladeRangeBase(r:u32)->u32{return select(uni.ranges[min(r,${BLADE_ONE_TRIANGLE_RANGE - 1}u)],0u,r==${BLADE_ONE_TRIANGLE_RANGE}u);}`,
)

/** The record past range `r` of the four: the next range's first, the one-triangle range's
 *  `ranges[0]`. TypeScript twin: `bladeRangeEnd`. */
const bladeRangeEndWgsl = wgslFn(
  'bladeRangeEnd',
  [],
  `fn bladeRangeEnd(r:u32)->u32{return uni.ranges[select(r+1u,0u,r==${BLADE_ONE_TRIANGLE_RANGE}u)];}`,
)

/**
 * The place `count` blades of the nearest range take in its room, from its base: their first, an
 * offset of the counter `counters[1]`, or `BLADE_NO_RECORD` where the room has not that many left.
 * The room's places are counted either way in one counter (`BLADE_NEAR_TAKEN`), the blades its
 * workgroups place from its base and the surplus the others place from its top (`bladeSpill`): each
 * takes its places there first, and places only where they all lie within the room, so the two
 * never write one record, whatever the order. A block the room cannot hold counts none of its
 * places — taken by a compare-exchange only where they all fit —, so a smaller one after it still
 * takes what is left. TypeScript twin: `bladeNearest`.
 *  @internal */
export const bladeNearestWgsl = wgslFn(
  'bladeNearest',
  [],
  `fn bladeNearest(count:u32)->u32{
 let room=uni.ranges[1]-uni.ranges[0];
 var taken=atomicLoad(&counters[${BLADE_NEAR_TAKEN}]);
 while(taken<=room&&count<=room-taken){
  let held=atomicCompareExchangeWeak(&counters[${BLADE_NEAR_TAKEN}],taken,taken+count);
  if(held.exchanged){return atomicAdd(&counters[1],count);}
  taken=held.old_value;
 }
 return ${BLADE_NO_RECORD}u;
}`,
)

/** A place of range `r` (1, 2 or 3) taken by a surplus blade, one at a time from its counter, or
 *  `BLADE_NO_RECORD` where its room is full. TypeScript twin: `bladeSpillInto`. */
const bladeSpillIntoWgsl = wgslFn(
  'bladeSpillInto',
  [bladeRangeBaseWgsl, bladeRangeEndWgsl],
  `fn bladeSpillInto(r:u32)->u32{
 let p=bladeRangeBase(r)+atomicAdd(&counters[1u+r],1u);
 return select(${BLADE_NO_RECORD}u,p,p<bladeRangeEnd(r));
}`,
)

/**
 * The record a surplus blade of range `range` is written at, its own range full: the nearest
 * range's to the middle's, then the farthest's, then the one-triangle range's; the middle's to the
 * farthest's; the farthest's to the middle's; the one-triangle range's to the farthest's, then the
 * middle's — a blade drawn with the nearest count of vertices that has room, more rather than
 * fewer, a place of that range's counter taken one at a time (`bladeSpillInto`). The surplus of all
 * but the nearest then takes the nearest range's room from its top down (`BLADE_TOP_COUNTER`), a
 * place counted with its own blades' (`BLADE_NEAR_TAKEN`, `bladeNearest`) and taken only within the
 * room: the two sides never meet, and the nearest's own blades, placed in blocks from its base in
 * no fixed order, keep their range while the four rooms hold every blade; the middle's and the
 * farthest's last the one-triangle range's room, drawn rather than lost. `BLADE_NO_RECORD` once no
 * room is left. A variety sown with tufts (`BLADE_CARDS`) holds its cards in that room alone: their
 * surplus takes no blade's place, where it would be drawn as one blade for `BLADE_TUFT`, and no
 * blade's surplus takes theirs — the room is made for every card the rings may ask
 * (`bladeOneTriangleRecords`). TypeScript twin: `bladeSpill`.
 *  @internal */
export const bladeSpillWgsl = wgslFn(
  'bladeSpill',
  [bladeSpillIntoWgsl],
  `fn bladeSpill(range:u32)->u32{
 let cards=(uni.flags&${BLADE_CARDS}u)!=0u;
 if(cards&&range==${BLADE_ONE_TRIANGLE_RANGE}u){return ${BLADE_NO_RECORD}u;}
 var p=${BLADE_NO_RECORD}u;
 if(range==${BLADE_ONE_TRIANGLE_RANGE}u){p=bladeSpillInto(2u);}
 if(p==${BLADE_NO_RECORD}u&&range!=1u){p=bladeSpillInto(1u);}
 if(p==${BLADE_NO_RECORD}u&&range<2u){p=bladeSpillInto(2u);}
 if(p==${BLADE_NO_RECORD}u&&range!=0u&&atomicAdd(&counters[${BLADE_NEAR_TAKEN}],1u)<uni.ranges[1]-uni.ranges[0]){
  p=uni.ranges[1]-1u-atomicAdd(&counters[${BLADE_TOP_COUNTER}],1u);
 }
 if(p==${BLADE_NO_RECORD}u&&range!=${BLADE_ONE_TRIANGLE_RANGE}u&&!cards){p=bladeSpillInto(${BLADE_ONE_TRIANGLE_RANGE}u);}
 return p;
}`,
)

/**
 * The record a blade of range `range` is written at, its place `at` among the records taken by its
 * workgroup's share of the range's counter: there while the range has room; past it, a surplus
 * (`bladeSpill`). However the workgroups interleave, each range's count is its own blades and the
 * others' surplus: the draws draw as many of each (`bladeDrawArgs`); the nearest range's blades keep
 * it while its room holds them (`bladeNearest`). TypeScript twin: `bladePlace`.
 *  @internal */
export const bladePlaceWgsl = wgslFn(
  'bladePlace',
  [bladeSpillWgsl, bladeRangeEndWgsl],
  `fn bladePlace(range:u32,at:u32)->u32{
 if(at<bladeRangeEnd(range)){return at;}
 return bladeSpill(range);
}`,
)

/**
 * The record a blade of the fifth range is written at, `range` the one its size asks, `at` its
 * place among those its workgroup took in a block of the fifth's counter: there while the room
 * holds it; past it, a place of its own range taken alone — the nearest's counted as its own
 * blades' are (`bladeNearest`), a surplus where none is left (`bladeSpill`) —, drawn there in the
 * ground's colour by its share (`bladeTint`). TypeScript twin: `bladeDitherPlace`.
 *  @internal */
export const bladeDitherPlaceWgsl = wgslFn(
  'bladeDitherPlace',
  [bladePlaceWgsl, bladeNearestWgsl, bladeRangeBaseWgsl],
  `fn bladeDitherPlace(range:u32,at:u32)->u32{
 if(at<uni.ditherEnd){return at;}
 if(range==0u){
  let first=bladeNearest(1u);
  if(first==${BLADE_NO_RECORD}u){return bladeSpill(0u);}
  return uni.ranges[0]+first;
 }
 return bladePlace(range,bladeRangeBase(range)+atomicAdd(&counters[1u+range],1u));
}`,
)

/**
 * THE SEEDING'S TWO PASSES, one program:
 *  - `bladeTiles`, a thread a tile of every ring (`(rings + fine) · tileSide²`, a count fixed by the
 *    rings alone): the tiles that may hold a drawn blade (`bladeTileCull`) listed, `slot << 16 | rank`
 *    (`ringLevel`), `BLADE_TILE_INSIDE_BIT` set where its every blade lies inside the frustum;
 *  - `bladeCells`, a workgroup a listed tile (`dispatchWorkgroupsIndirect`), a thread a cell: the
 *    leaves' blades (`bladeLeaf`, `bladeLevelSeed`) that are drawn (`bladeRange`), each workgroup placing
 *    its blades of each range with one atomic of the counters — the nearest's through
 *    `bladeNearest` —, written from the range's base (`ranges`), a range's surplus passed to the
 *    others (`bladePlace`); a near blade coming or going (`bladeDithers`) placed in the fifth range
 *    so too, alone past its room (`bladeDitherPlace`).
 * A rejection of a blade by what stands on the ground goes in `bladeCells` with the others, before
 * `bladeRange`: a blade dropped there takes no place.
 */
export const BLADE_SEED_WGSL = wgslProgram(
  `var<workgroup> rangeCount:array<atomic<u32>,${BLADE_DITHER_RANGE + 1}>;
var<workgroup> rangeFirst:array<u32,${BLADE_DITHER_RANGE + 1}>;
@compute @workgroup_size(WORKGROUP_THREADS) fn bladeTiles(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let i=flatIndex(id,n,WORKGROUP_THREADS);
 let side=uni.tileSide*uni.tileSide;
 let r=i/side;
 if(r>=uni.rings+uni.fine){return;}
 let j=i-r*side;
 let first=uni.ringOrigin[r].xy+vec2i(i32(j%uni.tileSide),i32(j/uni.tileSide))*${BLADE_TILE};
 let cull=bladeTileCull(ringLevel(r),first);
 if(cull==0u){return;}
 tiles[atomicAdd(&counters[0],1u)]=(r<<16u)|j|select(0u,${BLADE_TILE_INSIDE_BIT}u,cull==${BLADE_TILE_INSIDE}u);
}
@compute @workgroup_size(${BLADE_TILE},${BLADE_TILE}) fn bladeCells(@builtin(workgroup_id) block:vec3u,@builtin(num_workgroups) blocks:vec3u,@builtin(local_invocation_id) local:vec3u,@builtin(local_invocation_index) lane:u32){
 if(lane<${BLADE_DITHER_RANGE + 1}u){atomicStore(&rangeCount[lane],0u);}
 workgroupBarrier();
 let rank=flatIndex(block,blocks,1u);
 var range=${BLADE_NONE}u;
 var record=BladeRecord(0.0,0.0,0u,0u,0.0,0u);
 var slot=0u;
 var dither=false;
 if(rank<atomicLoad(&counters[0])){
  let tile=tiles[rank];
  let r=tile>>16u;
  let k=ringLevel(r);
  let j=tile&${BLADE_TILE_INSIDE_BIT - 1}u;
  let c=uni.ringOrigin[r].xy+vec2i(i32(j%uni.tileSide),i32(j/uni.tileSide))*${BLADE_TILE}+vec2i(local.xy);
  if(bladeLeaf(c,k)){
   let s=bladeLevelSeed(c,k);
   if(s.kept&&!bladeCleared(s)){
    range=bladeRange(s,(tile&${BLADE_TILE_INSIDE_BIT}u)!=0u);
    if(range<${BLADE_NONE}u){
     record=BladeRecord(s.root.x,s.root.z,s.packed,bladeTint(s),s.root.y,bladeGroundWord(s.normal,s.weight));
     dither=bladeDithers(s);
     slot=atomicAdd(&rangeCount[select(range,${BLADE_DITHER_RANGE}u,dither)],1u);
    }
   }
  }
 }
 workgroupBarrier();
 if(lane<${BLADE_DITHER_RANGE + 1}u){
  let count=atomicLoad(&rangeCount[lane]);
  if(count==0u){rangeFirst[lane]=0u;}
  else if(lane==0u){rangeFirst[0]=bladeNearest(count);}
  else if(lane==${BLADE_DITHER_RANGE}u){rangeFirst[lane]=atomicAdd(&counters[${BLADE_DITHER_COUNTER}],count);}
  else{rangeFirst[lane]=atomicAdd(&counters[1u+lane],count);}
 }
 workgroupBarrier();
 if(range<${BLADE_NONE}u){
  var at=0u;
  if(dither){at=bladeDitherPlace(range,uni.ranges[3]+rangeFirst[${BLADE_DITHER_RANGE}]+slot);}
  else if(range==0u&&rangeFirst[0]==${BLADE_NO_RECORD}u){at=bladeSpill(0u);}
  else{at=bladePlace(range,bladeRangeBase(range)+rangeFirst[range]+slot);}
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
    bladeTileCullWgsl,
    bladeLeafWgsl,
    bladeLevelSeedWgsl,
    bladeClearedWgsl,
    bladeRangeWgsl,
    bladeTintWgsl,
    bladeGroundWordWgsl,
    bladePlaceWgsl,
    bladeNearestWgsl,
    bladeDithersWgsl,
    bladeDitherPlaceWgsl,
    bladeRangeBaseWgsl,
  ],
)

/** The bindings of the arguments' program: the uniform, the counters, the arguments. */
export const BLADE_ARGS_BINDINGS = { uni: 0, counters: 1, args: 2 } as const

/**
 * THE SEEDING'S ARGUMENTS, a thread each: `bladeTileArgs` the second pass's dispatch over the
 * listed tiles, in rows (`groupGrid`); `bladeDrawArgs` the seven draws', each its range's vertices
 * (`BLADE_LOD_VERTICES`, the fifth and the sixth the nearest's, the seventh a card's) and its blades
 * — the placed ones, no more than its room; the sixth's, the surplus in the nearest range's room
 * from its top, no more than its own blades leave; the one-triangle range's room drawn as cards
 * alone where the variety draws tufts (`BLADE_CARDS`) —, from vertex 0 and instance 0: a draw reads
 * its range's base in the uniform, never a first instance.
 */
export const BLADE_ARGS_WGSL = wgslProgram(
  `@group(0) @binding(${BLADE_ARGS_BINDINGS.counters}) var<storage,read> counters:array<u32,${BLADE_COUNTERS}>;
@group(0) @binding(${BLADE_ARGS_BINDINGS.args}) var<storage,read_write> args:array<u32,${BLADE_ARGS_WORDS}>;
@compute @workgroup_size(1) fn bladeTileArgs(){
 let g=groupGrid(counters[0]);
 writeIndirectArgs(0u,g.x,g.y,1u);
}
@compute @workgroup_size(1) fn bladeDrawArgs(){
 let vertices=vec4u(${BLADE_LOD_VERTICES.join('u,')}u);
 let cards=(uni.flags&${BLADE_CARDS}u)!=0u;
 for(var r=0u;r<${BLADE_LOD_RANGES}u;r++){
  let placed=min(counters[1u+r],bladeRangeEnd(r)-bladeRangeBase(r));
  drawArgs(r,vertices[r],select(placed,0u,cards&&r==${BLADE_ONE_TRIANGLE_RANGE}u));
 }
 drawArgs(${BLADE_CARD_RANGE}u,${BLADE_CARD_VERTICES}u,select(0u,min(counters[4],uni.ranges[0]),cards));
 drawArgs(${BLADE_DITHER_RANGE}u,vertices[0],min(counters[${BLADE_DITHER_COUNTER}],uni.ditherEnd-uni.ranges[3]));
 let room=uni.ranges[1]-uni.ranges[0];
 drawArgs(${BLADE_TOP_RANGE}u,vertices[0],min(counters[${BLADE_TOP_COUNTER}],room-min(counters[1],room)));
}
fn drawArgs(r:u32,vertices:u32,instances:u32){
 let a=3u+4u*r;
 args[a]=vertices;
 args[a+1u]=instances;
 args[a+2u]=0u;
 args[a+3u]=0u;
}`,
  [
    seedUniform(BLADE_ARGS_BINDINGS.uni),
    GROUP_GRID_WGSL,
    indirectArgsWgsl('args'),
    bladeRangeBaseWgsl,
    bladeRangeEndWgsl,
  ],
)
