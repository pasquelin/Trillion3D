// The plan of an arena's round (`stepEncode.ts`): before its sets' steps, each set's pools' windows
// laid one after the other in workgroups, as Niagara lays the instances of the emitters one dispatch
// steps (`NiagaraEmitterInstanceShader.usf`, the instance offsets of a dispatch).
import { GROUP_GRID_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { LANE_SCAN_WGSL } from '../../../gpu/core/laneScanWgsl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { STATE_WGSL } from './stateWgsl.ts'
import { SET_HEAD_STRUCT, STEP_STRUCT } from './stepLayout.ts'
import { WINDOW_GROUPS_WGSL } from './boundWgsl.ts'

/**
 * `plan`: one workgroup a set of the round's (`SetHead`), its pools the entries from its `first`,
 * each pool's window — as the last `bound` left it — in workgroups, scanned a workgroup's lanes at a
 * time, the running total carried: each pool's first workgroup among the set's dispatch written
 * into the set's starts in the partials, then their total, and the set's dispatch — in rows past
 * one dimension's groups (`groupGrid`) — into its slot of the arena's arguments, which `main`
 * dispatches by and searches its pool in (`stepWgsl.ts`). A set whose windows are all empty
 * dispatches no workgroup. The count its loop runs by, round its barriers, is read from
 * `var<storage, read>` at the workgroup's index, a value WGSL counts uniform: a `read_write`
 * binding there would refuse the program.
 */
export const planWgsl = () =>
  wgslProgram(
    /* wgsl */ `@group(0) @binding(0) var<storage, read> sets: array<SetHead>;
@group(0) @binding(1) var<storage, read> steps: array<Step>;
@group(0) @binding(2) var<storage, read> state: State;
@group(0) @binding(3) var<storage, read_write> partials: array<vec2u>;
@group(0) @binding(4) var<storage, read_write> args: array<u32>;
@compute @workgroup_size(WORKGROUP_THREADS)
fn plan(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) local: u32) {
  let head = sets[wg.x];
  var carry = 0u;
  for (var at = 0u; at < head.count; at += WORKGROUP_THREADS) {
    let j = at + local;
    var groups = 0u;
    if (j < head.count) { groups = windowGroups(state.heads[steps[head.first + j].member].instances); }
    let inclusive = laneScan(local, groups);
    if (j < head.count) { partials[head.starts + j] = vec2u(carry + inclusive - groups, 0u); }
    carry += laneSums[WORKGROUP_THREADS - 1u];
    workgroupBarrier();
  }
  if (local == 0u) {
    partials[head.starts + head.count] = vec2u(carry, 0u);
    let grid = groupGrid(carry);
    args[head.args * 4u] = select(grid.x, 0u, carry == 0u);
    args[head.args * 4u + 1u] = grid.y;
    args[head.args * 4u + 2u] = 1u;
  }
}`,
    [
      STATE_WGSL,
      STEP_STRUCT,
      SET_HEAD_STRUCT,
      LANE_SCAN_WGSL,
      GROUP_GRID_WGSL,
      WORKGROUP_THREADS_WGSL,
      WINDOW_GROUPS_WGSL,
    ],
  )
