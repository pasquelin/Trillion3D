import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/**
 * THE WORD A DIRECTION'S HISTORY KEEPS, the `w` of the probes' radiance history (`SCREEN_PROBE_FORMATS.gather`, a
 * half float): `±(hit · 16 + images)`. `hit` is the code of the nearest hit the direction last saw, halved
 * (`spHitCode` over two; 0 none known: no ray ever fell in it, or a hit under a centimetre); `images` the images its
 * light holds on four bits: each one up to fourteen, the code fifteen the longest (`sp.counts.x`) once it holds that
 * many or fifteen, so that a history climbs an image at a time to the longest whatever it is; the sign says the light
 * it holds is a mover's (`spWordMover`: a ray of the image that wrote it met what moves), which a word of an image at
 * least carries. A whole number under 2048: a half float holds it exactly.
 */
export const SP_DIRECTION_WORD = wgslBlock(
  'SP_DIRECTION_WORD',
  [],
  `const SP_WORD_CODES:f32=15.0;
fn spHistoryWord(hit:f32,images:f32,mover:bool)->f32{
 // An image at least where it holds one; the last code the longest.
 let full=images>=min(f32(sp.counts.x),SP_WORD_CODES);
 let coded=select(clamp(round(images),select(0.0,1.0,images>0.0),SP_WORD_CODES-1.0),SP_WORD_CODES,full);
 return select(1.0,-1.0,mover)*(hit*16.0+coded);
}
fn spWordImages(word:f32)->f32{
 let code=f32(u32(abs(word))&15u);
 return select(code,f32(sp.counts.x),code>=SP_WORD_CODES);
}
fn spWordHit(word:f32)->f32{return f32(u32(abs(word))>>4u);}
fn spWordMover(word:f32)->bool{return word<0.0;}`,
)
