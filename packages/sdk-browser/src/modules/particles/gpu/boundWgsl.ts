// The window of each pool an arena's round stepped (`stepWgsl.ts`), folded from its partials, and
// the plan of a round's sets (`planWgsl.ts`) that reads it.
import { GROUP_GRID_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { stepFoldWgsl } from './stepFoldWgsl.ts'
import { STATE_WGSL } from './stateWgsl.ts'
import { STEP_STRUCT } from './stepLayout.ts'

/** The workgroups of `slots` slots: a pool's whole window, whose births' partials come after
 *  theirs, in the step that writes them and the bound that folds them. */
export const WINDOW_GROUPS_WGSL = wgslFn(
  'windowGroups',
  [WORKGROUP_THREADS_WGSL],
  `fn windowGroups(slots: u32) -> u32 { return (slots + (WORKGROUP_THREADS-1u)) / WORKGROUP_THREADS; }`,
)

/** `bound`: one workgroup a pool of the round's entries, after the round's steps, folds the partials
 *  both dispatches wrote — a strided max a lane, then the same fold, by subgroup where the device
 *  has them — and writes the window as the draw's first slot and instance count in the pool's head,
 *  and its workgroups in the pool's slot of the arena's arguments (a sort's range reads them,
 *  `poolSort.ts`). The draw then takes the live slots' span in slot order, never a slot past it
 *  (#755). */
export const boundWgsl = (subgroups: boolean) =>
  wgslProgram(
    /* wgsl */ `${subgroups ? 'enable subgroups;' : ''}
@group(0) @binding(0) var<storage, read> steps: array<Step>;
@group(0) @binding(1) var<storage, read_write> state: State;
@group(0) @binding(2) var<storage, read_write> partials: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> args: array<u32>;
@compute @workgroup_size(WORKGROUP_THREADS)
fn bound(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) local: u32) {
  let s = steps[wg.x];
  var span = vec2u(0u);
  // The window's workgroups \`main\` stepped: its rows' padding wrote no partial.
  let stepped = windowGroups(state.heads[s.member].instances);
  for (var g = local; g < stepped; g += WORKGROUP_THREADS) { span = max(span, partials[s.partials + g]); }
  let births = s.partials + windowGroups(s.capacity);
  for (var g = local; g < s.groups; g += WORKGROUP_THREADS) { span = max(span, partials[births + g]); }
  span = foldStep(local, span);
  if (local == 0u) {
    let first = select(0u, ~span.x, span.y != 0u);
    state.heads[s.member].first = first;
    state.heads[s.member].instances = span.y - first;
    let grid = groupGrid(windowGroups(span.y - first));
    args[s.member * 4u] = grid.x;
    args[s.member * 4u + 1u] = grid.y;
    args[s.member * 4u + 2u] = 1u;
  }
}`,
    [
      STATE_WGSL,
      STEP_STRUCT,
      stepFoldWgsl(subgroups),
      GROUP_GRID_WGSL,
      WORKGROUP_THREADS_WGSL,
      WINDOW_GROUPS_WGSL,
    ],
  )
