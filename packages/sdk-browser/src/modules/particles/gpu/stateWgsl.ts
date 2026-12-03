import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/** Pools an arena holds at the most (`arena.ts`): each one's window a head of the arena's state. */
export const ARENA_MEMBERS = 1024

/** Bytes of a pool's window, its head in its arena's state: the draw's indirect arguments — a
 *  disc's vertices, the instances the window holds —, then the window's first slot and three pad
 *  words. */
export const WINDOW_BYTES = 32

/** Bytes of an arena's state before its particles: one window a member. */
export const ARENA_HEAD_BYTES = ARENA_MEMBERS * WINDOW_BYTES

/** A count no pool reads: the step tallies nothing for it (`Step.tally`). */
export const NO_TALLY = 0xffffffff

/** An arena's state as the step writes it: each member's window, then the slots of every member,
 *  a member's from its `base` (`arena.ts`). */
export const STATE_WGSL = wgslBlock(
  'STATE_WGSL',
  [],
  `
struct Particle { position: vec4f, velocity: vec4f, shape: vec4f, color: vec4f }
struct Window { vertices: u32, instances: u32, firstVertex: u32, firstInstance: u32, first: u32, pad0: u32, pad1: u32, pad2: u32 }
struct State { heads: array<Window, ${ARENA_MEMBERS}>, particles: array<Particle> }`,
)
