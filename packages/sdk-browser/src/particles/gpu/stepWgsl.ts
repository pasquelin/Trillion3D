// The particle step's programs (`webgpuParticles.ts`): `main` and `emit`, compiled for the modules
// of the emitters that use them (`moduleSet.ts`), and `bound` and `count` (`poolCount.ts`), one
// program each for every pool.
import {
  FLAT_INDEX_WGSL,
  GROUP_GRID_WGSL,
  WORKGROUP_THREADS_WGSL,
} from '../../gpu/dispatch/grid.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { stepFoldWgsl } from './stepFoldWgsl.ts'
import { STATE_WGSL } from './stateWgsl.ts'
import { PARAMS_STRUCT, STEP_STRUCT } from './stepLayout.ts'
import { meshBinding, spawnWgsl } from './spawnWgsl.ts'
import {
  CURL_NOISE_WGSL,
  EMITTER_POINT_WGSL,
  FORCE_TEXT,
  KILL_VOLUME_TEXT,
  moveText,
  VORTEX_TURN_TEXT,
} from './forcesWgsl.ts'
import { CURVE_WGSL, curveBinding } from './curveTable.ts'
import type { StepModules } from './moduleSet.ts'
import { COLLISION_TEXT, DEPTH_BINDING_TEXT, SCENE_POINT_WGSL } from './collisionWgsl.ts'

/** The move of a live particle over `dt`: the forces its modules run on `a`, the exact move, its
 *  speed over life, the vortex's turn, its collision with the scene's depth and the kill volume, in
 *  that order; a particle dies by taking its lifetime as its age. */
const movedText = (m: StepModules) => /* wgsl */ `
fn moved(p: Particle, dt: f32, s: Step) -> Particle {
 var x = p.position.xyz;
 var v = p.velocity.xyz;
 var a = s.acceleration;
 var dead = false;
 ${m.curlNoise ? FORCE_TEXT.curlNoise : ''}
 ${m.attractor ? FORCE_TEXT.attractor : ''}
 ${m.vortex ? FORCE_TEXT.vortex : ''}
 ${moveText(m.drag)}
 ${m.speedCurve ? 'dx *= curveAt(p.position.w / p.velocity.w, 1u).z;' : ''}
 x += dx;
 ${m.vortex ? VORTEX_TURN_TEXT : ''}
 ${m.collision ? COLLISION_TEXT : ''}
 ${m.killVolume ? KILL_VOLUME_TEXT : ''}
 return Particle(vec4f(x, select(p.position.w + dt, p.velocity.w, dead)), vec4f(v, p.velocity.w), p.shape, p.color);
}`

/** A slot's step under `s`: the ring's birth when the step's births cover it — born at its share of
 *  the step, it moves what is left of it —, else the particle the slot holds; a live one moves. */
const STEP_SLOT_TEXT = /* wgsl */ `
fn stepSlot(i: u32, s: Step) -> bool {
 let d = i - s.first;
 let k = select(d, d + s.capacity, i < s.first);
 var p: Particle;
 var dt = s.dt;
 if (k < s.count) {
  let t = f32(k + 1u) / f32(s.count);
  p = spawned(s.born + k, t, s);
  dt = (1.0 - t) * s.dt;
 } else {
  p = state.particles[i];
 }
 if (!(p.position.w < p.velocity.w)) {
  if (k < s.count) { state.particles[i] = p; }
  return false;
 }
 p = moved(p, dt, s);
 state.particles[i] = p;
 return p.position.w < p.velocity.w;
}
fn spanOf(i: u32, alive: bool) -> vec2u { return select(vec2u(0u), vec2u(~i, i + 1u), alive); }`

/** The workgroups of a pool's whole window of `capacity` slots: the births' partials come after
 *  theirs, in the step that writes them and the bound that folds them. */
const WINDOW_GROUPS_WGSL = wgslFn(
  'windowGroups',
  [WORKGROUP_THREADS_WGSL],
  `fn windowGroups(capacity: u32) -> u32 { return (capacity + (WORKGROUP_THREADS-1u)) / WORKGROUP_THREADS; }`,
)

/** The step of the live window (`main`) and of the births (`emit`), each folding its slots' span. */
const STEP_ENTRIES_TEXT = /* wgsl */ `@compute @workgroup_size(WORKGROUP_THREADS)
fn main(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) local: u32, @builtin(num_workgroups) n: vec3u) {
  let k = flatIndex(id, n, WORKGROUP_THREADS);
  let i = state.window.first + k;
  let span = foldStep(local, spanOf(i, k < state.window.instances && stepSlot(i, step)));
  // A group of the last row past the window, its first lane past it, writes no partial.
  if (local == 0u && k < state.window.instances) { partials[flatIndex(wg, n, 1u)] = span; }
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn emit(@builtin(global_invocation_id) id: vec3u, @builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) local: u32, @builtin(num_workgroups) n: vec3u) {
  let k = flatIndex(id, n, WORKGROUP_THREADS);
  let j = step.first + k;
  let i = select(j, j - step.capacity, j >= step.capacity);
  let span = foldStep(local, spanOf(i, k < step.count && stepSlot(i, step)));
  // A group of the last row past the births, its first lane past the count, writes no partial.
  if (local == 0u && k < step.count) { partials[windowGroups(step.capacity) + flatIndex(wg, n, 1u)] = span; }
}`

const BINDINGS_TEXT = /* wgsl */ `@group(0) @binding(0) var<uniform> step: Step;
@group(0) @binding(1) var<uniform> params: Params;
@group(0) @binding(2) var<storage, read_write> state: State;
@group(0) @binding(3) var<storage, read_write> partials: array<vec2u>;`

/** The binding of the curves' table in the step's group. */
const STEP_CURVES_BINDING = 4
/** The binding of a mesh shape's triangles in the step's group. */
const STEP_MESH_BINDING = 5

/**
 * One invocation per slot that can change: `main` over the window of the slots alive after the
 * last step, its workgroups the dispatch `bound` wrote; `emit` over the ring's births of this
 * image, `[first, first + count)` around the capacity. A slot the births cover takes its newborn,
 * drawn on the GPU from its birth number (`spawnWgsl.ts`) — so a slot both cover ends the same —,
 * then a live particle moves (position from the pool's frame), its position and velocity alone
 * changed: its size, rotation and colour are written once, at birth; a dead one nobody gave birth
 * into is left as it is, and a slot outside both is neither alive nor written: the cost follows the
 * live window and the births, not the slots ever used. The move is the exact one under a constant
 * acceleration, `p += (v + a·dt/2)·dt` then `v += a·dt` — under a drag, the exact exponential
 * (`moveText`) —: the velocity's end alone would add `a·dt²/2` a step, 0.33 m of fall over 2 s at
 * 60 Hz. Each lane then holds its slot's span — its complement and one past it, alive after the
 * step, else 0 —, the workgroup folds them (`subgroups`: by subgroup, else through its memory) and
 * its first lane stores the fold in the workgroup's partial — the window's from 0, the births'
 * past the capacity's workgroups —: no device atomic. The modules `m` the emitter uses are the
 * program's only forces, shape and tables.
 */
export const stepWgsl = (subgroups: boolean, m: StepModules) => {
  const curves = m.speedCurve
  return wgslProgram(
    /* wgsl */ `${subgroups ? 'enable subgroups;' : ''}
${BINDINGS_TEXT}
${curves ? curveBinding(STEP_CURVES_BINDING) : ''}
${m.shape === 'mesh' ? meshBinding(STEP_MESH_BINDING) : ''}
${m.collision ? DEPTH_BINDING_TEXT : ''}
${movedText(m)}
${STEP_SLOT_TEXT}
${STEP_ENTRIES_TEXT}`,
    [
      STATE_WGSL,
      STEP_STRUCT,
      PARAMS_STRUCT,
      spawnWgsl(m.shape),
      ...(m.attractor || m.vortex || m.killVolume ? [EMITTER_POINT_WGSL] : []),
      ...(m.curlNoise ? [CURL_NOISE_WGSL] : []),
      ...(curves ? [CURVE_WGSL] : []),
      ...(m.collision ? [SCENE_POINT_WGSL] : []),
      stepFoldWgsl(subgroups),
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
      WINDOW_GROUPS_WGSL,
    ],
  )
}

/** `bound`: one workgroup a pool, after the pools' steps, folds the partials both dispatches wrote —
 *  a strided max a lane, then the same fold, by subgroup where the device has them — and writes the
 *  window as the draw's first slot and instance count, and the next window's workgroups. The draw
 *  then takes the live slots' span in slot order, never a slot past it (#755). */
export const boundWgsl = (subgroups: boolean) =>
  wgslProgram(
    /* wgsl */ `${subgroups ? 'enable subgroups;' : ''}
@group(0) @binding(0) var<uniform> step: Step;
@group(0) @binding(1) var<storage, read_write> state: State;
@group(0) @binding(2) var<storage, read_write> partials: array<vec2u>;
@group(0) @binding(3) var<storage, read_write> args: array<u32>;
@compute @workgroup_size(WORKGROUP_THREADS)
fn bound(@builtin(local_invocation_index) local: u32) {
  var span = vec2u(0u);
  // The window's workgroups \`main\` stepped: its rows' padding wrote no partial.
  let stepped = (state.window.instances + (WORKGROUP_THREADS-1u)) / WORKGROUP_THREADS;
  for (var g = local; g < stepped; g += WORKGROUP_THREADS) { span = max(span, partials[g]); }
  for (var g = local; g < step.groups; g += WORKGROUP_THREADS) { span = max(span, partials[windowGroups(step.capacity) + g]); }
  span = foldStep(local, span);
  if (local == 0u) {
    let first = select(0u, ~span.x, span.y != 0u);
    state.window.first = first;
    state.window.instances = span.y - first;
    let grid = groupGrid((span.y - first + (WORKGROUP_THREADS-1u)) / WORKGROUP_THREADS);
    args[0] = grid.x;
    args[1] = grid.y;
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

/** `count`: one invocation per slot of the live window the last `bound` wrote; its workgroup adds
 *  its live slots, then its first lane adds them into the pool's word (`Step.tally`). */
export const countWgsl = () =>
  wgslProgram(
    /* wgsl */ `@group(0) @binding(0) var<uniform> step: Step;
@group(0) @binding(1) var<storage, read> state: State;
@group(0) @binding(2) var<storage, read_write> counts: array<atomic<u32>>;
var<workgroup> tally: atomic<u32>;
@compute @workgroup_size(WORKGROUP_THREADS)
fn count(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) local: u32, @builtin(num_workgroups) n: vec3u) {
  if (local == 0u) { atomicStore(&tally, 0u); }
  workgroupBarrier();
  let k = flatIndex(id, n, WORKGROUP_THREADS);
  if (k < state.window.instances) {
    let p = state.particles[state.window.first + k];
    if (p.position.w < p.velocity.w) { atomicAdd(&tally, 1u); }
  }
  workgroupBarrier();
  if (local == 0u) { atomicAdd(&counts[step.tally], atomicLoad(&tally)); }
}`,
    [STATE_WGSL, STEP_STRUCT, FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL],
  )
