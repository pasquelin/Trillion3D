// The surface buffer's 8-bit quantisation, apart from the pixel models (`pixelModel.ts`): the passes
// that write and read the buffer take it with their shader text, and the CDN core, which reads a
// material's pixel model, holds none of it.
import { wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { unorm8Byte } from '../../../../math/src/wgsl/color.ts'

/** A value held to [0, 1] as an 8-bit unsigned normalised channel holds it: its byte (`unorm8Byte`, the library's
 *  rounding) over 255 — how the reference's surface buffer keeps the eye's iris and the clear coat's bottom normal. */
export const quantise8 = wgslFn(
  'quantise8',
  [unorm8Byte],
  'fn quantise8(v:f32)->f32{return f32(unorm8Byte(saturate(v)))/255.0;}',
)
export const quantise8x2 = wgslFn(
  'quantise8x2',
  [quantise8],
  'fn quantise8x2(v:vec2f)->vec2f{return vec2f(quantise8(v.x),quantise8(v.y));}',
)
