// A pool's draw order: a sorted pool's (`ParticleBirth.sort`), as Niagara sorts a GPU emitter's
// particles by their view depth or distance before its translucent draw (`NiagaraSortKeyGen.usf`),
// or a ribbon's, its particles' birth order (`ParticleBirth.ribbon`): the engine's pool sort
// (`../../../gpu/sort/sortWgsl.ts`) over the pool's live window, each live slot ranked — by its key
// between the window's nearest and farthest, the range one dispatch folds first, the farthest first;
// by the ring's turn it was born in, the oldest first —, the slots of one rank in slot order, the dead
// never listed. Its list is the slots the draw reads its particles at; its total the sprites' instances,
// or twice it a ribbon's vertices.
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslStruct } from '../../../../../math/src/wgsl/decl.ts'
import { POOL_SORT_WGSL, poolSortWordsWgsl } from '../../../gpu/sort/sortWgsl.ts'
import { POOL_SORT_WORDS } from '../../../gpu/sort/sortWords.ts'
import { POOL_RANKS_WGSL } from '../../../gpu/sort/rankWgsl.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'
import { STATE_WGSL } from './stateWgsl.ts'

/** How a pool's particles are ordered: by depth along the view, or distance from the eye; or a
 *  ribbon's, by birth. */
export type SortKey = 'viewDepth' | 'viewDistance' | 'birth'

/** A sort's words, a slot of the image's step slots (`stepSlots.ts`): the eye and the view's
 *  forward axis in the pool's frame, the pool's capacity, the most its list holds, its ring's
 *  next slot, where the oldest births lie (`PoolRing.cursor`), and where it lies in its arena — its
 *  member, whose window it sorts, and its first slot (`arena.ts`). */
export const SORT_STEP = fieldLayout('SortStep', [
  ['eye', 'vec3f'],
  ['capacity', 'u32'],
  ['forward', 'vec3f'],
  ['cursor', 'u32'],
  ['member', 'u32'],
  ['base', 'u32'],
] as const)

/** Words of a sorted list before its slots: the draw's indirect arguments — a disc's vertices, the
 *  live slots listed —, then the key range the sort folds, its least and most key's bits. */
export const SORTED_HEAD = 8
const LOW = 4,
  HIGH = 5
/** A list at its start: no slot listed, the range empty — its least at +∞, its most at 0. */
export const SORTED_START = [4, 0, 0, 0, 0x7f800000, 0, 0, 0]

/** The draw's binding of a sorted pool's list (`particlesWgsl.ts`). */
export const SORTED_BINDING_TEXT = `struct Sorted { head: array<u32, ${SORTED_HEAD}>, slots: array<u32> }
@group(0) @binding(6) var<storage, read> sorted: Sorted;`

/** The range's lanes: a workgroup's least and most key, started empty (`rangeStart`), each live slot
 *  of the window taken in (`rangeLane`), then folded into the list's head (`rangeFlush`). */
const RANGE_TEXT = /* wgsl */ `var<workgroup> low: atomic<u32>;
var<workgroup> high: atomic<u32>;
fn rangeStart() { atomicStore(&low, 0x7f800000u); atomicStore(&high, 0u); }
fn rangeLane(k: u32) {
  if (k < state.heads[sortStep.member].instances && sortAlive(k)) {
    let bits = bitcast<u32>(sortKey(k));
    atomicMin(&low, bits);
    atomicMax(&high, bits);
  }
}
fn rangeFlush() {
  let least = atomicLoad(&low);
  let most = atomicLoad(&high);
  if (most >= least) { atomicMin(&sorted[${LOW}u], least); atomicMax(&sorted[${HIGH}u], most); }
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn sortRange(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) local: u32, @builtin(num_workgroups) n: vec3u) {
  if (local == 0u) { rangeStart(); }
  workgroupBarrier();
  rangeLane(flatIndex(id, n, WORKGROUP_THREADS));
  workgroupBarrier();
  if (local == 0u) { rangeFlush(); }
}`

/** A live slot's rank by its key: its share of the range in `POOL_RANKS` steps, the farthest the
 *  highest. */
const KEY_RANK_TEXT = `
  let least = bitcast<f32>(atomicLoad(&sorted[${LOW}u]));
  let span = bitcast<f32>(atomicLoad(&sorted[${HIGH}u])) - least;
  let share = select(0.0, (sortKey(j) - least) / span, span > 0.0);
  return min(u32(share * f32(POOL_RANKS)), POOL_RANKS - 1u);`

/** A live slot's rank by birth: the slots from the ring's next on were born a turn before those
 *  under it, so rank higher — listed first. */
const BIRTH_RANK_TEXT = `
  return select(0u, 1u, state.heads[sortStep.member].first + j >= sortStep.cursor);`

/**
 * The sort's program of key `key` on the kit's layout (`../../../gpu/sort/sortKit.ts`): the pool's
 * arena's state read — its window, its slots from its first —, the sort's words, the list written —
 * the pool's own slots —, the sort's step at a dynamic offset. A key is 0 or more — a particle
 * behind the eye takes the nearest place —, its bits ordered as the numbers are; a slot's rank is
 * its key's share of the range in `POOL_RANKS` steps, the farthest the highest, so listed first; a
 * ribbon's, the ring's turn it was born in. The places' total sets the draw's instances — a
 * ribbon's two vertices a particle, one instance — and empties the range for the next sort.
 */
export const depthSortWgsl = (key: SortKey) =>
  wgslProgram(
    /* wgsl */ `@group(0) @binding(0) var<storage, read> state: State;
@group(0) @binding(1) var<storage, read_write> sortWords: array<atomic<u32>>;
@group(0) @binding(2) var<storage, read_write> sorted: array<atomic<u32>>;
@group(0) @binding(3) var<uniform> sortStep: SortStep;
fn poolSlotCount() -> u32 { return state.heads[sortStep.member].instances; }
fn sortSlot(j: u32) -> u32 { return state.heads[sortStep.member].first + j; }
fn sortAlive(j: u32) -> bool {
  let p = state.particles[sortStep.base + sortSlot(j)];
  return p.position.w < p.velocity.w;
}
fn sortKey(j: u32) -> f32 {
  let d = state.particles[sortStep.base + sortSlot(j)].position.xyz - sortStep.eye;
  return max(${key === 'viewDepth' ? 'dot(d, sortStep.forward)' : 'length(d)'}, 0.0);
}
fn poolSlotRank(j: u32) -> u32 {
  if (!sortAlive(j)) { return POOL_RANKS; }${key === 'birth' ? BIRTH_RANK_TEXT : KEY_RANK_TEXT}
}
fn poolBurst() -> u32 { return sortStep.capacity; }
fn poolPlaced(total: u32) {
  ${key === 'birth' ? 'atomicStore(&sorted[0u], 2u * total);\n  atomicStore(&sorted[1u], 1u);' : 'atomicStore(&sorted[1u], total);'}
  atomicStore(&sorted[${LOW}u], 0x7f800000u);
  atomicStore(&sorted[${HIGH}u], 0u);
}
fn poolEmit(at: u32, j: u32) { atomicStore(&sorted[${SORTED_HEAD}u + at], sortSlot(j)); }
${RANGE_TEXT}`,
    [
      STATE_WGSL,
      wgslStruct('SortStep', [], SORT_STEP.wgsl),
      POOL_SORT_WGSL,
      POOL_RANKS_WGSL,
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
      poolSortWordsWgsl(
        'sortWords',
        (i) => i,
        (i) => `${POOL_SORT_WORDS}u+${i}`,
      ),
    ],
  )
