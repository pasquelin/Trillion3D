import type { ClusterStructureIndex } from '../selection/types.ts'
import { createSparseInts, SPARSE_IDS } from './sparseInts.ts'
import { finerGroup, rootCounts } from './links.ts'

/**
 * THE RESIDENCY THE CUT RULE READS (`./rule.ts`), derived from the per-cluster residency of one
 * placement and its group links. One definition: the GPU kernel's host derives it
 * (`../dag/readiness.ts`), the CPU cut reads it (`./held.fixture.ts`).
 *
 * A group is READY when every cluster it replaces is resident and every group that replaces its
 * outputs is ready — a cluster nothing replaces standing for itself, with the others the group
 * that produced it left unreplaced: a group's roots stand in together or not at all. Readiness is therefore
 * closed upward: a ready group has ready ancestors, whatever order pages arrived or left in. A
 * root given up for good (`refuse`) — its bytes never come — holds none of its siblings back: the
 * readable rest stands in without it, and it is never ready itself; taken back, it holds them
 * again. For a cluster:
 *
 * - `isReady` (the rule's `resident(c)`): its own group is ready, or, nothing replacing it, it is
 *   resident and so is every root the group that produced it outputs, those given up apart
 *   (`rootCounts`);
 * - `isChildReady` (the rule's `resident(childGroup(c))`): the finer group it waits on is ready
 *   (`finerGroup`): the group that produced it, unless that group holds no child of its own — an
 *   assembly's group over its instances' roots alone, whose finer level is the instances — or
 *   nothing produced it; with none, it reads ready.
 *
 * With the rule, a group then draws either all its outputs or all its members, never both and
 * never neither: every surface is drawn exactly once, by its nearest resident representation. A
 * culling leaf whose least own error is above the threshold is dropped only when every cluster of
 * it reads `isChildReady` (`../dag/shader/floorWgsl.ts`): the others are the only ones the rule may
 * draw with an error above it.
 *
 * Bounded by the view, not the catalogue: the state is held for the resident and the refused pages
 * only — those sets with each group's count of its roots that stand, and the ready groups (all of
 * whose members are resident). Every other page reads its value with nothing resident, derived
 * from the DAG.
 *
 * A placement without group links has no replacement to name: each cluster stands for itself.
 */
export type CutReadiness = ReturnType<typeof createCutReadiness>

/** What one readiness holds between calls, the state its propagation reads and writes. */
type SparseInts = ReturnType<typeof createSparseInts>

interface ReadinessState {
  /** The resident pages and, past every page (`rootsKey`), each group's count of its roots that
   *  stand (`stands`): its roots stand in together when it holds them all (`roots`), an answer
   *  read and moved without walking them. */
  resident: SparseInts
  /** The pages given up for good (`refuse`): their bytes never come. */
  refused: SparseInts
  groupReady: SparseInts
  pending: number[]
  work: number[]
  touchedPages: number[]
  /** How many roots each group outputs (`rootCounts`), none without a structure. */
  roots: Int32Array | undefined
  /** The groups whose roots came to stand in, or stopped, since the last settle. */
  rootsMoved: number[]
}

/** Where `resident` counts group `g`'s roots that stand: from the top of its ids down, past any
 *  page. */
const rootsKey = (g: number) => SPARSE_IDS - 1 - g

/** Which groups are in the worklist of the `propagate` running, each once: a group of thousands of
 *  pages arriving together would otherwise read them all for each of them. Grown to the most groups a
 *  structure holds, and empty between two `propagate`s. */
let queued = new Uint8Array(0)

const enqueue = (work: number[], g: number) => {
  if (queued[g]) return
  queued[g] = 1
  work.push(g)
}

/** Group `g` from what it reads: its members' residency and its outputs' own groups. */
function groupOf(structure: ClusterStructureIndex, state: ReadinessState, g: number) {
  const s = structure
  if (state.resident.get(rootsKey(g)) !== state.roots![g]) return 0
  for (let i = s.childOffsets[g]; i < s.childOffsets[g + 1]; i++)
    if (!state.resident.get(s.children[i])) return 0
  for (let i = s.outputOffsets[g]; i < s.outputOffsets[g + 1]; i++) {
    const owner = s.owners[s.outputs[i]]
    if (owner >= 0 && !state.groupReady.get(owner)) return 0
  }
  return 1
}

/** Seeds the worklist from the pages `set` recorded and settles it on a fixed point. */
function propagate(structure: ClusterStructureIndex | undefined, state: ReadinessState) {
  const { pending, work, touchedPages, groupReady, rootsMoved } = state
  if (!structure) {
    for (const page of pending) touchedPages.push(page)
    pending.length = 0
    return
  }
  const s = structure
  if (queued.length < s.groupCount) queued = new Uint8Array(s.groupCount)
  try {
    for (const page of pending) {
      const owner = s.owners[page],
        source = s.sources[page]
      if (owner >= 0) enqueue(work, owner)
      else if (source < 0) touchedPages.push(page)
      else enqueue(work, source)
    }
    // A root stands in with its sibling roots: their readiness moves when the last of them comes to
    // stand — arrives, or is given up — or the first stops, whichever of them it is, and not for the
    // others.
    for (const g of rootsMoved)
      for (let i = s.outputOffsets[g]; i < s.outputOffsets[g + 1]; i++)
        if (s.owners[s.outputs[i]] < 0) touchedPages.push(s.outputs[i])
    rootsMoved.length = 0
    // Readiness only flows DOWN the DAG, from a group to those that produced its members: the
    // worklist settles on a fixed point, the DAG having no cycle; a group reads the state as it
    // stands when it leaves the list, and goes back on it if what it reads moves after.
    while (work.length) {
      const g = work.pop()!
      queued[g] = 0
      const value = groupOf(s, state, g)
      if (groupReady.set(g, value) === value) continue
      for (let i = s.childOffsets[g]; i < s.childOffsets[g + 1]; i++) {
        const member = s.children[i]
        touchedPages.push(member)
        if (s.sources[member] >= 0) enqueue(work, s.sources[member])
      }
      for (let i = s.outputOffsets[g]; i < s.outputOffsets[g + 1]; i++)
        touchedPages.push(s.outputs[i])
    }
    pending.length = 0
  } finally {
    // What a refused growth left in the list stays this state's: the marks are every state's.
    for (const g of work) queued[g] = 0
  }
}

/** Whether page `page` stands for its sibling roots: resident, or given up for good — it never
 *  comes, so none waits for it. */
const stands = (state: ReadinessState, page: number) =>
  state.resident.get(page) !== 0 || state.refused.get(page) !== 0

/** Page `page` came to stand or stopped: when it is a root, its group's count follows, and says
 *  when the group comes to hold them all or stops. */
function countRoot(
  s: ClusterStructureIndex | undefined,
  state: ReadinessState,
  page: number,
  value: boolean,
) {
  const g = s && s.owners[page] < 0 ? s.sources[page] : -1
  if (g < 0) return
  const held = state.resident.add(rootsKey(g), value ? 1 : -1),
    all = state.roots![g]
  if (held === (value ? all : all - 1)) state.rootsMoved.push(g)
}

/** Page `page` marked `value` in `marks` — its residency, or whether it was given up —: pending
 *  for the next settle, its group's count moved if it came to stand or stopped. True when it
 *  changed. */
function mark(
  structure: ClusterStructureIndex | undefined,
  state: ReadinessState,
  marks: SparseInts,
  page: number,
  value: boolean,
) {
  const stood = stands(state, page)
  if (marks.set(page, value ? 1 : 0) === (value ? 1 : 0)) return false
  state.pending.push(page)
  const now = stands(state, page)
  if (now !== stood) countRoot(structure, state, page, now)
  return true
}

/** The rule's `resident(c)`: the cluster's own group is ready, or, nothing replacing it, it is
 *  resident and every root the group that produced it outputs stands (`stands`). */
function isReadyIn(
  structure: ClusterStructureIndex | undefined,
  state: ReadinessState,
  page: number,
) {
  const owner = structure ? structure.owners[page] : -1
  if (owner >= 0) return state.groupReady.get(owner) !== 0
  if (state.resident.get(page) === 0) return false
  const source = structure ? structure.sources[page] : -1
  return source < 0 || state.resident.get(rootsKey(source)) === state.roots![source]
}

/** The rule's `resident(childGroup(c))`: the finer group the cluster waits on (`finerGroup`), if
 *  any, is ready. */
function isChildReadyIn(
  structure: ClusterStructureIndex | undefined,
  state: ReadinessState,
  page: number,
) {
  const g = structure ? finerGroup(structure, page) : -1
  return g < 0 || state.groupReady.get(g) !== 0
}

/** A readiness with nothing resident. */
function emptyState(structure: ClusterStructureIndex | undefined): ReadinessState {
  return {
    resident: createSparseInts(),
    refused: createSparseInts(),
    groupReady: createSparseInts(),
    pending: [],
    work: [],
    touchedPages: [],
    roots: structure && rootCounts(structure),
    rootsMoved: [],
  }
}

export function createCutReadiness(structure: ClusterStructureIndex | undefined) {
  const state = emptyState(structure)
  const { resident, refused, groupReady, pending, touchedPages } = state
  const bytes = () => resident.byteLength + refused.byteLength + groupReady.byteLength
  /** The bytes the last `settle` handed over. */
  let reported = 0
  const isReady = (page: number) => isReadyIn(structure, state, page)
  const isChildReady = (page: number) => isChildReadyIn(structure, state, page)
  return {
    isReady,
    isChildReady,
    /** Bytes of the state: what the resident and the refused pages hold, never the catalogue.
     *  Reads are functions, never accessors, which would make the readiness a dictionary. */
    hostBytes: bytes,
    /** True when nothing is resident, refused or pending: the state reads as one just made. */
    holdsNothing: () => !pending.length && !resident.size && !refused.size && !groupReady.size,
    /** Records page `page`'s residency; `settle` propagates it. True when it changed. */
    set: (page: number, value: boolean) => mark(structure, state, resident, page, value),
    /** Records whether page `page` was given up for good — its bytes never come —, or taken back;
     *  `settle` propagates it. True when it changed. */
    refuse: (page: number, value: boolean) => mark(structure, state, refused, page, value),
    /** Propagates what `set` and `refuse` recorded, then hands over the pages whose `isReady` or
     *  `isChildReady` changed, each possibly more than once: from the state with nothing resident,
     *  which a reader derives from the accessors. Returns what `hostBytes` gained, or lost when
     *  negative, since the last settle: what a running total of many readinesses adds, so that it
     *  is read without walking them. */
    settle(onPage?: (page: number) => void) {
      propagate(structure, state)
      if (onPage) for (const page of touchedPages) onPage(page)
      touchedPages.length = 0
      const now = bytes(),
        moved = now - reported
      reported = now
      return moved
    },
  }
}
