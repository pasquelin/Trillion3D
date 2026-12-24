import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** The steps two render texels are told in along each axis, from one before the centre to one past it. */
const STEPS = 16
/** The lengths a step of the code lies apart: over eight times what a half float rounds of it. */
const CODES = 128

/**
 * WHERE A RENDER TEXEL'S COLOUR WAS SAMPLED, off the texel's centre, carried by the length of the normal its shading writes: a pass
 * that reads its colour at a texel of an image, not between four of them, shows what lies elsewhere in the texel, or in the one beside, and says it.
 *
 * - `withPlace` is the unit normal `N` as long as `place` says: texels right and down, one at most either way, told in
 *   `2/${STEPS}` of one. One of length 1 tells none.
 * - `placeOf` reads it back from the normal as half floats keep it; zero for a normal of length 1, or none.
 */
export const SAMPLE_PLACE_WGSL = wgslBlock(
  'SAMPLE_PLACE_WGSL',
  [],
  `fn withPlace(N:vec3f,place:vec2f)->vec3f{
 let steps=clamp(floor((place+1.0)*${STEPS / 2}.0),vec2f(0.0),vec2f(${STEPS - 1}.0));
 return N*(1.0+(1.0+steps.x+steps.y*${STEPS}.0)/${CODES}.0);
}
fn placeOf(carried:vec3f)->vec2f{
 let code=i32(round((length(carried)-1.0)*${CODES}.0))-1;
 if(code<0){return vec2f(0.0);}
 return (vec2f(vec2i(code%${STEPS},code/${STEPS}))+0.5)/${STEPS / 2}.0-1.0;
}`,
)
