// The particle step's programs (`webgpuParticles.ts`): `main` and `emit`, compiled for the modules
// of the emitters that use them (`moduleSet.ts`), each dispatch stepping every pool of its set in
// its arena (`arena.ts`) — as Niagara dispatches the emitters of one script together. A round's
// plan (`planWgsl.ts`) and its bound (`boundWgsl.ts`) are one program each for every pool.
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { stepFoldWgsl } from './stepFoldWgsl.ts'
import { NO_TALLY, STATE_WGSL } from './stateWgsl.ts'
import { PARAMS_STRUCT, SIGHT_STRUCT, STEP_STRUCT } from './stepLayout.ts'
import { MESH_BASE_TEXT, spawnWgsl } from './spawnWgsl.ts'
import {
  CURL_NOISE_WGSL,
  EMITTER_POINT_WGSL,
  FORCE_TEXT,
  KILL_VOLUME_TEXT,
  moveText,
  VORTEX_TURN_TEXT,
} from './forcesWgsl.ts'
import { CURVE_WGSL, tableBinding } from './curveTable.ts'
import type { StepModules } from './moduleSet.ts'
import { COLLISION_TEXT, DEPTH_BINDING_TEXT, SCENE_POINT_WGSL } from './collisionWgsl.ts'
import { WINDOW_GROUPS_WGSL } from './boundWgsl.ts'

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
 *  the step, it moves what is left of it —, else the particle the slot holds; a live one moves. The
 *  pool's slots lie from its `base` in its arena's. */
const STEP_SLOT_TEXT = /* wgsl */ `
fn birthAt(i: u32, s: Step) -> u32 {
 let d = i - s.first;
 return select(d, d + s.capacity, i < s.first);
}
fn stepSlot(i: u32, s: Step) -> bool {
 let k = birthAt(i, s);
 var p: Particle;
 var dt = s.dt;
 if (k < s.count) {
  let t = f32(k + 1u) / f32(s.count);
  p = spawned(s.born + k, t, s);
  dt = (1.0 - t) * s.dt;
 } else {
  p = state.particles[s.base + i];
 }
 if (!(p.position.w < p.velocity.w)) {
  if (k < s.count) { state.particles[s.base + i] = p; }
  return false;
 }
 p = moved(p, dt, s);
 state.particles[s.base + i] = p;
 return p.position.w < p.velocity.w;
}
fn spanOf(i: u32, alive: bool) -> vec2u { return select(vec2u(0u), vec2u(~i, i + 1u), alive); }`

/** The live slots of a counted pool's last step, added into its word of the image's counts
 *  (`Step.tally`, `poolCount.ts`) by its workgroup's first lane: the counts the page reads, taken
 *  as the step writes them, no dispatch of their own. A pool not counted passes it by whole. */
const TALLY_TEXT = /* wgsl */ `var<workgroup> tallied: atomic<u32>;
fn tallyStep(local: u32, s: Step, live: bool) {
  if (s.tally == ${NO_TALLY}u) { return; }
  if (live) { atomicAdd(&tallied, 1u); }
  workgroupBarrier();
  if (local == 0u) { atomicAdd(&counts[s.tally], atomicLoad(&tallied)); }
}`

/** What the pool of entry `j` of the set steps with: its modules' words, the first rows of its
 *  curves and of its mesh shape among the tables, and its sight where it collides. */
const enterText = (m: StepModules) => /* wgsl */ `
fn enter(s: Step, j: u32) {
  params = paramList[s.member];${m.speedCurve ? '\n  curveBase = s.curves;' : ''}${m.shape === 'mesh' ? '\n  meshBase = s.mesh;' : ''}${m.collision ? '\n  sight = sights[j];' : ''}
}`

/** The workgroups of `main` and `emit`, each over the set's entries bound from its first: `main`'s
 *  finds its pool among the starts the plan wrote (`planWgsl.ts`) — its first lane's search handed
 *  to every lane —, then steps its share of the pool's window (`windowLane`); `emit`'s finds its
 *  pool among the births' first workgroups the processor wrote, then steps its share of the births
 *  (`birthLane`). Each lane folds its slot's span — the lane's `xy` —, the first lane writes the
 *  workgroup's partial window where the workgroup holds slots, and a counted pool's last step
 *  tallies its live slots (the lane's `z`), a slot both cover counted by its birth alone. What they
 *  return or branch on before a barrier — a set's count, an entry's tally — is read from
 *  `var<storage, read>` at an index every lane shares, a value WGSL counts uniform: a `read_write`
 *  binding there would refuse the program. */
const STEP_ENTRIES_TEXT = /* wgsl */ `var<workgroup> found: u32;
fn windowEntry(w: u32, n: u32, at: u32) -> u32 {
  if (w >= partials[at + n].x) { return n; }
  var lo = 0u;
  var hi = n;
  while (hi - lo > 1u) { let mid = (lo + hi) / 2u; if (partials[at + mid].x <= w) { lo = mid; } else { hi = mid; } }
  return lo;
}
fn birthEntry(w: u32, n: u32) -> u32 {
  var lo = 0u;
  var hi = n;
  while (hi - lo > 1u) { let mid = (lo + hi) / 2u; if (steps[mid].emitStart <= w) { lo = mid; } else { hi = mid; } }
  return lo;
}
fn windowLane(s: Step, g: u32, local: u32) -> vec3u {
  let k = g * WORKGROUP_THREADS + local;
  let window = state.heads[s.member];
  let i = window.first + k;
  let alive = k < window.instances && stepSlot(i, s);
  return vec3u(spanOf(i, alive), u32(alive && birthAt(i, s) >= s.count));
}
fn birthLane(s: Step, g: u32, local: u32) -> vec3u {
  let k = g * WORKGROUP_THREADS + local;
  let at = s.first + k;
  let i = select(at, at - s.capacity, at >= s.capacity);
  let alive = k < s.count && stepSlot(i, s);
  return vec3u(spanOf(i, alive), u32(alive));
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) local: u32, @builtin(num_workgroups) n: vec3u) {
  let w = flatIndex(wg, n, 1u);
  let first = steps[0];
  if (local == 0u) { found = windowEntry(w, first.setCount, first.setStart); }
  let j = workgroupUniformLoad(&found);
  if (j >= first.setCount) { return; }
  let s = steps[j];
  enter(s, j);
  let g = w - partials[first.setStart + j].x;
  let lane = windowLane(s, g, local);
  let span = foldStep(local, lane.xy);
  if (local == 0u && g * WORKGROUP_THREADS < state.heads[s.member].instances) { partials[s.partials + g] = span; }
  tallyStep(local, s, lane.z != 0u);
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn emit(@builtin(workgroup_id) wg: vec3u, @builtin(local_invocation_index) local: u32, @builtin(num_workgroups) n: vec3u) {
  let w = flatIndex(wg, n, 1u);
  let j = birthEntry(w, steps[0].setCount);
  let s = steps[j];
  enter(s, j);
  let g = w - s.emitStart;
  let lane = birthLane(s, g, local);
  let span = foldStep(local, lane.xy);
  if (local == 0u && g * WORKGROUP_THREADS < s.count) { partials[s.partials + windowGroups(s.capacity) + g] = span; }
  tallyStep(local, s, lane.z != 0u);
}`

/** The step's group: the entries of the image's round from the set's first (a dynamic offset), the
 *  arena's modules' words, state, partials and starts, tables, and the image's counts. */
const BINDINGS_TEXT = /* wgsl */ `@group(0) @binding(0) var<storage, read> steps: array<Step>;
@group(0) @binding(1) var<storage, read> paramList: array<Params>;
@group(0) @binding(2) var<storage, read_write> state: State;
@group(0) @binding(3) var<storage, read_write> partials: array<vec2u>;
${tableBinding(4)}
@group(0) @binding(5) var<storage, read_write> counts: array<atomic<u32>>;
var<private> params: Params;`

/**
 * One invocation per slot that can change, every pool of the set's arena at once: `main` over the
 * windows of the slots alive after each pool's last step, its workgroups the plan's; `emit` over
 * the ring's births of this image, `[first, first + count)` around each pool's capacity. A slot the
 * births cover takes its newborn, drawn on the GPU from its birth number (`spawnWgsl.ts`) — so a
 * slot both cover ends the same —, then a live particle moves (position from the pool's frame), its
 * position and velocity alone changed: its size, rotation and colour are written once, at birth; a
 * dead one nobody gave birth into is left as it is, and a slot outside both is neither alive nor
 * written: the cost follows the live windows and the births, not the slots ever used. The move is
 * the exact one under a constant acceleration, `p += (v + a·dt/2)·dt` then `v += a·dt` — under a
 * drag, the exact exponential (`moveText`) —: the velocity's end alone would add `a·dt²/2` a step,
 * 0.33 m of fall over 2 s at 60 Hz. Each lane then holds its slot's span — its complement and one
 * past it, alive after the step, else 0 —, the workgroup folds them (`subgroups`: by subgroup, else
 * through its memory) and its first lane stores the fold in the workgroup's partial — the window's
 * from the pool's first, the births' past its capacity's workgroups —: no device atomic. The
 * modules `m` the set uses are the program's only forces, shape and tables.
 */
export const stepWgsl = (subgroups: boolean, m: StepModules) =>
  wgslProgram(
    /* wgsl */ `${subgroups ? 'enable subgroups;' : ''}
${BINDINGS_TEXT}
${m.shape === 'mesh' ? MESH_BASE_TEXT : ''}
${m.collision ? DEPTH_BINDING_TEXT : ''}
${movedText(m)}
${STEP_SLOT_TEXT}
${enterText(m)}
${TALLY_TEXT}
${STEP_ENTRIES_TEXT}`,
    [
      STATE_WGSL,
      STEP_STRUCT,
      PARAMS_STRUCT,
      ...(m.collision ? [SIGHT_STRUCT, SCENE_POINT_WGSL] : []),
      spawnWgsl(m.shape),
      ...(m.attractor || m.vortex || m.killVolume ? [EMITTER_POINT_WGSL] : []),
      ...(m.curlNoise ? [CURL_NOISE_WGSL] : []),
      ...(m.speedCurve ? [CURVE_WGSL] : []),
      stepFoldWgsl(subgroups),
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
      WINDOW_GROUPS_WGSL,
    ],
  )
