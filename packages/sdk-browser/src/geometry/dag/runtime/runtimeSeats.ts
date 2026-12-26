// The world's HLOD actors seated in the slots of a camera cut's packing (`../pack/packSlots.ts`):
// each loaded cell's actor takes one, and leaves it once the cell is let go.
import { INFO_SHIFT_WORD, RECORD_SHIFT_WORD, ROOT_WORD } from '../frameTable.ts'
import {
  seatActor,
  SLOT_CLUSTERS,
  slotsOf,
  slotSpans,
  unseatActor,
  type DagSlots,
} from '../pack/packSlots.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { gpuDeviceLedgerOf } from '../../../gpu/core/deviceLedger.ts'
import { CLUSTER_INFO_BYTES } from '../info/clusterInfoLayout.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { UNSEATED } from '../../selection/placements.ts'
import type { DagRoot } from '../types.ts'
import { instanceOf } from '../worlds/worldLinks.ts'
import { sendPrimitives } from './runtimeAppend.ts'
import { parkRoot, voidCuts, type DagRun } from './runtimeOps.ts'

/** The seats of a cut whose actors take slots in turn, as the session reads them. */
export type CutSeats = {
  /** Cell `cell`'s actor takes a slot: now, or once one that holds it is free. */
  hold(cell: number): void
  /** Cell `cell` is let go: its actor leaves its slot. */
  release(cell: number): void
  /** Whether placement `w` may read its pages as resident: none does while it has no slot, or as it
   *  leaves it. */
  seated(w: number): boolean
  /** The rank of an actor of instance `instance` of the chain in a slot, -1 for none: one whose pose
   *  the device reads while any actor of the instance can be met. */
  carrier(instance: number): number
  /** Moves each time a placement takes or leaves a slot. */
  readonly revision: number
  /** How many actors wait for slots that none leaves. */
  readonly waiting: number
  /** The slots the actors of the loaded cells ask, where they take most of the packing's
   *  (`SLOTS_FULL`) or some wait for slots that none leaves: more are owed (`../slotGrowth.ts`),
   *  unless the packing holds the most it takes, or as many were refused (`RETRY_SLOTS`). Else 0. */
  readonly owed: number
  /** The cells whose actor is in slots it does not leave, or waits for some. */
  cells(): number[]
  /** Whether cell `cell`'s actor is in slots, those it leaves included. */
  holds(cell: number): boolean
  /** Whether a placement took or left a slot since `takeMoved`. */
  readonly moved: boolean
  /** Each placement that took or left a slot since the last call, told once with the shift of its
   *  cluster records before (`PackedDag.infoShift`). */
  takeMoved(visit: (w: number, was: number) => void): void
}

/** The part of its slots a packing's actors take before more are owed: made while the last
 *  ones are still free, so the actors that load meanwhile wait for none. */
const SLOTS_FULL = 3 / 4

/** The slots more the loaded cells ask before those the device refused are asked again: an actor
 *  loaded at a time asks no growth each. */
const RETRY_SLOTS = 64

/** An actor in slots, `at` the first: its placements, and whether it leaves it. */
type Seat = { at: number; placements: readonly number[]; leaving: boolean }

/** The bytes the device holds, and those its budget still admits. */
type Memory = { bytes: number; room: number }

type Seats = {
  run: DagRun
  /** The seat of each cell's actor, the slots taken, and the cells whose actor waits for one. */
  seatOf: Map<number, Seat>
  taken: Uint8Array
  /** No slot before it is free. */
  firstFree: number
  /** The memory as the growth on its way was asked (`memoryOf`). */
  asking?: Memory
  /** The slots asked as the device last refused more, and the memory then: none asked again before
   *  `RETRY_SLOTS` past, or room for as many (`roomSince`). */
  refused?: Memory & { asked: number }
  waiting: Set<number>
  /** The slots the actors seated for good and those waiting ask. */
  asked: number
  leaving: number
  /** Per instance of the chain, an actor of it packed in no slot: one always loaded. */
  fixed: ReadonlyMap<number, number>
  away: Uint8Array
  moved: Map<number, number>
  revision: number
}

/** The placements of cell `cell`'s actor, one an instance of the chain. */
function placementsOf({ resources }: DagRun, cell: number) {
  const { actorAt, cells, instances } = resources.packed.world!,
    placements: number[] = []
  if (cell >= cells) return placements
  for (let k = 0; k < instances; k++) {
    const w = actorAt[k * cells + cell]
    if (w >= 0) placements.push(w)
  }
  return placements
}

/** The actor `placements` place. */
const actorOf = ({ run }: Seats, placements: readonly number[]) =>
  run.resources.packed.worldSources[placements[0]] as DagRoot

/** The first of `count` slots free in a row, of one block (`DagSlots.blocks`), -1 for none. */
function freeSlots(s: Seats, count: number) {
  const { taken } = s
  while (taken[s.firstFree]) s.firstFree++
  for (const block of slotsIn(s).blocks)
    for (let at = Math.max(block.at, s.firstFree), row = 0; at < block.at + block.count; at++) {
      row = taken[at] ? 0 : row + 1
      if (row === count) return at + 1 - count
    }
  return -1
}

/** The packing's slots. */
const slotsIn = ({ run }: Seats): DagSlots => run.resources.packed.slots!

/** Slots `at` on of actor `root` are taken, or free again. */
function mark(s: Seats, at: number, root: DagRoot, taken: boolean) {
  s.taken.fill(Number(taken), at, at + slotsOf(root))
  if (!taken) s.firstFree = Math.min(s.firstFree, at)
}

/** The words that lead placement `w` to its slot, sent. */
function sendShifts({ resources }: DagRun, w: number) {
  const { packed, frames } = resources
  frames.writeWord(w, RECORD_SHIFT_WORD, packed.recordShift[w])
  frames.writeWord(w, INFO_SHIFT_WORD, packed.infoShift[w])
}

/** `seat`'s placements are walked again, but those whose row is parked. */
function draw(s: Seats, { at, placements }: Seat) {
  const { run } = s,
    { packed, frames } = run.resources,
    [nodeBase] = slotSpans(packed.slots!, at, actorOf(s, placements)).nodes
  for (const w of placements) {
    packed.rootBases[w] = nodeBase
    if (!(packed.worldSources[w] as DagRoot).parked) {
      packed.rootNodes[w] = packed.rootBases[w]
      frames.writeWord(w, ROOT_WORD, packed.rootNodes[w])
      run.boxes.mark(w)
      run.tree?.touch(w)
    }
    s.away[w] = 0
  }
  // An actor that arrives withdraws nothing: the cut in hand stays adoptable.
  voidCuts(run.state, false)
}

/** The shift each of `placements` had before it moved, kept from its first move on. */
function note(s: Seats, placements: readonly number[]) {
  const { infoShift } = s.run.resources.packed
  s.revision++
  for (const w of placements) if (!s.moved.has(w)) s.moved.set(w, infoShift[w])
}

/** Cell `cell`'s actor seated; false while too few slots in a row are free. */
function seat(s: Seats, cell: number, placements: readonly number[]) {
  const { run } = s,
    { packed } = run.resources,
    root = actorOf(s, placements)
  const at = freeSlots(s, slotsOf(root))
  if (at < 0) return false
  note(s, placements)
  seatActor(packed, at, placements)
  mark(s, at, root, true)
  // Its records read nothing resident before any kernel reads them.
  run.uploadResidency.reseat(at)
  sendPrimitives(run.resources, slotSpans(packed.slots!, at, root))
  for (const w of placements) {
    sendShifts(run, w)
    run.links?.actorSeated(w)
  }
  const taken = { at, placements, leaving: false }
  s.seatOf.set(cell, taken)
  draw(s, taken)
  return true
}

function hold(s: Seats, cell: number) {
  const held = s.seatOf.get(cell)
  if (held) {
    if (!held.leaving) return
    held.leaving = false
    s.leaving--
    s.asked += slotsOf(actorOf(s, held.placements))
    note(s, held.placements)
    return draw(s, held)
  }
  const placements = placementsOf(s.run, cell)
  // An actor always loaded is packed whole, in no slot (`../pack/packSlots.ts`, `slotted`).
  if (!placements.length || s.run.resources.packed.infoShift[placements[0]] !== UNSEATED) return
  if (s.waiting.has(cell)) return
  // One whose records are not in has nothing to seat: its cell still waits for it (`comesLate`).
  const { late } = actorOf(s, placements).hlod!
  if (late && !late.made) return
  s.asked += slotsOf(actorOf(s, placements))
  if (!seat(s, cell, placements)) s.waiting.add(cell)
}

/** The actors that wait for slots none leaves. */
const waitingOf = ({ leaving, waiting }: Seats) => (leaving ? 0 : waiting.size)

/** Per instance of the chain, its first actor packed in no slot. */
function fixedOf({ worldSources, infoShift, live }: DagRun['resources']['packed']) {
  const fixed = new Map<number, number>()
  for (let w = 0; w < live!.worlds; w++) {
    const root = worldSources[w] as DagRoot
    if (root.hlod && infoShift[w] !== UNSEATED && !fixed.has(instanceOf(root)))
      fixed.set(instanceOf(root), w)
  }
  return fixed
}

/** A placement of instance `instance` that stays readable: its actor always loaded, else the first in
 *  slots it does not leave — found at the first seat, but for an actor the instance does not hold. */
function carrierOf({ run, seatOf, fixed }: Seats, instance: number) {
  const always = fixed.get(instance)
  if (always !== undefined) return always
  const { worldSources } = run.resources.packed
  for (const { placements, leaving } of seatOf.values())
    for (const w of placements)
      if (!leaving && instanceOf(worldSources[w] as DagRoot) === instance) return w
  return -1
}

function release(s: Seats, cell: number) {
  const held = s.seatOf.get(cell)
  if (s.waiting.delete(cell)) s.asked -= slotsOf(actorOf(s, placementsOf(s.run, cell)))
  if (!held || held.leaving) return
  held.leaving = true
  s.asked -= slotsOf(actorOf(s, held.placements))
  s.leaving++
  note(s, held.placements)
  for (const w of held.placements) {
    s.away[w] = 1
    s.run.resources.packed.rootBases[w] = NO_INDEX
    parkRoot(s.run, w, true)
  }
}

/** The slots whose actor left and holds nothing resident any more are free — its cluster records let
 *  go with its pages —, and the actors waiting take them. */
function settle(s: Seats) {
  if (!s.leaving) return
  const { packed } = s.run.resources
  for (const [cell, { at, placements, leaving }] of s.seatOf) {
    if (!leaving || s.run.uploadResidency.slotHeld(at)) continue
    note(s, placements)
    unseatActor(packed, at, placements)
    for (const w of placements) {
      sendShifts(s.run, w)
      s.run.links?.actorLeft(w)
    }
    s.seatOf.delete(cell)
    mark(s, at, actorOf(s, placements), false)
    s.leaving--
  }
  seatWaiting(s)
}

/** The actors that wait take the slots free. */
function seatWaiting(s: Seats) {
  // Once so many in a row are not free, no actor that asks as many is tried.
  let refused = Infinity
  for (const cell of s.waiting) {
    const placements = placementsOf(s.run, cell),
      count = slotsOf(actorOf(s, placements))
    if (count >= refused) continue
    if (seat(s, cell, placements)) s.waiting.delete(cell)
    else refused = count
  }
}

/** The memory now (`GpuDeviceLedger`): without a ledger none is known, without a budget its room has
 *  no end. */
function memoryOf({ run }: Seats): Memory {
  const { bytes = 0, room = Infinity } = gpuDeviceLedgerOf(run.resources.device) ?? {}
  return { bytes, room }
}

/** The growth asked was refused: the memory noted is the least held and the most room since it was
 *  asked, so that what comes and goes meanwhile never reads as memory let go. */
function refuse(s: Seats, asked: number) {
  const now = memoryOf(s),
    { bytes, room } = s.asking ?? now
  s.refused = { asked, bytes: Math.min(bytes, now.bytes), room: Math.max(room, now.room) }
}

/** Whether the device holds less than at the refusal `was`, or its budget admits more, by the cluster
 *  records of `RETRY_SLOTS` slots: what lets some be made. */
function roomSince(s: Seats, was: Memory) {
  const { bytes, room } = memoryOf(s),
    step = RETRY_SLOTS * SLOT_CLUSTERS * CLUSTER_INFO_BYTES
  return bytes <= was.bytes - step || (was.room < Infinity && room >= was.room + step)
}

/** The slots the loaded cells' actors ask where more are owed (`CutSeats.owed`). Once the device
 *  refused some, `RETRY_SLOTS` more are to be asked, and the room it gave instead near its end. */
function owedOf(s: Seats) {
  const { asked, refused, taken } = s,
    waits = waitingOf(s) > 0
  if (!waits && asked <= SLOTS_FULL * taken.length) return 0
  if (taken.length >= slotsIn(s).most) return 0
  if (refused === undefined) return asked
  const full = waits || asked + RETRY_SLOTS > taken.length
  return roomSince(s, refused) || (full && asked >= refused.asked + RETRY_SLOTS) ? asked : 0
}

/** How many slots more those owed take, the most first: as many again as are asked, half as many,
 *  what is asked till a refusal is tried again and as much ahead (`RETRY_SLOTS`), else what is asked
 *  alone — a row for the largest that waits at least —, within the most the packing takes. */
function moreOf(s: Seats) {
  const { asked, taken } = s,
    held = taken.length
  let largest = 0
  for (const cell of s.waiting)
    largest = Math.max(largest, slotsOf(actorOf(s, placementsOf(s.run, cell))))
  const rooms = [2 * asked, Math.ceil(1.5 * asked), asked + 2 * RETRY_SLOTS, asked]
  const counts = rooms.map((room, k) =>
    clamp(Math.min(room, rooms[Math.max(0, k - 1)]) - held, largest, slotsIn(s).most - held),
  )
  return counts.filter((count, k) => count > 0 && (!k || count < counts[k - 1]))
}

/** The packing took more slots, empty (`../slotGrowth.ts`): the actors that wait take them. */
function widen(s: Seats) {
  const taken = new Uint8Array(slotsIn(s).count)
  taken.set(s.taken)
  s.taken = taken
  s.run.uploadResidency.append()
  seatWaiting(s)
}

/**
 * The seats of `run`'s cut, none where its packing keeps no slot: an actor is drawn once it is
 * seated and its pages read resident. One that finds no slot waits, as one whose bytes are late: its
 * cell's roots count missing (`../worlds/worldFollow.ts`), and the coarser actor draws on.
 *
 * An actor that leaves is walked no more at once; its slot is free only once its pages read resident
 * nowhere — the next residency pass, which lets its cluster records go (`settle`) —, so no record of it
 * is ever read as another's. Its ranks are its own whatever sits in the slot: a readback on its way
 * names it still.
 *
 * Cost: O(clusters of the actor) per seat taken, nothing in a frame where none moves.
 */
export function createSeats(run: DagRun): (CutSeats & { settle(): void }) | undefined {
  const { packed } = run.resources
  if (!packed.slots || !packed.world) return undefined
  const s: Seats = {
    run,
    seatOf: new Map(),
    taken: new Uint8Array(packed.slots.count),
    firstFree: 0,
    waiting: new Set(),
    asked: 0,
    fixed: fixedOf(packed),
    leaving: 0,
    away: Uint8Array.from(packed.infoShift, (shift) => Number(shift === UNSEATED)),
    moved: new Map(),
    revision: 0,
  }
  run.state.slots = {
    get owed() {
      return owedOf(s)
    },
    ask() {
      s.asking = memoryOf(s)
      return owedOf(s)
    },
    more: () => moreOf(s),
    grown: () => widen(s),
    refuse: (asked) => refuse(s, asked),
  }
  const live = () => !run.state.disposed && !run.state.dead
  return {
    hold: (cell) => live() && hold(s, cell),
    release: (cell) => live() && release(s, cell),
    seated: (w) => s.away[w] === 0,
    carrier: (instance) => carrierOf(s, instance),
    get revision() {
      return s.revision
    },
    get waiting() {
      return waitingOf(s)
    },
    get owed() {
      return owedOf(s)
    },
    cells: () => [
      ...s.waiting,
      ...[...s.seatOf].flatMap(([cell, { leaving }]) => (leaving ? [] : [cell])),
    ],
    holds: (cell) => s.seatOf.has(cell),
    get moved() {
      return s.moved.size > 0
    },
    takeMoved(visit) {
      const moved = [...s.moved]
      s.moved.clear()
      for (const [w, was] of moved) visit(w, was)
    },
    settle: () => settle(s),
  }
}
