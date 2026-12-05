import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { SEEN_SIDE, SEEN_UNKNOWN } from './seen.ts'

/**
 * THE FOLD OF WHAT A CAPTURE SAW, on the GPU: a thread a block of `SEEN_SIDE` × `SEEN_SIDE` a face,
 * each keeping the farthest distance its texels of the scratch distances hold (`distances.ts`), a
 * texel with no depth (0) as far as can be (`SEEN_UNKNOWN`), written at the block's place in a buffer
 * of six faces' blocks, which the CPU reads back (`seenRead.ts`, `seen.ts`). A cube of 1024 a side is
 * 64 × 64 loads a thread, never a fold on the CPU.
 */
const FOLD_TEXT = `
@group(0) @binding(0) var distances:texture_2d_array<f32>;
@group(0) @binding(1) var<storage,read_write> folded:array<f32>;
const SEEN_SIDE=${SEEN_SIDE}u;
const SEEN_UNKNOWN=${SEEN_UNKNOWN.toExponential(1).replace('e+', 'e')};
/** The farthest distance the texels of block id.xy of face id.z saw. */
fn foldSeenBlock(id:vec3u)->f32{
 let side=textureDimensions(distances).x;
 let per=max(side/SEEN_SIDE,1u);
 var far=0.0;
 for(var y=0u;y<per;y++){
  for(var x=0u;x<per;x++){
   let d=textureLoad(distances,vec2u(id.x*per+x,id.y*per+y),id.z,0).r;
   far=max(far,select(SEEN_UNKNOWN,d,d>0.0));
  }
 }
 return far;
}
@compute @workgroup_size(${SEEN_SIDE},${SEEN_SIDE},1)
fn foldSeenMain(@builtin(global_invocation_id) id:vec3u){
 folded[(id.z*SEEN_SIDE+id.y)*SEEN_SIDE+id.x]=foldSeenBlock(id);
}`

/** The fold (`foldSeenMain`). */
export const SEEN_FOLD_CODE = wgslProgram(FOLD_TEXT, [])
export const SEEN_FOLD_ENTRY = 'foldSeenMain'
