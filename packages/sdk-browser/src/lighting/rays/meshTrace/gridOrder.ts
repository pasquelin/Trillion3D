import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import {
  computeUniformEntry,
  layoutsOf,
  storageEntries,
  wholeBuffer,
} from '../../../gpu/core/computeBindings.ts'
import { dispatchOn, preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { pipelineLayoutOf } from '../../deferred/fullscreen.ts'
import { meshGridCommonWgsl } from './commonWgsl.ts'
import {
  CELL_WORDS,
  MESH_GRID_BINDING as B,
  MESH_GRID_GROUP,
  MESH_GRID_LISTS_AT,
  MESH_GRID_PARAMS_BYTES,
} from './layout.ts'

const LABEL = 'Trillion3D mesh field trace order'

/** @internal The kernel of the order, by name. */
export const MESH_GRID_ORDER_ENTRY = 'msdfOrderCells'

/**
 * @internal
 * THE MESHES OF EACH CELL IN THE ORDER OF THEIR RECORDS, a thread a cell, once the lists are compacted: the draw's fragments and the
 * compaction's threads leave a run in any order, and a ray stops its march at the nearest hit of the meshes before, so the step it
 * lands at, and its hit, change with the order (#1573). A reference's alone (`MeshFieldScene.ordered`).
 */
export const MESH_GRID_ORDER_WGSL = wgslProgram(
  `@group(0) @binding(${B.cells}) var<storage,read_write> cells:array<u32>;
@compute @workgroup_size(${MESH_GRID_GROUP})
fn ${MESH_GRID_ORDER_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 if(id.x>=msdf.limits.y){return;}
 let start=min(cells[id.x*${CELL_WORDS}u+1u],msdf.limits.x);
 let end=min(start+cells[id.x*${CELL_WORDS}u],msdf.limits.x);
 for(var next=start+1u;next<end;next++){
  let object=cells[${MESH_GRID_LISTS_AT}+next];
  var place=next;
  while(place>start&&cells[${MESH_GRID_LISTS_AT}+place-1u]>object){
   cells[${MESH_GRID_LISTS_AT}+place]=cells[${MESH_GRID_LISTS_AT}+place-1u];
   place--;
  }
  cells[${MESH_GRID_LISTS_AT}+place]=object;
 }
}`,
  [meshGridCommonWgsl(0, B.params)],
)

/** The order's pipeline, prepared off the thread, and its dispatch over the `count` cells of `cells`, once a device. */
export const meshGridOrder = oncePerDevice((device: GPUDevice) => {
  const { write } = storageEntries<keyof typeof B>(B)
  const params = computeUniformEntry(B.params, { minBindingSize: MESH_GRID_PARAMS_BYTES })
  const { order: layout } = layoutsOf(device, LABEL, { order: [params, write('cells')] })
  const stage = preparedComputeStage(
    device,
    pipelineLayoutOf(device, [layout]),
    device.createShaderModule({ code: MESH_GRID_ORDER_WGSL, label: LABEL }),
    MESH_GRID_ORDER_ENTRY,
    undefined,
    LABEL,
  )
  return {
    stage,
    encode(pass: GPUComputePassEncoder, params: GPUBuffer, cells: GPUBuffer, count: number) {
      const entries = [
        { binding: B.params, resource: wholeBuffer(params) },
        { binding: B.cells, resource: wholeBuffer(cells) },
      ]
      const group = device.createBindGroup({ label: LABEL, layout, entries })
      dispatchOn(pass, stage, group, ceilDiv(count, MESH_GRID_GROUP))
    },
  }
})
