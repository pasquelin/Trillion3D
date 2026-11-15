// The re-expression of a pool's live particles in the frame its space switched to
// (`poolReshape.ts`, `ParticlePool.reframe`): one program for every pool of every arena.
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslStruct } from '../../../../../math/src/wgsl/decl.ts'
import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'
import { STATE_WGSL } from './stateWgsl.ts'

/** A re-expression's words, a slot of the image's (`stepSlots.ts`): the move's three rows, each its
 *  turn's row then its shift, and where the pool lies in its arena — its member and first slot. */
export const REFRAME = fieldLayout('Reframe', [
  ['rows', 'array<vec4f,3>'],
  ['member', 'u32'],
  ['base', 'u32'],
] as const)
const REFRAME_STRUCT = wgslStruct('Reframe', [], REFRAME.wgsl)

/** `reframe`: one invocation per slot of the pool's live window the last `bound` wrote, its
 *  workgroups that bound's dispatch; a live particle's position takes the move — `p' = R p + s`, row
 *  by row — and its velocity the turn alone, its age, life, size, turn and colour as they were; a
 *  dead slot is left as it is. */
export const reframeWgsl = () =>
  wgslProgram(
    /* wgsl */ `@group(0) @binding(0) var<uniform> framing: Reframe;
@group(0) @binding(1) var<storage, read_write> state: State;
@compute @workgroup_size(WORKGROUP_THREADS)
fn reframe(@builtin(global_invocation_id) id: vec3u, @builtin(num_workgroups) n: vec3u) {
  let k = flatIndex(id, n, WORKGROUP_THREADS);
  let window = state.heads[framing.member];
  if (k >= window.instances) { return; }
  let i = framing.base + window.first + k;
  let p = state.particles[i];
  if (!(p.position.w < p.velocity.w)) { return; }
  let r = framing.rows;
  let x = p.position.xyz;
  let v = p.velocity.xyz;
  let at = vec3f(dot(r[0].xyz, x), dot(r[1].xyz, x), dot(r[2].xyz, x)) + vec3f(r[0].w, r[1].w, r[2].w);
  let going = vec3f(dot(r[0].xyz, v), dot(r[1].xyz, v), dot(r[2].xyz, v));
  state.particles[i] = Particle(vec4f(at, p.position.w), vec4f(going, p.velocity.w), p.shape, p.color);
}`,
    [REFRAME_STRUCT, STATE_WGSL, FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL],
  )
