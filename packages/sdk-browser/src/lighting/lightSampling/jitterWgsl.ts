/**
 * THE JITTER OF A DOWNSAMPLED PIXEL'S FULL-RESOLUTION PIXEL, shared by the passes that read a sample at
 * the pixel it was drawn for: the sampling's own (`samplingWgsl.ts`), its traces and shading, and the
 * shadow maps' marking from the samples (`pagedShadowSampleMarkingWgsl.ts`), a program of the shadows' that
 * stays loaded while the sampling's code is absent.
 */
import { type WgslDecl, wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { SAMPLED_PARAMS_WGSL } from './paramsWgsl.ts'

/** The jitter of a downsampled pixel's full-resolution pixel: 0 where nothing is downsampled, four
 *  rooks for 2 by 2, a checkerboard for 2 by 1; both cycle with the frame. */
export const jitterWgsl = (declaration: WgslDecl, name = 'params') =>
  wgslBlock(
    `SAMPLING_JITTER_WGSL(${declaration.name}, ${name})`,
    [declaration],
    `fn downsampleJitter(down:vec2u)->vec2u{
 if(${name}.factor.x==1u){return vec2u(0u);}
 if(${name}.factor.y!=1u){
  let cell=down%vec2u(2u);
  let index=(cell.x+cell.y*2u+${name}.frame)%4u;
  return vec2u(select(0u,1u,(index&2u)!=0u),select(1u,0u,(index&1u)!=0u));
 }
 return vec2u((down.y+${name}.frame)%2u,0u);
}`,
  )
export const JITTER_WGSL = jitterWgsl(SAMPLED_PARAMS_WGSL)
