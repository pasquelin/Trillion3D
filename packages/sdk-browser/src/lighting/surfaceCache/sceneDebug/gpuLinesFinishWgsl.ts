import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { DEBUG_LINE_STRUCT } from '../../../modules/hair/debugLines/engine.ts'

/** The kernel that turns the count into the arguments of the draw: six vertices, a quad, for each line held. */
export const LINES_FINISH_WGSL = wgslProgram(
  `${DEBUG_LINE_STRUCT}
@group(0) @binding(0) var<storage,read_write> sinkCount:atomic<u32>;
@group(0) @binding(1) var<storage,read_write> drawArgs:array<u32>;
@group(0) @binding(2) var<storage,read_write> sinkLines:array<DebugLine>;
@compute @workgroup_size(1) fn gpuLinesFinish(){
 drawArgs[0]=6u;
 drawArgs[1]=min(atomicLoad(&sinkCount),arrayLength(&sinkLines));
 drawArgs[2]=0u;
 drawArgs[3]=0u;
}`,
  [],
)
