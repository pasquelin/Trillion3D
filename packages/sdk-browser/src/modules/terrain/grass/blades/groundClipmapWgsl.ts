import { wgslBlock, wgslConst, wgslFn, wgslStruct } from '../../../../../../math/src/wgsl/decl.ts'
import { length3 } from '../../../../../../math/src/vector/vector.ts'
import { wrap } from '../../../../../../math/src/scalar/reals.ts'
import {
  COMPUTE,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../../gpu/core/computeBindings.ts'

/**
 * THE GROUND CLIPMAP AS A SHADER READS IT (`groundClipmap.ts` writes it): `GROUND_CLIPMAP_LEVELS`
 * levels of `GROUND_CLIPMAP_SIDE`² texels, a texture array of heights (r32float) and one of ground
 * words (rgba8unorm: the layer's weight, the hole flag, the weight's most over the texel's block of
 * `GROUND_CLIPMAP_BLOCK`² texels, the height layer's weight), and the least and most height of each
 * block (`groundBlockRange`). Texel `(u, v)` of level `l` is the terrain's sample
 * `(u · 2^l, v · 2^l)`, at the terrain's local `(u, v) · quad · 2^l` — never resampled, as a mesh
 * level keeps one sample in `2^l` —; it lies at `(u, v) mod GROUND_CLIPMAP_SIDE` of its layer
 * (toric addressing), and its level holds it while it lies within the level's window, the
 * `GROUND_CLIPMAP_SIDE`² texels from the level's origin (`GroundClipmapBlock.origin`). Every read
 * is a load: no sampler, no filtering format asked of the device.
 */

/** Texels a side of a level. */
export const GROUND_CLIPMAP_SIDE = 256
/** Levels of the clipmap: level `l` a texel every `2^l` quads. */
export const GROUND_CLIPMAP_LEVELS = 5
/** Texels a side of a block whose most weight a texel holds (`groundBlockMax`). */
export const GROUND_CLIPMAP_BLOCK = 4
/** Blocks a side of a level's ranges (`groundBlockRange`): a level's window meets 65 blocks at most,
 *  each at its own place, its index modulo this. */
export const GROUND_RANGE_SIDE = GROUND_CLIPMAP_SIDE / GROUND_CLIPMAP_BLOCK + 1
/** Bytes of the clipmap's block: an origin a level (four words), then the quad (four floats). */
export const GROUND_CLIPMAP_BLOCK_BYTES = 16 * GROUND_CLIPMAP_LEVELS + 16

/** The ground word's channels: the weight, the hole flag, the block's most weight, the height
 *  layer's weight (`heightLayer`; 1 where the clipmap was asked for none — its readers know they
 *  have none and read it not: a clipmap asked for none may be one asked for a height layer). */
export const GROUND_WEIGHT = 0,
  GROUND_HOLE = 1,
  GROUND_BLOCK_MAX = 2,
  GROUND_HEIGHT_WEIGHT = 3

const SIDE_WGSL = wgslConst(
  'GROUND_CLIPMAP_SIDE',
  [],
  `const GROUND_CLIPMAP_SIDE=${GROUND_CLIPMAP_SIDE};`,
)
const RANGE_SIDE_WGSL = wgslConst(
  'GROUND_RANGE_SIDE',
  [],
  `const GROUND_RANGE_SIDE=${GROUND_RANGE_SIDE};`,
)
const LEVELS_WGSL = wgslConst(
  'GROUND_CLIPMAP_LEVELS',
  [],
  `const GROUND_CLIPMAP_LEVELS=${GROUND_CLIPMAP_LEVELS};`,
)

/** The clipmap's block: each level's origin, its window's least texel along x and z (`xy`, the
 *  rest unread), the terrain's quad in metres (`quad.x`) and its extent along x and z (`quad.yz`,
 *  past which no layer weighs). */
const GROUND_CLIPMAP_BLOCK_WGSL = wgslStruct(
  'GroundClipmapBlock',
  [],
  `struct GroundClipmapBlock{origin:array<vec4i,${GROUND_CLIPMAP_LEVELS}>,quad:vec4f}`,
)

/** The ground at a point (`groundAt`): its height and unit normal on the triangle under it, the
 *  layer's weight (0 to 1), the height layer's (`GROUND_HEIGHT_WEIGHT`, read as the layer's but
 *  never cut at the terrain's edge), whether its quad is a hole, and the level it was read at, -1
 *  past the coarsest window (both weights 0, flat at 0). */
const GROUND_SAMPLE_WGSL = wgslStruct(
  'GroundSample',
  [],
  `struct GroundSample{height:f32,normal:vec3f,weight:f32,heightWeight:f32,hole:bool,level:i32}`,
)

/** The bindings of the clipmap's three resources, from binding `first` of group `group` — the
 *  block `groundBlock`, the heights `groundHeights`, the ground words `groundWords` — that the
 *  functions below read; one block a placement, made once. The blocks' ranges are bound apart, by
 *  the hosts that read them alone (`groundRangesBinding`). */
const bindingBlocks = new Map<string, ReturnType<typeof wgslBlock>>()
/** The block of `cache` at placement `(group, binding)`, made by `make` at its first ask. */
function placed(
  cache: Map<string, ReturnType<typeof wgslBlock>>,
  group: number,
  binding: number,
  make: () => ReturnType<typeof wgslBlock>,
) {
  const key = `${group}_${binding}`
  let block = cache.get(key)
  if (!block) cache.set(key, (block = make()))
  return block
}
export const groundClipmapBindings = (group: number, first: number) =>
  placed(bindingBlocks, group, first, () =>
    wgslBlock(
      `GROUND_CLIPMAP_BINDINGS`,
      [GROUND_CLIPMAP_BLOCK_WGSL],
      `@group(${group}) @binding(${first}) var<uniform> groundBlock:GroundClipmapBlock;
@group(${group}) @binding(${first + 1}) var groundHeights:texture_2d_array<f32>;
@group(${group}) @binding(${first + 2}) var groundWords:texture_2d_array<f32>;`,
    ),
  )

/** The layout entries of `groundClipmapBindings(group, first)`, seen by `visibility` (the compute
 *  stage by default). */
export const groundClipmapLayoutEntries = (first: number, visibility = COMPUTE) => [
  computeUniformEntry(first, { minBindingSize: GROUND_CLIPMAP_BLOCK_BYTES }, visibility),
  computeTextureEntry(first + 1, 'unfilterable-float', '2d-array', visibility),
  computeTextureEntry(first + 2, 'unfilterable-float', '2d-array', visibility),
]

/** The binding of the blocks' height ranges `groundRanges` (`GroundClipmap.rangesView`) at
 *  `binding` of group `group`, that `groundBlockRange` reads; one block a placement, made once. */
const rangesBlocks = new Map<string, ReturnType<typeof wgslBlock>>()
export const groundRangesBinding = (group: number, binding: number) =>
  placed(rangesBlocks, group, binding, () =>
    wgslBlock(
      'GROUND_RANGES_BINDING',
      [],
      `@group(${group}) @binding(${binding}) var groundRanges:texture_2d_array<f32>;`,
    ),
  )

/** The layout entry of `groundRangesBinding(group, binding)`, seen by `visibility`. */
export const groundRangesLayoutEntry = (binding: number, visibility = COMPUTE) =>
  computeTextureEntry(binding, 'unfilterable-float', '2d-array', visibility)

/** Texel `c`'s place in its level's layer: `c` modulo the side, for any sign. */
const groundTexel = wgslFn(
  'groundTexel',
  [SIDE_WGSL],
  `fn groundTexel(c:vec2i)->vec2i{return c&vec2i(GROUND_CLIPMAP_SIDE-1);}`,
)

/** Where a point lies in the clipmap (`groundPlaceAt`): the texel `cell` of level `level` whose quad
 *  holds it, its place within that quad (`fraction`, 0 to 1 along x and z), the quad's side in
 *  metres (`size`); level -1 past the coarsest window. */
const GROUND_PLACE_WGSL = wgslStruct(
  'GroundPlace',
  [],
  `struct GroundPlace{cell:vec2i,fraction:vec2f,size:f32,level:i32}`,
)

/** Where `p` (the terrain's local metres) lies at the finest level whose window holds the four
 *  texels about it (`GroundPlace`), its level and texel worked out once for every read after it
 *  (`groundAtPlace`, `groundBlockMaxAt`). Its host lists `groundClipmapBindings`. TypeScript twin:
 *  `groundPlaceAt`.
 *  @internal */
export const groundPlaceAtWgsl = wgslFn(
  'groundPlaceAt',
  [GROUND_PLACE_WGSL, SIDE_WGSL, LEVELS_WGSL],
  `fn groundPlaceAt(p:vec2f)->GroundPlace{
 for(var l=0;l<GROUND_CLIPMAP_LEVELS;l++){
  let s=groundBlock.quad.x*exp2(f32(l));
  let t=p/s;
  let c=floor(t);
  let i=vec2i(c);
  let o=groundBlock.origin[l].xy;
  if(all(i>=o)&&all(i+1<o+GROUND_CLIPMAP_SIDE)){return GroundPlace(i,t-c,s,l);}
 }
 return GroundPlace(vec2i(0,0),vec2f(0.0,0.0),0.0,-1);
}`,
)

/**
 * The ground at `p`, the terrain's local metres (`GroundSample`), read at its place `place`
 * (`groundPlaceAt(p)`) as the CPU's grass reads it (`../grassBuild.ts`): the weight bilinear
 * between the four texels about it, the height layer's as well; the height on the triangle of their quad it falls in — the
 * quad cut along the diagonal from its least x and z to its most, as the mesh cuts it, a point on
 * the diagonal read on the triangle of its first row's two texels —, the normal of that triangle,
 * up; the hole flag of the quad. Off the terrain, the weight is 0: the bilinear weight does not
 * leak past its edge. Its host lists `groundClipmapBindings`. TypeScript twin: `groundAtPlace`.
 */
const groundAtPlaceWgsl = wgslFn(
  'groundAtPlace',
  [GROUND_SAMPLE_WGSL, GROUND_PLACE_WGSL, groundTexel],
  `fn groundAtPlace(p:vec2f,place:GroundPlace)->GroundSample{
 let l=place.level;
 if(l<0){return GroundSample(0.0,vec3f(0.0,1.0,0.0),0.0,0.0,false,-1);}
 let s=place.size;
 let f=place.fraction;
 let i=place.cell;
 let a=groundTexel(i);
 let b=groundTexel(i+vec2i(1,0));
 let d=groundTexel(i+vec2i(0,1));
 let e=groundTexel(i+vec2i(1,1));
 let h11=textureLoad(groundHeights,a,l,0).x;
 let h21=textureLoad(groundHeights,b,l,0).x;
 let h12=textureLoad(groundHeights,d,l,0).x;
 let h22=textureLoad(groundHeights,e,l,0).x;
 let g11=textureLoad(groundWords,a,l,0);
 let g21=textureLoad(groundWords,b,l,0);
 let g12=textureLoad(groundWords,d,l,0);
 let g22=textureLoad(groundWords,e,l,0);
 let w=mix(mix(vec2f(g11.x,g11.w),vec2f(g21.x,g21.w),f.x),mix(vec2f(g12.x,g12.w),vec2f(g22.x,g22.w),f.x),f.y);
 var height:f32;
 var n:vec3f;
 if(f.x<f.y){
  height=h11*(1.0-f.y)+h22*f.x+h12*(f.y-f.x);
  n=vec3f(h12-h22,s,h11-h12);
 }else{
  height=h11*(1.0-f.x)+h21*(f.x-f.y)+h22*f.y;
  n=vec3f(h11-h21,s,h21-h22);
 }
 let on=all(p>=vec2f(0.0))&&all(p<=groundBlock.quad.yz);
 return GroundSample(height,normalize(n),select(0.0,w.x,on),w.y,g11.y>0.5,l);
}`,
)

/** The ground at `p` (`groundAtPlace` at `groundPlaceAt(p)`). Its host lists
 *  `groundClipmapBindings`. TypeScript twin: `groundAt`. */
export const groundAtWgsl = wgslFn(
  'groundAt',
  [groundPlaceAtWgsl, groundAtPlaceWgsl],
  `fn groundAt(p:vec2f)->GroundSample{return groundAtPlace(p,groundPlaceAt(p));}`,
)

/** The most weight the layer has over the block of texels holding `place`'s texel, at its level
 *  (`groundBlockMax` at `place`'s level, the texel known): 1 past the coarsest window. Its host
 *  lists `groundClipmapBindings`. TypeScript twin: `groundBlockMaxAt`.
 *  @internal */
export const groundBlockMaxAtWgsl = wgslFn(
  'groundBlockMaxAt',
  [GROUND_PLACE_WGSL, groundTexel],
  `fn groundBlockMaxAt(place:GroundPlace)->f32{
 if(place.level<0){return 1.0;}
 return textureLoad(groundWords,groundTexel(place.cell),place.level,0).z;
}`,
)

/** The most weight the layer has over the block of texels of level `level` holding `p`'s texel —
 *  the weight `groundAt` reads at any point of that block at that level is not above it —; 1 where
 *  the level's window does not hold the texel (nothing known, nothing rejected). Its host lists
 *  `groundClipmapBindings`. TypeScript twin: `groundBlockMax`. */
export const groundBlockMaxWgsl = wgslFn(
  'groundBlockMax',
  [SIDE_WGSL, groundTexel],
  `fn groundBlockMax(p:vec2f,level:i32)->f32{
 let c=vec2i(floor(p/(groundBlock.quad.x*exp2(f32(level)))));
 let o=groundBlock.origin[level].xy;
 if(any(c<o)||any(c>=o+GROUND_CLIPMAP_SIDE)){return 1.0;}
 return textureLoad(groundWords,groundTexel(c),level,0).z;
}`,
)

/**
 * The least and most height of the ground over block `b` of level `level` — its texels from `4b`
 * to `4b + 4` both, the quads of its texels whole, so that every height `groundAt` reads at that
 * level over the block lies within —, as `(least, most)`: a block that meets the level's window
 * alone, its caller's to check (`groundBlockMax` reads the same blocks). Its host lists
 * `groundClipmapBindings` and `groundRangesBinding`. TypeScript twin: `groundBlockRange`.
 */
export const groundBlockRangeWgsl = wgslFn(
  'groundBlockRange',
  [RANGE_SIDE_WGSL],
  `fn groundBlockRange(b:vec2i,level:i32)->vec2f{
 let r=vec2i(GROUND_RANGE_SIDE);
 return textureLoad(groundRanges,(b%r+r)%r,level,0).xy;
}`,
)

/** The clipmap's texels on the CPU, laid as its textures' — level after level, row after row —:
 *  the heights, the ground words (four bytes a texel), the blocks' ranges (two floats a block,
 *  `GROUND_RANGE_SIDE`² a level). What the tests hold of the writes. */
export type GroundTexels = {
  readonly heights: Float32Array
  readonly words: Uint8Array
  readonly ranges: Float32Array
}

/** The ground at a point, as `groundAt` answers it. */
export type GroundSample = {
  height: number
  normal: [number, number, number]
  weight: number
  heightWeight: number
  hole: boolean
  level: number
}

const SIDE = GROUND_CLIPMAP_SIDE
/** Texel `c` of a level in its layer, `c` modulo the side. */
const texelOf = (c: number) => c & (SIDE - 1)
/** The rank of texel `(u, v)` of level `l` in `GroundTexels`' lists. */
const rankOf = (l: number, u: number, v: number) => (l * SIDE + texelOf(v)) * SIDE + texelOf(u)

/** Where a point lies in the clipmap, as `groundPlaceAt` answers it. */
export type GroundPlace = {
  u: number
  v: number
  fx: number
  fz: number
  size: number
  level: number
}

/** @internal `groundPlaceAt`'s twin: `origins` two numbers a level, `quad` the terrain's. */
export function groundPlaceAt(
  origins: ArrayLike<number>,
  quad: number,
  x: number,
  z: number,
): GroundPlace {
  for (let l = 0; l < GROUND_CLIPMAP_LEVELS; l++) {
    const s = quad * 2 ** l,
      tx = x / s,
      tz = z / s,
      u = Math.floor(tx),
      v = Math.floor(tz),
      ox = origins[2 * l],
      oz = origins[2 * l + 1]
    if (u >= ox && v >= oz && u + 1 < ox + SIDE && v + 1 < oz + SIDE)
      return { u, v, fx: tx - u, fz: tz - v, size: s, level: l }
  }
  return { u: 0, v: 0, fx: 0, fz: 0, size: 0, level: -1 }
}

/** The terrain's grid as the block holds it: its quad, its samples along x and z. */
type GroundGrid = { readonly quad: number; readonly samplesX: number; readonly samplesZ: number }

/** `groundAtPlace`'s twin, over the texels `texels` of a clipmap on a terrain of `grid`. */
function groundAtPlace(
  texels: GroundTexels,
  grid: GroundGrid,
  x: number,
  z: number,
  place: GroundPlace,
): GroundSample {
  const { level: l, size: s, u, v, fx, fz } = place
  if (l < 0)
    return { height: 0, normal: [0, 1, 0], weight: 0, heightWeight: 0, hole: false, level: -1 }
  const a = rankOf(l, u, v),
    b = rankOf(l, u + 1, v),
    d = rankOf(l, u, v + 1),
    e = rankOf(l, u + 1, v + 1)
  const { heights: h, words: w } = texels
  const h11 = h[a],
    h21 = h[b],
    h12 = h[d],
    h22 = h[e]
  const blend = (channel: number) => {
    const at = (rank: number) => w[4 * rank + channel] / 255,
      low = at(a) + (at(b) - at(a)) * fx,
      high = at(d) + (at(e) - at(d)) * fx
    return low + (high - low) * fz
  }
  let height: number, nx: number, nz: number
  if (fx < fz) {
    height = h11 * (1 - fz) + h22 * fx + h12 * (fz - fx)
    nx = h12 - h22
    nz = h11 - h12
  } else {
    height = h11 * (1 - fx) + h21 * (fx - fz) + h22 * fz
    nx = h11 - h21
    nz = h21 - h22
  }
  const { quad } = grid,
    length = length3(nx, s, nz),
    on = x >= 0 && z >= 0 && x <= (grid.samplesX - 1) * quad && z <= (grid.samplesZ - 1) * quad
  return {
    height,
    normal: [nx / length, s / length, nz / length],
    weight: on ? blend(GROUND_WEIGHT) : 0,
    heightWeight: blend(GROUND_HEIGHT_WEIGHT),
    hole: w[4 * a + GROUND_HOLE] / 255 > 0.5,
    level: l,
  }
}

/** `groundAt`'s twin, over the texels `texels` of a clipmap at `origins` on a terrain of `grid`. */
export const groundAt = (
  texels: GroundTexels,
  origins: ArrayLike<number>,
  grid: GroundGrid,
  x: number,
  z: number,
) => groundAtPlace(texels, grid, x, z, groundPlaceAt(origins, grid.quad, x, z))

/** @internal `groundBlockMaxAt`'s twin. */
export const groundBlockMaxAt = (texels: GroundTexels, place: GroundPlace) =>
  place.level < 0
    ? 1
    : texels.words[4 * rankOf(place.level, place.u, place.v) + GROUND_BLOCK_MAX] / 255

/** `groundBlockMax`'s twin. */
export function groundBlockMax(
  texels: GroundTexels,
  origins: ArrayLike<number>,
  quad: number,
  x: number,
  z: number,
  level: number,
) {
  const s = quad * 2 ** level,
    u = Math.floor(x / s),
    v = Math.floor(z / s),
    ox = origins[2 * level],
    oz = origins[2 * level + 1]
  if (u < ox || v < oz || u >= ox + SIDE || v >= oz + SIDE) return 1
  return texels.words[4 * rankOf(level, u, v) + GROUND_BLOCK_MAX] / 255
}

/** `groundBlockRange`'s twin: block `(bu, bv)` of level `level`, `[least, most]`. */
export function groundBlockRange(texels: GroundTexels, bu: number, bv: number, level: number) {
  const r = GROUND_RANGE_SIDE,
    at = 2 * ((level * r + wrap(bv, r)) * r + wrap(bu, r))
  return [texels.ranges[at], texels.ranges[at + 1]] as const
}
