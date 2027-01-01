import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { BOUNCE_GRID_STRUCTS_WGSL } from '../../../lighting/bounce/gridWgsl.ts'
import { markPoint } from '../../../lighting/bounce/pool/poolMarkWgsl.ts'
import { SP_REFLECTION } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { GI_VISIBLE_WGSL } from '../../../lighting/translucentBounce/frameWgsl.ts'
import { TRANSLUCENT_BOUNCE_GROUP } from '../../../lighting/translucentBounce/layout.ts'

/** Where the mark pass binds what it reads and writes, in group 0 (the depth pyramid and the view are group 1, `SP_REFLECTION`). */
export const MARK_GI_BINDING = { frame: 0, grid: 1, marks: 2 } as const
const b = MARK_GI_BINDING

/**
 * THE MARK OF THE CELLS THE VOLUME READS, a thread a cell the image makes (`gi.window`): a cell that is worth tracing (`giVisible`) marks, at its point
 * — the corner of the cell, or the point the image's jitter picks while the cascades are not asked coarser —, the probes of the cube that
 * covers it, in the cascade `translucentBounceProbeCacheClipmapBias` coarser than the one that does, so that the cells that fill the
 * view take few of the probes the surfaces need (`markPointBiased`, the very bitmap the surfaces' marks fill). The mark is at the cell's own
 * point, not at the one the trace starts from (`giTracePoint` moves it forward off a surface by less than `gi.depth.y` slices): the
 * cascade `bias` coarser spaces its probes over cells wider than that shift, so the cube the shifted point gathers from is the marked cube
 * or one the cells beside it mark.
 */
export const MARK_GI_PROGRAM = wgslProgram(
  `@group(0) @binding(${b.frame}) var<uniform> gi:TranslucentBounceFrame;
@group(0) @binding(${b.grid}) var<uniform> bounce:BounceGrid;
@compute @workgroup_size(${TRANSLUCENT_BOUNCE_GROUP},${TRANSLUCENT_BOUNCE_GROUP},1)
fn markCells(@builtin(global_invocation_id) thread:vec3u){
 let id=thread+vec3u(gi.window.xy,0u);
 if(bounce.counts.w==0u||any(id>=vec3u(gi.window.zw,gi.grid.z))){return;}
 if(!giVisible(id)){return;}
 let bias=u32(gi.temporal.w);
 let offset=select(vec3f(0.0),gi.jitter.xyz,bias==0u);
 markPointBiased(giCellPoint(vec3f(id),offset),0.01,bias);
}`,
  [BOUNCE_GRID_STRUCTS_WGSL, SP_REFLECTION, GI_VISIBLE_WGSL, markPoint(b.marks)],
)
