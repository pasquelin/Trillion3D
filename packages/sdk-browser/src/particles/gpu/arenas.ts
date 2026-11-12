// The arenas a renderer's pools live in (`arena.ts`): a pool joins the first with a member and room
// for its slots — grown up to what one buffer binds —, else a new one; it leaves them at its end, an
// arena left by its last pool given back. A pool given another capacity takes a room of that size in
// its arena, else a member and a room in another, its newest live particles carried there
// (`poolReshape.ts`). A pool's slots, which another pool may have held, are cleared before its next
// step; so are a pool's whose time ahead skipped what leaves nothing alive (`poolStep.ts`).
import { alignDown } from '../../../../math/src/scalar/integers.ts'
import { WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { PARTICLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  createArena,
  freeArena,
  giveMember,
  PARTICLE_BYTES,
  roomForSlots,
  slotAt,
  takeMember,
  type Arena,
} from './arena.ts'
import type { Range } from './arenaSpace.ts'
import { ARENA_HEAD_BYTES } from './stateWgsl.ts'

/** Where a pool lives: its arena, its member, its slots. */
export type Placement = { arena: Arena; member: number; slots: Range }

/** The live particles a reshape carries: births `born − count` to `born`, from a ring of `was`
 *  slots at slot `from` of `source`'s state, into a ring of `now` at slot `into` of `target`'s,
 *  through slot `at` of the image's carry buffer. */
type Carry = {
  source: Arena
  from: number
  was: number
  target: Arena
  into: number
  now: number
  born: number
  count: number
  at: number
}

/** The slots a pool of `capacity` takes in its arena: `capacity` rounded up to a workgroup's
 *  multiple, so its partial windows, two a workgroup of its slots, start whole (`partialsAt`). */
export const slotsOf = (capacity: number) =>
  Math.ceil(capacity / WORKGROUP_THREADS) * WORKGROUP_THREADS

/** The most slots an arena binds under `bytes`, the device's storage binding. */
export const arenaSlots = (bytes: number) =>
  alignDown(Math.max(0, bytes - ARENA_HEAD_BYTES) / PARTICLE_BYTES, WORKGROUP_THREADS)

/** `capacity`'s slots in `arena` — a member and a range of its room, grown —; none where it holds
 *  no more. */
function placeIn(arena: Arena, capacity: number): Placement | undefined {
  const member = takeMember(arena)
  if (member === undefined) return undefined
  const slots = arena.slots.take(slotsOf(capacity))
  if (roomForSlots(arena, slots.start + slots.size)) return { arena, member, slots }
  arena.slots.give(slots)
  giveMember(arena, member)
  return undefined
}

/** Copies in `encoder` the births of `carry` between its rings and `buffer` from slot `at`: out of
 *  the source's ring (`out`), else into the target's, in runs no ring wraps inside — two at most. */
function carryRuns(encoder: GPUCommandEncoder, carry: Carry, buffer: GPUBuffer, out: boolean) {
  const { born, count } = carry,
    ring = out ? carry.was : carry.now
  for (let birth = born - count, left = count; left > 0;) {
    const slot = birth % ring,
      run = Math.min(left, ring - slot),
      held = (carry.at + birth - (born - count)) * PARTICLE_BYTES,
      bytes = run * PARTICLE_BYTES
    if (out)
      encoder.copyBufferToBuffer(carry.source.state, slotAt(carry.from + slot), buffer, held, bytes)
    else
      encoder.copyBufferToBuffer(buffer, held, carry.target.state, slotAt(carry.into + slot), bytes)
    birth += run
    left -= run
  }
}

/** What an image asks of the arenas, kept from image to image, the first `count` its own: written
 *  in place, never emptied by its length (docs/engine/rules-across-files.md, "No garbage in a
 *  frame"), let go once encoded — no pool given back is held by it. */
type Asked<T> = { count: number; readonly items: T[] }

const asked = <T>(): Asked<T> => ({ count: 0, items: [] })

/** Adds `item` to `list`. */
function ask<T>(list: Asked<T>, item: T) {
  list.items[list.count++] = item
}

/** Lets go of what `list` holds, its count 0. */
function letGo<T>(list: Asked<T>) {
  ;(list.items as unknown[]).fill(undefined, 0, list.count)
  list.count = 0
}

/** What the arenas keep: the device, the most slots one arena binds, the arenas, and since the last
 *  image the places to clear, the carries and the slots they carry, and the places to empty. */
type Held = {
  device: GPUDevice
  most: number
  list: Arena[]
  clears: Asked<Placement>
  carries: Asked<Carry>
  carried: number
  empties: Asked<Placement>
}

/** Clears in `encoder` the slots of each of `places` whose arena is among `list`. */
function clearAll(encoder: GPUCommandEncoder, list: readonly Arena[], places: Asked<Placement>) {
  for (let at = 0; at < places.count; at++) {
    const { arena, slots } = places.items[at]
    if (list.includes(arena))
      encoder.clearBuffer(arena.state, slotAt(slots.start), slots.size * PARTICLE_BYTES)
  }
}

/** Gives `slots` and `member` back to `arena`, the arena freed, out of `held`'s, where it then
 *  holds no pool. */
function vacate(held: Held, arena: Arena, member: number, slots: Range) {
  arena.slots.give(slots)
  giveMember(arena, member)
  if (arena.held) return
  freeArena(arena)
  held.list.splice(held.list.indexOf(arena), 1)
}

/** A place of `capacity` among `held`'s arenas: in the first that holds it, else in a new one. */
function placed(held: Held, capacity: number) {
  const { list } = held
  for (let at = 0; at < list.length; at++) {
    const found = placeIn(list[at], capacity)
    if (found) return found
  }
  const arena = createArena(held.device, slotsOf(capacity), held.most)
  list.push(arena)
  return placeIn(arena, capacity)!
}

/** `kept`'s room made one of `capacity`'s slots: kept where it holds as many, else another of its
 *  arena, else a member and a room in another, its own given back. Whether its arena changed. */
function resize(held: Held, kept: Placement, capacity: number) {
  const size = slotsOf(capacity),
    { arena } = kept
  if (size === kept.slots.size) return false
  arena.slots.give(kept.slots)
  const slots = arena.slots.take(size)
  if (roomForSlots(arena, slots.start + slots.size)) {
    kept.slots = slots
    return false
  }
  vacate(held, arena, kept.member, slots)
  Object.assign(kept, placed(held, capacity))
  return true
}

/** Gives `kept`, a ring of `was` slots, the room of a ring of `now` (`resize`), cleared, the newest
 *  `count` of its `born` births carried into it at the next `prepare`. Whether its arena changed: its
 *  member is then another. */
function reshape(
  held: Held,
  kept: Placement,
  was: number,
  now: number,
  born: number,
  count: number,
) {
  const source = kept.arena,
    from = kept.slots.start
  const moved = resize(held, kept, now)
  ask(held.clears, kept)
  if (!count) return moved
  const { arena: target, slots } = kept
  ask(held.carries, {
    source,
    from,
    was,
    target,
    into: slots.start,
    now,
    born,
    count,
    at: held.carried,
  })
  held.carried += count
  return moved
}

/**
 * Encodes in `encoder` `held`'s carries out of the slots they leave, then the clears of the slots
 * placed or reshaped since the last image, then the carries into the slots they take, through one
 * buffer of the image, then the clears of the places emptied, a carry into one of them cleared with
 * it; nothing where none is due. Each is let go once encoded: an image dropped unsubmitted
 * (`dropSubmitted`) loses them with its whole step — its births, its time and its windows were
 * counted as it was planned (`stepPlan.ts`) —, as it loses every pass; keeping these alone would
 * not give the step back.
 */
function prepare(held: Held, encoder: GPUCommandEncoder) {
  const { device, list, clears, carries, carried, empties } = held
  const buffer =
    carried > 0
      ? device.createBuffer({
          label: `${PARTICLES_PASS} carry`,
          size: carried * PARTICLE_BYTES,
          usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
        })
      : undefined
  for (let at = 0; at < carries.count; at++) carryRuns(encoder, carries.items[at], buffer!, true)
  clearAll(encoder, list, clears)
  for (let at = 0; at < carries.count; at++) carryRuns(encoder, carries.items[at], buffer!, false)
  clearAll(encoder, list, empties)
  if (buffer) retire(device, buffer)
  letGo(clears)
  letGo(carries)
  letGo(empties)
  held.carried = 0
}

/**
 * The arenas on `device`, each binding `most` slots at the most: `place` gives a pool of `capacity`
 * its place — none where one arena cannot bind it —, `leave` gives a place back, an arena left
 * empty given back with it; `reshape` gives a place the room of another capacity, its newest live
 * particles carried; `empty` asks a place's slots cleared, every particle it held gone. `prepare`
 * encodes, ahead of the image's pass, every carry out of the slots it leaves, then the clears of the
 * slots placed or reshaped since the last image — a slot another pool held is dead to the one that
 * takes it, a room no pool held left as its buffer was made —, then every carry into the slots it
 * takes, then the clears of the places emptied: an image that places, reshapes and empties nothing
 * encodes and makes nothing.
 */
export function createArenas(device: GPUDevice, most: number) {
  const held: Held = {
    device,
    most,
    list: [],
    clears: asked(),
    carries: asked(),
    carried: 0,
    empties: asked(),
  }
  return {
    list: held.list,
    place(capacity: number) {
      if (slotsOf(capacity) > most) return undefined
      const made = placed(held, capacity)
      if (!made.arena.slots.fresh) ask(held.clears, made)
      return made
    },
    leave: ({ arena, member, slots }: Placement) => vacate(held, arena, member, slots),
    reshape: (kept: Placement, was: number, now: number, born: number, count: number) =>
      reshape(held, kept, was, now, born, count),
    empty: (kept: Placement) => ask(held.empties, kept),
    prepare: (encoder: GPUCommandEncoder) => prepare(held, encoder),
    dispose() {
      for (const arena of held.list) freeArena(arena)
      held.list.length = 0
    },
  }
}

/** A renderer's arenas (`createArenas`). */
export type Arenas = ReturnType<typeof createArenas>
