/**
 * The stats accumulation's kernel (`statsAccumulate.ts`): one thread copies the frame's stats buffer
 * (`VSM_STATS_WORDS`) into the next row of the buffer that lives across frames.
 */
import { VSM_STATS_WORDS } from '../../../lighting/shadows/vsm/constants.ts'

/** The most frames one accumulation holds; the frames past it are not kept. */
export const VSM_ACCUMULATE_MAX_FRAMES = 512 * 1024

/** The kernel's entry point. */
export const ACCUMULATE_ENTRY = 'vsmAccumulateStats'

/** One thread takes the next row, and copies the frame's stats into it where the row is in room. */
export const ACCUMULATE_WGSL = `
@group(0) @binding(0) var<storage,read> frameStats:array<u32>;
@group(0) @binding(1) var<storage,read_write> accumulated:array<atomic<u32>>;
@compute @workgroup_size(1)
fn ${ACCUMULATE_ENTRY}(){
 let slot=atomicAdd(&accumulated[0],1u);
 if(slot>=${VSM_ACCUMULATE_MAX_FRAMES}u){return;}
 let base=1u+slot*${VSM_STATS_WORDS}u;
 for(var k=0u;k<${VSM_STATS_WORDS}u;k++){atomicStore(&accumulated[base+k],frameStats[k]);}
}`
