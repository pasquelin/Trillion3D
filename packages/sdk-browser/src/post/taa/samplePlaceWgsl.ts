import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** The steps a render texel is told in along each axis. */
const STEPS = 16
/** The lengths a step of the code lies apart: over eight times what a half float rounds of it. */
const CODES = 128
/** The bit of a render texel's word beside the scene colour that says its place is told: the one the reprojection leaves
 *  (`REPROJECT_BITS`). The place is in the word's upper half, which nothing reads once the reprojection has written the word: a byte an
 *  axis, signed, in halves of a step; 0 is the centre. */
export const TOLD_BIT = 128
/** The bits of that word the place takes. */
export const TOLD_MASK = (0xffff0000 | TOLD_BIT) >>> 0

/**
 * WHERE A RENDER TEXEL'S COLOUR WAS SAMPLED, off the texel's centre, carried by the length of the normal its shading writes: a pass
 * that reads its colour at a texel of an image, not between four of them, shows what lies up to half a texel away, and says it.
 *
 * - `withPlace` is the unit normal `N` as long as `place` says: a fraction of a texel right and down, half a texel at most either way,
 *   told in `1/${STEPS}` of one, a place of none told as that. One of length 1 tells no place.
 * - `toldBits` is what such a normal, as half floats keep it, tells, as bits of the texel's word (`TOLD_MASK`): none of a normal of
 *   length 1, or none; `TOLD_BIT` alone says the centre.
 */
export const SAMPLE_PLACE_WGSL = wgslBlock(
  'SAMPLE_PLACE_WGSL',
  [],
  `fn withPlace(N:vec3f,place:vec2f)->vec3f{
 let steps=clamp(floor((place+0.5)*${STEPS}.0),vec2f(0.0),vec2f(${STEPS - 1}.0));
 let code=select(1.0+steps.x+steps.y*${STEPS}.0,0.0,all(place==vec2f(0.0)));
 return N*(1.0+(1.0+code)/${CODES}.0);
}
fn toldBits(carried:vec3f)->u32{
 let code=i32(round((length(carried)-1.0)*${CODES}.0))-2;
 let steps=vec2i(code%${STEPS},code/${STEPS})*2-${STEPS - 1};
 let bits=((u32(steps.x)&255u)<<16u)|(u32(steps.y)<<24u);
 return select(0u,select(0u,bits,code>=0)|${TOLD_BIT}u,code>=-1);
}`,
)

/**
 * The place the history update takes a render texel at: `xy` as `withPlace` was told it, and whether one is told (`z` 1), from the texel's
 * `word`, on which the pass that holds the bed's texels laid it (`placeHoldWgsl.ts`). The update has that word at hand: no fetch.
 */
export const TOLD_PLACE_WGSL = wgslBlock(
  'TOLD_PLACE_WGSL',
  [],
  `fn toldPlace(word:u32)->vec3f{
 let told=(word&${TOLD_BIT}u)!=0u;
 let steps=vec2i(i32(word<<8u)>>24u,i32(word)>>24u);
 return select(vec3f(0.0),vec3f(vec2f(steps)/${2 * STEPS}.0,1.0),told);
}`,
)
