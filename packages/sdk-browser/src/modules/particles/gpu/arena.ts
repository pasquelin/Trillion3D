// An arena of pools on the device (`arenas.ts`): one state buffer — each member's window, then its
// slots —, its members' modules' words, their tables, their partial windows and the dispatches its
// steps take, shared by every pool it holds, so one dispatch steps every pool of one set of modules
// (`stepEncode.ts`), as Niagara's GPU dispatch steps the instances of one emitter script together. A
// buffer that must hold more is grown by the engine's one growth by copy (`grownByCopy`).
import { grownLength } from '../../../../../math/src/sequence/resized.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { PARTICLE_FLOATS } from '../../../../../sdk-core/src/modules/particles/particles.ts'
import { grownByCopy } from '../../../gpu/core/tableGrowth.ts'
import { retire } from '../../../gpu/core/frameRetire.ts'
import { WORKGROUP_THREADS } from '../../../gpu/dispatch/grid.ts'
import { PARTICLES_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { ARENA_HEAD_BYTES, ARENA_MEMBERS, WINDOW_BYTES } from './stateWgsl.ts'
import { PARAMS } from './stepLayout.ts'
import { createArenaSpace } from './arenaSpace.ts'

/** Bytes of a particle as its arena holds it. */
export const PARTICLE_BYTES = PARTICLE_FLOATS * 4
/** Bytes of one set's or one member's dispatch arguments in the arena's. */
const ARGS_STRIDE = 16
/** Bytes of an arena's dispatch arguments: each member's window's, then each set's of a round
 *  (`memberArgsAt`, `setArgsAt`). */
const ARGS_BYTES = 2 * ARENA_MEMBERS * ARGS_STRIDE
/** Bytes of a row of the arena's tables: one `vec4f`. */
const ROW_BYTES = 16
/** Partial windows before the members': each set's starts of a round, its total after them
 *  (`planWgsl.ts`). */
const STARTS_ROOM = 2 * ARENA_MEMBERS
/** Slots, members and table rows an arena starts with. */
const FIRST_SLOTS = 1024,
  FIRST_MEMBERS = 16,
  FIRST_ROWS = 1024

/** An arena: its room of slots and table rows, its free members, its buffers, the slots and members
 *  they hold, the most slots one buffer binds, and `generation`, a stamp its buffers take when they
 *  are made — at its creation and at each growth —, which no other buffers of any arena ever took:
 *  a group made over the stamp it reads binds this arena's buffers as they are now, and is made
 *  again for a pool that moved to another arena as for one whose arena grew. */
export type Arena = ReturnType<typeof createArena>

/** The last stamp an arena's buffers took (`Arena.generation`). */
let stamps = 0

/** The labels of an arena's buffers: a buffer grown keeps its own, the copy that grows it submitted
 *  under it (`grown`) — handed as written, never read off the buffer, which the reading of the
 *  passes' labels cannot follow (`../../../diagnostic/time/stage/passSites.fixture.ts`). */
const STATE_LABEL = `${PARTICLES_PASS} arena state`,
  PARAMS_LABEL = `${PARTICLES_PASS} arena params`,
  TABLES_LABEL = `${PARTICLES_PASS} arena tables`,
  PARTIALS_LABEL = `${PARTICLES_PASS} arena partials`,
  DISPATCHES_LABEL = `${PARTICLES_PASS} arena dispatches`

/** A buffer of `bytes` on `device`, labelled `label`. */
const bufferOf = (device: GPUDevice, label: string, bytes: number, usage: number) =>
  device.createBuffer({ label, size: bytes, usage })

/** Bytes of the partials of an arena of `slots` slots, `vec2u` each: the starts, then two windows'
 *  worth a member's slots — its window's workgroups, then its births' (`stepWgsl.ts`) —, up to where
 *  slot `slots`'s would start (`partialsAt`). */
const partialBytes = (slots: number) => partialsAt(slots) * 8

/** An arena on `device` holding `slots` slots at first, `most` at the most. */
export function createArena(device: GPUDevice, slots: number, most: number) {
  const room = clamp(slots, FIRST_SLOTS, most),
    { STORAGE, COPY_DST, COPY_SRC, INDIRECT } = GPUBufferUsage
  return {
    device,
    most,
    slots: createArenaSpace(WORKGROUP_THREADS),
    rows: createArenaSpace(1),
    /** Members free below `members`, the lowest taken first. */
    free: [] as number[],
    members: 0,
    held: 0,
    room,
    memberRoom: FIRST_MEMBERS,
    rowRoom: FIRST_ROWS,
    state: bufferOf(
      device,
      STATE_LABEL,
      ARENA_HEAD_BYTES + room * PARTICLE_BYTES,
      STORAGE | INDIRECT | COPY_DST | COPY_SRC,
    ),
    params: bufferOf(
      device,
      PARAMS_LABEL,
      FIRST_MEMBERS * PARAMS.words * 4,
      STORAGE | COPY_DST | COPY_SRC,
    ),
    tables: bufferOf(device, TABLES_LABEL, rowAt(FIRST_ROWS), STORAGE | COPY_DST | COPY_SRC),
    partials: bufferOf(device, PARTIALS_LABEL, partialBytes(room), STORAGE),
    args: bufferOf(device, DISPATCHES_LABEL, ARGS_BYTES, STORAGE | INDIRECT | COPY_DST),
    generation: ++stamps,
    /** The step's groups over its buffers (`stepGroups.ts`), made again when one of them is. */
    groups: undefined as ArenaGroups | undefined,
  }
}

/** The groups an arena's steps bind — its rounds' steps, bounds and plans, and its pools'
 *  re-expressions (`reframeWgsl.ts`) —, and the generations of the buffers they were made over: the
 *  arena's, the image's words' and the counts'. */
export type ArenaGroups = {
  step: GPUBindGroup
  bound: GPUBindGroup
  plan: GPUBindGroup
  reframe: GPUBindGroup
  made: number
  words: number
  counts: GPUBuffer
}

/** `held`, labelled `label`, grown into a buffer of `bytes` of that label, what it held copied ahead
 *  of the frame's encoder under it, then retired (`grownByCopy`). */
function grown(arena: Arena, held: GPUBuffer, bytes: number, label: string) {
  const { device } = arena
  const made = device.createBuffer({ label, size: bytes, usage: held.usage })
  grownByCopy(
    device,
    [held],
    (encoder) => encoder.copyBufferToBuffer(held, 0, made, 0, held.size),
    label,
  )
  arena.generation = ++stamps
  return made
}

/** Makes room in `arena` for `end` slots, grown by the engine's rule up to its most; whether it
 *  holds them. */
export function roomForSlots(arena: Arena, end: number) {
  if (end <= arena.room) return true
  if (end > arena.most) return false
  const room = Math.min(grownLength(arena.room, end), arena.most)
  arena.state = grown(arena, arena.state, ARENA_HEAD_BYTES + room * PARTICLE_BYTES, STATE_LABEL)
  // The partials are written by every step before they are read: made anew, nothing copied.
  retire(arena.device, arena.partials)
  arena.partials = bufferOf(arena.device, PARTIALS_LABEL, partialBytes(room), arena.partials.usage)
  arena.room = room
  return true
}

/** Makes room in `arena` for member `member`'s words. */
function roomForMember(arena: Arena, member: number) {
  if (member < arena.memberRoom) return
  arena.memberRoom = Math.min(grownLength(arena.memberRoom, member + 1), ARENA_MEMBERS)
  arena.params = grown(arena, arena.params, arena.memberRoom * PARAMS.words * 4, PARAMS_LABEL)
}

/** Makes room in `arena`'s tables for `end` rows. */
export function roomForRows(arena: Arena, end: number) {
  if (end <= arena.rowRoom) return
  arena.rowRoom = grownLength(arena.rowRoom, end)
  arena.tables = grown(arena, arena.tables, rowAt(arena.rowRoom), TABLES_LABEL)
}

/** A member of `arena`, the lowest free, its words made room for; none when it holds its most. */
export function takeMember(arena: Arena) {
  const member = arena.free.length ? arena.free.pop()! : arena.members++
  if (member >= ARENA_MEMBERS) {
    arena.members--
    return undefined
  }
  roomForMember(arena, member)
  arena.held++
  return member
}

/** Gives `member` of `arena` back, the free ones kept highest first, the lowest last — where
 *  `takeMember` pops it —: the lower ones moved one on, it takes its place before them. */
export function giveMember(arena: Arena, member: number) {
  const { free } = arena
  arena.held--
  let at = free.length
  free.push(member)
  for (; at > 0 && free[at - 1] < member; at--) free[at] = free[at - 1]
  free[at] = member
}

/** Gives `arena`'s buffers back, retired: the image being encoded may still name them. */
export function freeArena(arena: Arena) {
  for (const buffer of [arena.state, arena.params, arena.tables, arena.partials, arena.args])
    retire(arena.device, buffer)
}

/** The byte offset of member `member`'s window in its arena's state. */
export const headAt = (member: number) => member * WINDOW_BYTES
/** The byte offset of member `member`'s modules' words in its arena's. */
export const paramsAt = (member: number) => member * PARAMS.words * 4
/** The byte offset of member `member`'s window dispatch in its arena's arguments. */
export const memberArgsAt = (member: number) => member * ARGS_STRIDE
/** The slot of a round's first set's dispatch among its arena's arguments, past the members'; set
 *  `s`'s is `s` slots on (`SetHead.args`). */
export const SET_ARGS_FIRST = ARENA_MEMBERS
/** The byte offset of a round's set `set`'s dispatch in its arena's arguments. */
export const setArgsAt = (set: number) => (SET_ARGS_FIRST + set) * ARGS_STRIDE
/** The index of slot `slot`'s first partial window among the arena's (`Step.partials`). */
export const partialsAt = (slot: number) => STARTS_ROOM + (2 * slot) / WORKGROUP_THREADS
/** The byte offset of slot `slot` in the arena's state. */
export const slotAt = (slot: number) => ARENA_HEAD_BYTES + slot * PARTICLE_BYTES
/** The byte offset of row `row` in the arena's tables. */
export const rowAt = (row: number) => row * ROW_BYTES
