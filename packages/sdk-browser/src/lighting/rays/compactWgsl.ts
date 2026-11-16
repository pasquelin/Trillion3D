/** THE ORDERED COMPACTION OF A WORKGROUP'S RAYS INTO A LIST, which every stage that lists the rays it
 *  hands on reads: the screen probes' screen and meshes' stages, the reflections' meshes' stage. */
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** How the rays the screen left are put in the list for the scene stage: by the subgroup's prefix (`native`, the `subgroups` feature), or, the same ranks, by a scan the workgroup's threads make in its memory (`polyfill`). */
export type SceneCompaction = 'native' | 'polyfill'

/**
 * THE RANK OF A THREAD AMONG THE THREADS OF ITS WORKGROUP THAT WANT A PLACE IN THE LIST (`spCompact`), in the order of the threads — the
 * ordered compaction of the reference's wave-operations path (`ScreenProbeCompactTracesCS`, `WavePrefixCountBits`): the ranks of a subgroup are the prefix count of
 * its lanes that want one, and the subgroups take theirs from the group's count in turn (`native`); the scan, for a device with no subgroups, ranks the
 * threads of the whole group in the order of their lanes (`polyfill`: a Hillis-Steele scan, `SP_TRACE` squared threads, every thread in uniform control flow).
 * `spCompactTotal` is the group's count once every thread has ranked. The group is `threads` threads (a WGSL expression, `SP_TRACE` squared by default, `WORKGROUP_THREADS` for a kernel over a list).
 */
export const spCompact = (compaction: SceneCompaction, threads = 'SP_TRACE*SP_TRACE') =>
  wgslBlock(
    `SP_COMPACT(${compaction}, ${threads})`,
    [],
    compaction === 'native'
      ? `enable subgroups;
diagnostic(off,subgroup_uniformity);
var<workgroup> compactCount:atomic<u32>;
fn spCompactBegin(){atomicStore(&compactCount,0u);}
fn spCompactRank(wants:bool,lane:u32)->u32{
 let flag=select(0u,1u,wants);
 let inSubgroup=subgroupExclusiveAdd(flag);
 let subgroupSum=subgroupAdd(flag);
 var first=0u;
 if(subgroupElect()){first=atomicAdd(&compactCount,subgroupSum);}
 return subgroupBroadcastFirst(first)+inSubgroup;
}
fn spCompactTotal()->u32{return atomicLoad(&compactCount);}`
      : `var<workgroup> compactScan:array<u32,${threads}>;
fn spCompactBegin(){}
fn spCompactRank(wants:bool,lane:u32)->u32{
 let flag=select(0u,1u,wants);
 compactScan[lane]=flag;
 workgroupBarrier();
 for(var step=1u;step<${threads};step=step<<1u){
  var before=0u;
  if(lane>=step){before=compactScan[lane-step];}
  workgroupBarrier();
  compactScan[lane]+=before;
  workgroupBarrier();
 }
 return compactScan[lane]-flag;
}
fn spCompactTotal()->u32{return compactScan[${threads}-1u];}`,
  )
