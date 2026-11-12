import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { VIS_UNIFORMS_WGSL } from '../shader/pageWgsl.ts'
import { pixelOffset } from './pixelWgsl.ts'

/** The seed's entry point and the side of its square groups. */
export const SEED_ENTRY = 'seedDepth',
  SEED_SIDE = 8

/** Pixel `p`'s key: the bits of the hardware raster's depth there, their sign cleared — a negative
 *  zero is the far plane's key, never the greatest. */
const SEED_PIXEL_WGSL = wgslFn(
  'seedPixel',
  [pixelOffset],
  `fn seedPixel(p:vec2u){
 work[pixelOffset(p)]=bitcast<u32>(textureLoad(hwDepth,vec2i(p),0))&0x7fffffffu;
}`,
)

/**
 * THE HARDWARE RASTER'S DEPTH SEEDS THE SOFTWARE RASTER'S, on a device without the 64-bit word
 * (`depthSeed.ts`): once the main pass's hardware half is drawn, before any software key is written
 * — the plane just cleared to the far plane's —, each pixel's key becomes the bits of the depth the
 * hardware raster stored there (`hwDepth`), by a plain store: the greater of the two, nothing else
 * writing the plane in that dispatch. A software fragment of a cutout row behind a hardware surface
 * then leaves at its depth phase's test (`visPasses`) before its mask, as it did behind a software
 * one.
 *
 * The image's words are the same: the seed is a depth `s` the hardware raster's final one `h`
 * never falls below (the post pass's half only draws nearer). Where the software keys' greatest
 * `k` is not below `h`, the plane ends at `k` as before. Where `h` is the nearer, the plane ends at
 * the greater of `k` and `s`, no greater than `h`: no software key equals it unless the plane holds
 * `k` itself, a key whose identifier the export drops for the nearer hardware raster's as before; at
 * `h` itself — the seed's bits, no software key reaching them —, no software identifier is written
 * and the export, finding both depths equal, takes the greater identifier, the hardware's
 * (`exportWgsl.ts`). The export compares a software key with the depth the hardware raster stored,
 * the very value seeded: a fragment of coplanar layer 0, whose key the rasterizer's depth stands for
 * within one unit (`../shader/visWgsl.ts`), ties, wins or loses as before. The pyramid reads the
 * nearer of the two, which the seed does not move. The post pass's half is not seeded: its clusters
 * are the few the main pass's pyramid showed anew, not worth a second walk of the image. Nor is an
 * image whose resident classes cut nothing (`cutoutsPresent`): a software cluster of an opaque row
 * writes its key blind, the seed would spare it nothing.
 */
export const depthSeedSource = () =>
  wgslProgram(
    `@group(0) @binding(0) var<storage,read_write> work:array<u32>;
@group(0) @binding(1) var<uniform> uni:Uniforms;
@group(0) @binding(2) var hwDepth:texture_depth_2d;
@compute @workgroup_size(${SEED_SIDE},${SEED_SIDE}) fn ${SEED_ENTRY}(@builtin(global_invocation_id) g:vec3u){
 if(g.x>=u32(uni.viewport.x)||g.y>=u32(uni.viewport.y)){return;}
 seedPixel(g.xy);
}`,
    [VIS_UNIFORMS_WGSL, SEED_PIXEL_WGSL],
  )
