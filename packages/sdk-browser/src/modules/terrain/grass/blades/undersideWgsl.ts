import { lerp, wrap } from '../../../../../../math/src/scalar/reals.ts'
import { wgslBlock, wgslFn, wgslStruct } from '../../../../../../math/src/wgsl/decl.ts'
import {
  COMPUTE,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../../gpu/core/computeBindings.ts'

/**
 * THE UNDERSIDES OF THE OBJECTS ABOVE THE GROUND, AS THE BLADES' SEEDING READS THEM (`underside.ts`
 * writes them): the objects that clear the grass under them seen from below, orthographic, in the
 * terrain's local metres. `UNDERSIDE_LEVELS` nested levels of `UNDERSIDE_SIDE`² texels about the
 * eye, level `l`'s texel `UNDERSIDE_TEXEL · 2^l` metres a side, each level's window following the
 * eye by whole texels as the ground clipmap's does (`groundClipmap.ts`), toric. A texel holds:
 *  - `heights` (r32float): the lowest point of the objects over its square — a lower bound of
 *    every triangle's height there —, `UNDERSIDE_NONE` where none lies over it;
 *  - `edges` (r8snorm): the signed distance from its centre to the outline the objects cover seen
 *    from above, positive outside, in `UNDERSIDE_EDGE` texels (held from −1 to 1), never 0 once
 *    drawn: at least a 127th inside, a 127th outside — read bilinearly between four centres it
 *    places an outline within the texel, which the texel's size alone would not —; 0 a texel not
 *    drawn yet, or forgotten where what it held is no longer so (`underside.ts`): read as unknown,
 *    the point read at the next level that knows it;
 *  - `blocks` (r32float, `UNDERSIDE_BLOCK_SIDE`² a layer, a block's index modulo its side): over
 *    each block of `UNDERSIDE_BLOCK`² texels, their highest `heights` where every centre of the
 *    block and of the ring of texels about it is covered — known, and inside —, `UNDERSIDE_NONE`
 *    otherwise.
 * A blade is not sown where the outline holds its root and the objects come lower than its tip
 * (`bladeUnderObject`); a tile of the first pass is not where every root it holds is so for any
 * blade (`undersideTileClears`). Every read is a load: no sampler, no filtering format asked.
 */

/** Texels a side of a level. */
export const UNDERSIDE_SIDE = 256
/** Levels of the map: level `l` a texel of `UNDERSIDE_TEXEL · 2^l` metres; the eight reach 1 024 m
 *  from the eye along an axis. */
export const UNDERSIDE_LEVELS = 8
/** Metres a side of a texel of level 0, the terrain's local metres. */
export const UNDERSIDE_TEXEL = 1 / 16
/** Texels the signed distance of `edges` holds at most, inside and outside. */
export const UNDERSIDE_EDGE = 1
/** Texels a side of a block (`blocks`), a power of two: half a metre at level 0, so that a tile of
 *  the seeding's first pass — some 50 texels at the level it is read at — spans 8 at most. */
const UNDERSIDE_BLOCK_SHIFT = 3
export const UNDERSIDE_BLOCK = 1 << UNDERSIDE_BLOCK_SHIFT
/** Blocks a side a tile may span to be cleared whole (`undersideTileClears`). */
const UNDERSIDE_TILE_BLOCKS = 8
/** Blocks a side of a level's `blocks`: a level's window meets 33 blocks at most, each at its own
 *  place, its index modulo this. */
export const UNDERSIDE_BLOCK_SIDE = UNDERSIDE_SIDE / UNDERSIDE_BLOCK + 1
/** The height of no object: over nothing, under nothing. */
export const UNDERSIDE_NONE = 1e30
/** Bytes of the map's block: an origin a level (four words), then the texel and the rise (four
 *  floats). */
export const UNDERSIDE_BLOCK_BYTES = 16 * UNDERSIDE_LEVELS + 16

const CONSTS_WGSL = wgslBlock(
  'UNDERSIDE_CONSTS',
  [],
  `const UNDERSIDE_SIDE=${UNDERSIDE_SIDE};
const UNDERSIDE_LEVELS=${UNDERSIDE_LEVELS};
const UNDERSIDE_BLOCK_SIDE=${UNDERSIDE_BLOCK_SIDE};`,
)

/** The map's block: each level's origin, its window's least texel along x then z (`xy`, the rest
 *  unread), the texel of level 0 in metres (`texel.x`) and the rise (`texel.y`): the terrain's
 *  local metres up a blade's height rises by, a blade's height told in the seeding's metres
 *  (`localBlades`: the least scale's) and standing up in the world — 1 where the terrain is not
 *  stretched. */
const UNDERSIDE_BLOCK_WGSL = wgslStruct(
  'UndersideBlock',
  [],
  `struct UndersideBlock{origin:array<vec4i,${UNDERSIDE_LEVELS}>,texel:vec4f}`,
)

/** The bindings of the map's four resources from binding `first` of group `group` — the block
 *  `undersideBlock`, the lowest heights `undersideHeights`, the edges `undersideEdges`, the blocks
 *  `undersideBlocks` —, that the functions below read; one block a placement, made once. */
const bindingBlocks = new Map<string, ReturnType<typeof wgslBlock>>()
export function undersideBindings(group: number, first: number) {
  const key = `${group}_${first}`
  let block = bindingBlocks.get(key)
  if (!block)
    bindingBlocks.set(
      key,
      (block = wgslBlock(
        'UNDERSIDE_BINDINGS',
        [UNDERSIDE_BLOCK_WGSL],
        `@group(${group}) @binding(${first}) var<uniform> undersideBlock:UndersideBlock;
@group(${group}) @binding(${first + 1}) var undersideHeights:texture_2d_array<f32>;
@group(${group}) @binding(${first + 2}) var undersideEdges:texture_2d_array<f32>;
@group(${group}) @binding(${first + 3}) var undersideBlocks:texture_2d_array<f32>;`,
      )),
    )
  return block
}

/** The layout entries of `undersideBindings(group, first)`, seen by `visibility` (the compute
 *  stage by default). */
export const undersideLayoutEntries = (first: number, visibility = COMPUTE) => [
  computeUniformEntry(first, { minBindingSize: UNDERSIDE_BLOCK_BYTES }, visibility),
  computeTextureEntry(first + 1, 'unfilterable-float', '2d-array', visibility),
  computeTextureEntry(first + 2, 'unfilterable-float', '2d-array', visibility),
  computeTextureEntry(first + 3, 'unfilterable-float', '2d-array', visibility),
]

/** Where a point lies in the map (`undersidePlaceAt`): the first of the four texel centres about
 *  it (`cell`), its place between them (`fraction`, 0 to 1 along x and z), and the level; -1 past
 *  the coarsest window. */
const UNDERSIDE_PLACE_WGSL = wgslStruct(
  'UndersidePlace',
  [],
  `struct UndersidePlace{cell:vec2i,fraction:vec2f,level:i32}`,
)

/** Texel `c`'s place in its level's layer, `c` modulo the side for any sign. */
const undersideTexel = wgslFn(
  'undersideTexel',
  [CONSTS_WGSL],
  `fn undersideTexel(c:vec2i)->vec2i{return c&vec2i(UNDERSIDE_SIDE-1);}`,
)

/** Where `p` (the terrain's local metres) lies at the finest level from `first` whose window holds
 *  the four texel centres about it (`UndersidePlace`). Its host lists `undersideBindings`.
 *  TypeScript twin: `undersidePlaceAt`.
 *  @internal */
export const undersidePlaceAtWgsl = wgslFn(
  'undersidePlaceAt',
  [UNDERSIDE_PLACE_WGSL, CONSTS_WGSL],
  `fn undersidePlaceAt(p:vec2f,first:i32)->UndersidePlace{
 for(var l=first;l<UNDERSIDE_LEVELS;l++){
  let s=undersideBlock.texel.x*exp2(f32(l));
  let q=p/s-0.5;
  let c=floor(q);
  let i=vec2i(c);
  let o=undersideBlock.origin[l].xy;
  if(all(i>=o)&&all(i+1<o+UNDERSIDE_SIDE)){return UndersidePlace(i,q-c,l);}
 }
 return UndersidePlace(vec2i(0,0),vec2f(0.0,0.0),-1);
}`,
)

/**
 * Whether an object stands over the root `p` (the terrain's local metres, at height `root`) lower
 * than the tip of a blade `height` tall in the seeding's metres — `root` plus `height` times the
 * rise (`UndersideBlock`) —: at the finest level whose window holds the four centres about `p` and
 * knows them all (no edge 0), the outline read bilinearly between them holds it (`edges` not above
 * 0), and the lowest point over the texel holding `p` lies under the tip. A level that does not
 * know one of them — drawn yet or forgotten — leaves `p` to the next; none past the coarsest: an
 * object nothing knows clears nothing. Its host lists `undersideBindings`. TypeScript twin:
 * `bladeUnderObject`.
 */
export const bladeUnderObjectWgsl = wgslFn(
  'bladeUnderObject',
  [undersidePlaceAtWgsl, undersideTexel, CONSTS_WGSL],
  `fn bladeUnderObject(p:vec2f,root:f32,height:f32)->bool{
 var first=0;
 while(first<UNDERSIDE_LEVELS){
  let place=undersidePlaceAt(p,first);
  let l=place.level;
  if(l<0){return false;}
  first=l+1;
  let i=place.cell;
  let f=place.fraction;
  let a=textureLoad(undersideEdges,undersideTexel(i),l,0).x;
  let b=textureLoad(undersideEdges,undersideTexel(i+vec2i(1,0)),l,0).x;
  let d=textureLoad(undersideEdges,undersideTexel(i+vec2i(0,1)),l,0).x;
  let e=textureLoad(undersideEdges,undersideTexel(i+vec2i(1,1)),l,0).x;
  if(a==0.0||b==0.0||d==0.0||e==0.0){continue;}
  if(mix(mix(a,b,f.x),mix(d,e,f.x),f.y)>0.0){return false;}
  let t=i+select(vec2i(0),vec2i(1),f>=vec2f(0.5));
  return textureLoad(undersideHeights,undersideTexel(t),l,0).x<root+height*undersideBlock.texel.y;
 }
 return false;
}`,
)

/**
 * Whether no blade grows on the tile `[lo, hi]` (the terrain's local metres) whose lowest root
 * stands at `low`: at the finest level whose window holds every root of the tile — none finer
 * holding any —, every texel its roots read lies in a block whose centres and ring are covered and
 * whose highest underside is not above `low`, `UNDERSIDE_TILE_BLOCKS` blocks a side at most; so
 * every blade's tip, above its root, is above an object's underside within its outline
 * (`bladeUnderObject`). False where nothing is known. Its host lists `undersideBindings`.
 * TypeScript twin: `undersideTileClears`.
 */
export const undersideTileClearsWgsl = wgslFn(
  'undersideTileClears',
  [CONSTS_WGSL],
  `fn undersideTileClears(lo:vec2f,hi:vec2f,low:f32)->bool{
 for(var l=0;l<UNDERSIDE_LEVELS;l++){
  let s=undersideBlock.texel.x*exp2(f32(l));
  let a=vec2i(floor(lo/s-0.5));
  let b=vec2i(floor(hi/s-0.5))+vec2i(1);
  let o=undersideBlock.origin[l].xy;
  let meets=all(b-vec2i(1)>=o)&&all(a<=o+vec2i(UNDERSIDE_SIDE-2));
  if(!meets){continue;}
  if(any(a<o)||any(b>=o+vec2i(UNDERSIDE_SIDE))){return false;}
  let ba=a>>vec2u(${UNDERSIDE_BLOCK_SHIFT}u);
  let bb=b>>vec2u(${UNDERSIDE_BLOCK_SHIFT}u);
  if(any(bb-ba>=vec2i(${UNDERSIDE_TILE_BLOCKS}))){return false;}
  let r=vec2i(UNDERSIDE_BLOCK_SIDE);
  for(var v=ba.y;v<=bb.y;v++){
   for(var u=ba.x;u<=bb.x;u++){
    let c=vec2i(u,v);
    if(textureLoad(undersideBlocks,(c%r+r)%r,l,0).x>low){return false;}
   }
  }
  return true;
 }
 return false;
}`,
)

/** The map's texels on the CPU, laid as its textures' — level after level, row after row —: the
 *  lowest heights, the edges as their signed bytes, the blocks. What the tests hold of writes. */
export type UndersideTexels = {
  readonly heights: Float32Array
  readonly edges: Int8Array
  readonly blocks: Float32Array
}

const SIDE = UNDERSIDE_SIDE
/** The rank of texel `(u, v)` of level `l` in `UndersideTexels`' lists and a map's mirror, toric
 *  as its textures. */
export const undersideRank = (l: number, u: number, v: number) =>
  (l * SIDE + (v & (SIDE - 1))) * SIDE + (u & (SIDE - 1))
/** @internal An edge byte as the shader loads it from its r8snorm texel. */
export const edgeOf = (byte: number) => Math.max(byte / 127, -1)

/** Where a point lies in the map, as `undersidePlaceAt` answers it. */
export type UndersidePlace = { u: number; v: number; fx: number; fz: number; level: number }

/** @internal `undersidePlaceAt`'s twin: `origins` two numbers a level, `texel` the level 0's. */
export function undersidePlaceAt(
  origins: ArrayLike<number>,
  texel: number,
  x: number,
  z: number,
  first = 0,
): UndersidePlace {
  for (let l = first; l < UNDERSIDE_LEVELS; l++) {
    const s = texel * 2 ** l,
      qx = x / s - 0.5,
      qz = z / s - 0.5,
      u = Math.floor(qx),
      v = Math.floor(qz),
      ox = origins[2 * l],
      oz = origins[2 * l + 1]
    if (u >= ox && v >= oz && u + 1 < ox + SIDE && v + 1 < oz + SIDE)
      return { u, v, fx: qx - u, fz: qz - v, level: l }
  }
  return { u: 0, v: 0, fx: 0, fz: 0, level: -1 }
}

/** `bladeUnderObject`'s twin, over `texels` at `origins`, `rise` the block's. */
export function bladeUnderObject(
  texels: UndersideTexels,
  origins: ArrayLike<number>,
  texel: number,
  x: number,
  z: number,
  root: number,
  height: number,
  rise = 1,
) {
  for (let first = 0; ;) {
    const { u, v, fx, fz, level: l } = undersidePlaceAt(origins, texel, x, z, first)
    if (l < 0) return false
    first = l + 1
    const at = (du: number, dv: number) => edgeOf(texels.edges[undersideRank(l, u + du, v + dv)])
    const a = at(0, 0),
      b = at(1, 0),
      d = at(0, 1),
      e = at(1, 1)
    if (a === 0 || b === 0 || d === 0 || e === 0) continue
    if (lerp(lerp(a, b, fx), lerp(d, e, fx), fz) > 0) return false
    const t = undersideRank(l, u + (fx >= 0.5 ? 1 : 0), v + (fz >= 0.5 ? 1 : 0))
    return texels.heights[t] < root + height * rise
  }
}

/** The value block `(bu, bv)` of level `l` holds in `texels`. */
function undersideBlockAt(texels: UndersideTexels, bu: number, bv: number, l: number) {
  const r = UNDERSIDE_BLOCK_SIDE
  return texels.blocks[(l * r + wrap(bv, r)) * r + wrap(bu, r)]
}

/** `undersideTileClears`' twin, over `texels` at `origins`. */
export function undersideTileClears(
  texels: UndersideTexels,
  origins: ArrayLike<number>,
  texel: number,
  lo: ArrayLike<number>,
  hi: ArrayLike<number>,
  low: number,
) {
  for (let l = 0; l < UNDERSIDE_LEVELS; l++) {
    const s = texel * 2 ** l,
      ax = Math.floor(lo[0] / s - 0.5),
      az = Math.floor(lo[1] / s - 0.5),
      bx = Math.floor(hi[0] / s - 0.5) + 1,
      bz = Math.floor(hi[1] / s - 0.5) + 1,
      ox = origins[2 * l],
      oz = origins[2 * l + 1]
    const meets = bx - 1 >= ox && bz - 1 >= oz && ax <= ox + SIDE - 2 && az <= oz + SIDE - 2
    if (!meets) continue
    if (ax < ox || az < oz || bx >= ox + SIDE || bz >= oz + SIDE) return false
    const bax = ax >> UNDERSIDE_BLOCK_SHIFT,
      baz = az >> UNDERSIDE_BLOCK_SHIFT,
      bbx = bx >> UNDERSIDE_BLOCK_SHIFT,
      bbz = bz >> UNDERSIDE_BLOCK_SHIFT
    if (bbx - bax >= UNDERSIDE_TILE_BLOCKS || bbz - baz >= UNDERSIDE_TILE_BLOCKS) return false
    for (let bv = baz; bv <= bbz; bv++)
      for (let bu = bax; bu <= bbx; bu++)
        if (undersideBlockAt(texels, bu, bv, l) > low) return false
    return true
  }
  return false
}
