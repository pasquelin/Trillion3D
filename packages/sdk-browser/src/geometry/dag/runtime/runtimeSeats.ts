// The world's HLOD actors seated in the slots of a camera cut's packing (`../pack/packSlots.ts`):
// each loaded cell's actor takes one, and leaves it once the cell is let go.
import { INFO_SHIFT_WORD, RECORD_SHIFT_WORD, ROOT_WORD } from '../frameTable.ts'
import { fitsSlot, seatActor, unseatActor } from '../pack/packSlots.ts'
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
  /** How many actors wait for a slot that none leaves: what a cut of more slots seats. */
  readonly waiting: number
  /** Whether a placement took or left a slot since `takeMoved`. */
  readonly moved: boolean
  /** Each placement that took or left a slot since the last call, told once with the shift of its
   *  cluster records before (`PackedDag.infoShift`). */
  takeMoved(visit: (w: number, was: number) => void): void
}

/** An actor in a slot: its placements, and whether it leaves it. */
type Seat = { at: number; placements: readonly number[]; leaving: boolean }

type Seats = {
  run: DagRun
  /** The seat of each cell's actor, the slots taken, and the cells whose actor waits for one. */
  seatOf: Map<number, Seat>
  taken: Uint8Array
  waiting: Set<number>
  leaving: number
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

/** The least slot free that holds actor `root`, -1 for none: they are laid the least first. */
const freeSlot = ({ run, taken }: Seats, root: DagRoot) =>
  run.resources.packed.slots!.slots.findIndex((slot, at) => !taken[at] && fitsSlot(slot, root))

/** The words that lead placement `w` to its slot, sent. */
function sendShifts({ resources }: DagRun, w: number) {
  const { packed, frames } = resources
  frames.writeWord(w, RECORD_SHIFT_WORD, packed.recordShift[w])
  frames.writeWord(w, INFO_SHIFT_WORD, packed.infoShift[w])
}

/** `seat`'s placements are walked again, but those whose row is parked. */
function draw(s: Seats, { at, placements }: Seat) {
  const { run } = s,
    { packed, frames } = run.resources
  for (const w of placements) {
    packed.rootBases[w] = packed.slots!.slots[at].nodeBase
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

/** Cell `cell`'s actor seated; false while no slot holds it. */
function seat(s: Seats, cell: number, placements: readonly number[]) {
  const { run } = s,
    { packed } = run.resources
  const at = freeSlot(s, packed.worldSources[placements[0]] as DagRoot)
  if (at < 0) return false
  note(s, placements)
  seatActor(packed, at, placements)
  s.taken[at] = 1
  // Its records read nothing resident before any kernel reads them.
  run.uploadResidency.reseat(at)
  const slot = packed.slots!.slots[at],
    { pageCount } = packed.cutLinks[placements[0]]
  sendPrimitives(run.resources, {
    nodes: [slot.nodeBase, slot.nodeBase + slot.nodes],
    records: [slot.recordBase, slot.recordBase + pageCount],
  })
  for (const w of placements) sendShifts(run, w)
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
    note(s, held.placements)
    return draw(s, held)
  }
  const placements = placementsOf(s.run, cell)
  // An actor a growth appended is packed whole, in no slot.
  if (!placements.length || s.run.resources.packed.infoShift[placements[0]] !== UNSEATED) return
  if (!seat(s, cell, placements)) s.waiting.add(cell)
}

/** The first placement of instance `instance` in a slot it does not leave: found at the first seat,
 *  but for an actor the instance does not hold. */
function carrierOf({ run, seatOf }: Seats, instance: number) {
  const { worldSources } = run.resources.packed
  for (const { placements, leaving } of seatOf.values())
    for (const w of placements)
      if (!leaving && instanceOf(worldSources[w] as DagRoot) === instance) return w
  return -1
}

function release(s: Seats, cell: number) {
  s.waiting.delete(cell)
  const held = s.seatOf.get(cell)
  if (!held || held.leaving) return
  held.leaving = true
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
    for (const w of placements) sendShifts(s.run, w)
    s.seatOf.delete(cell)
    s.taken[at] = 0
    s.leaving--
  }
  for (const cell of s.waiting) if (seat(s, cell, placementsOf(s.run, cell))) s.waiting.delete(cell)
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
    taken: new Uint8Array(packed.slots.slots.length),
    waiting: new Set(),
    leaving: 0,
    away: Uint8Array.from(packed.infoShift, (shift) => Number(shift === UNSEATED)),
    moved: new Map(),
    revision: 0,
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
      return s.leaving ? 0 : s.waiting.size
    },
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
