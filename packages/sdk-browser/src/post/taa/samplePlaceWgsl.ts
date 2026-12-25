import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** The steps a render texel is told in along each axis. */
const STEPS = 16
/** The lengths a step of the code lies apart: over eight times what a half float rounds of it. */
const CODES = 128
/** The code of a colour read at the texel's own place, past those of the steps. */
const CENTRE = STEPS * STEPS

/**
 * WHERE A RENDER TEXEL'S COLOUR WAS SAMPLED, off the texel's centre, carried by the length of the normal its shading writes: a pass
 * that reads its colour at a texel of an image, not between four of them, shows what lies up to half a texel away, and says it.
 *
 * - `withPlace` is the unit normal `N` as long as `place` says: a fraction of a texel right and down, half a texel at most either way,
 *   told in `1/${STEPS}` of one, a place of none told as that. One of length 1 tells no place.
 * - `placeOf` reads it back from the normal as half floats keep it (`xy`), and whether a place is told (`z` 1): none by a normal of
 *   length 1, or none.
 */
export const SAMPLE_PLACE_WGSL = wgslBlock(
  'SAMPLE_PLACE_WGSL',
  [],
  `fn withPlace(N:vec3f,place:vec2f)->vec3f{
 let steps=clamp(floor((place+0.5)*${STEPS}.0),vec2f(0.0),vec2f(${STEPS - 1}.0));
 let code=select(steps.x+steps.y*${STEPS}.0,${CENTRE}.0,all(place==vec2f(0.0)));
 return N*(1.0+(1.0+code)/${CODES}.0);
}
fn placeOf(carried:vec3f)->vec3f{
 let code=i32(round((length(carried)-1.0)*${CODES}.0))-1;
 if(code<0||code>=${CENTRE}){return vec3f(0.0,0.0,select(1.0,0.0,code<0));}
 return vec3f((vec2f(vec2i(code%${STEPS},code/${STEPS}))+0.5)/${STEPS}.0-0.5,1.0);
}`,
)
