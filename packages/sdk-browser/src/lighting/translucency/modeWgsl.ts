import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'
import {
  LIT_FROM_FLAG_HIGH,
  LIT_FROM_FLAG_LOW,
  LIT_FROM_MODEL_SHIFT,
  MODEL_FLAG,
} from '../../materials/surface/surfaceModelWord.ts'
import { LIT_FROM_CODE } from '../../materials/surface/litFrom.ts'

/**
 * HOW A BLENDED SURFACE IS LIT, carried from its record to its fragments (`LIT_FROM_CODE`):
 * the vertex stage turns the two bits of the record's model word into two bits of the item's flags
 * (`litFromFlags`, which sit where no flag, model lane or frame flag of the blend pass is),
 * and a fragment reads the code back (`litFromCodeOf`).
 */
export const litFromFlags = wgslFn(
  'litFromFlags',
  [],
  `fn litFromFlags(model:u32)->u32{
 let mode=(model>>${LIT_FROM_MODEL_SHIFT}u)&3u;
 return ((mode&1u)<<${LIT_FROM_FLAG_LOW}u)|(((mode>>1u)&1u)<<${LIT_FROM_FLAG_HIGH}u);
}`,
)

/** The code of the lighting mode an item's flags carry (`LIT_FROM_CODE`). */
export const litFromCodeOf = wgslFn(
  'litFromCodeOf',
  [],
  `fn litFromCodeOf(flags:u32)->u32{
 return ((flags>>${LIT_FROM_FLAG_LOW}u)&1u)|(((flags>>${LIT_FROM_FLAG_HIGH}u)&1u)<<1u);
}`,
)

/** Whether the lighting mode of an item's flags lights the layer as a medium (`translucencyMediumCode`): a medium reflects nothing. */
export const translucencyMedium = wgslFn(
  'translucencyMedium',
  [litFromCodeOf],
  `fn translucencyMedium(flags:u32)->bool{
 let mode=litFromCodeOf(flags);
 return mode==${LIT_FROM_CODE.volumeMedium}u||mode==${LIT_FROM_CODE.volumeAmbient}u;
}`,
)

/** The codes as WGSL constants, named for a fragment's branches. */
export const LIT_FROM_CODES_WGSL = wgslBlock(
  'LIT_FROM_CODES_WGSL',
  [],
  `const LIT_LIGHTS:u32=${LIT_FROM_CODE.lights}u;
const LIT_VOLUME_SURFACE:u32=${LIT_FROM_CODE.volumeSurface}u;
const LIT_VOLUME_MEDIUM:u32=${LIT_FROM_CODE.volumeMedium}u;
const LIT_VOLUME_AMBIENT:u32=${LIT_FROM_CODE.volumeAmbient}u;`,
)

/** Whether a layer of flags `flags` walks the declared lights whatever its pipeline: its material's mode says so, or it is a shadow
 *  catcher. An expression over `litFromCodeOf`, `modelFlag` and `LIT_FROM_CODES_WGSL`. */
export const MATERIAL_WALKS_LIGHTS = `(litFromCodeOf(flags)==LIT_LIGHTS||modelFlag(flags)==${MODEL_FLAG.shadow}u)`
