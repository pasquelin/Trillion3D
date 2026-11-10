import type { ClusterStructureIndex } from '../selection/types.ts'
import { createSparseInts, SPARSE_IDS } from './sparseInts.ts'
import { baseOpen, finerGroup, holdsChildren, rootCounts, type CullingLinks } from './links.ts'

/**
 * THE RESIDENCY THE CUT RULE READS (`./rule.ts`), derived from the per-cluster residency of one
 * placement and its group links. One definition: the GPU kernel's host derives it
 * (`../dag/readiness.ts`), the CPU cut reads it (`./held.fixture.ts`).
 *
 * A group is READY when every cluster it replaces is resident and every group that replaces its
 * outputs is ready — a cluster nothing replaces standing for itself, with the others the group
 * that produced it left unreplaced: a group's roots stand in together or not at all. Readiness is therefore
 * closed upward: a ready group has ready ancestors, whatever order pages arrived or left in. For a
 * cluster:
 *
 * - `isReady` (the rule's `resident(c)`): its own group is ready, or, nothing replacing it, it and
 *   every root the group that produced it outputs are resident (`rootCounts`);
 * - `isChildReady` (the rule's `resident(childGroup(c))`): the finer group it waits on is ready
 *   (`finerGroup`): the group that produced it, unless that group holds no child of its own — an
 *   assembly's group over its instances' roots alone, whose finer level is the instances — or
 *   nothing produced it; with none, it reads ready.
 *
 * With the rule, a group then draws either all its outputs or all its members, never both and
 * never neither: every surface is drawn exactly once, by its nearest resident representation.
 *
 * `openAt(node)` counts the clusters of a culling leaf whose finer group is not ready: the only
 * clusters the rule may draw with an error above the threshold; an inner node's is zero. A leaf
 * whose least own error is above the threshold is dropped only when that count is zero
 * (`../dag/shader/floorWgsl.ts`).
 *
 * Bounded by the view, not the catalogue: the state is held for the resident pages
 * only — the resident set with each group's count of its resident roots, the ready groups (all of
 * whose members are resident), and per node how many of its clusters a ready group produced. Every other page and node reads its value with
 * nothing resident, derived from the DAG: its open count is the DAG's own (`baseOpen`), shared by
 * every placement of it.
 *
 * A placement without group links has no replacement to name: each cluster stands for itself.
 */
export type CutReadiness = ReturnType<typeof createCutReadiness>

/** What `writeOpen` targets between calls: nothing. */
const NO_OUT = new Int32Array(0)

/** Where `writeOpen` writes, read by one callback built once: a walk allocates nothing. */
const opened = { out: NO_OUT as Int32Array | Uint32Array, count: 0 }
const openNode = (node: number, value: number) => {
  if (node < opened.count) opened.out[node] -= value
}

/** What one readiness holds between calls, the state its propagation reads and writes. */
type SparseInts = ReturnType<typeof createSparseInts>

interface ReadinessState {
  /** The resident pages and, past every page (`rootsKey`), each group's count of its resident roots:
   *  its roots stand in together when it holds them all (`roots`), an answer read and moved without
   *  walking them. */
  resident: SparseInts
  groupReady: SparseInts
  /** Per node, its clusters whose finer group is ready: what `openAt` takes off `baseOpen`. */
  closed: SparseInts
  pending: number[]
  work: number[]
  touchedPages: number[]
  touchedNodes: number[]
  /** How many roots each group outputs (`rootCounts`), none without a structure. */
  roots: Int32Array | undefined
  /** The groups whose roots came to stand in, or stopped, since the last settle. */
  rootsMoved: number[]
}

/** Where `resident` counts group `g`'s resident roots: from the top of its ids down, past any page. */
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

/** A cluster's finer group became ready (`step` 1) or unready (-1): its leaf closes or opens. */
function markNodes(
  links: CullingLinks | undefined,
  state: ReadinessState,
  page: number,
  step: number,
) {
  const leaf = links ? links.leafOfPage[page] : -1
  if (leaf < 0) return
  state.closed.add(leaf, step)
  state.touchedNodes.push(leaf)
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
function propagate(
  structure: ClusterStructureIndex | undefined,
  links: CullingLinks | undefined,
  state: ReadinessState,
) {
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
    // A root stands in with its sibling roots: their readiness moves when the last of them arrives
    // or the first leaves, whichever of them it is, and not for the others.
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
      // Its outputs wait on it, unless it holds no child of its own (`finerGroup`).
      const waits = holdsChildren(s, g)
      for (let i = s.outputOffsets[g]; i < s.outputOffsets[g + 1]; i++) {
        touchedPages.push(s.outputs[i])
        if (waits) markNodes(links, state, s.outputs[i], value ? 1 : -1)
      }
    }
    pending.length = 0
  } finally {
    // What a refused growth left in the list stays this state's: the marks are every state's.
    for (const g of work) queued[g] = 0
  }
}

/** Page `page` came or left: when it is a root, its group's count follows, and says when the group
 *  comes to hold them all or stops. */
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

/** The rule's `resident(c)`: the cluster's own group is ready, or, nothing replacing it, it and
 *  every root the group that produced it outputs are resident. */
function isReadyIn(
  structure: ClusterStructureIndex | undefined,
  state: ReadinessState,
  page: number,
) {
  const owner = structure ? structure.owners[page] : -1
  if (owner >= 0) return state.groupReady.get(owner) !== 0
  const source = structure ? structure.sources[page] : -1
  if (source < 0) return state.resident.get(page) !== 0
  return state.resident.get(rootsKey(source)) === state.roots![source]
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

/** Writes the first `count` open counts into `out`: the base counts less the closed ones. */
function writeOpenCounts(
  base: Int32Array | Uint32Array | undefined,
  closed: SparseInts,
  out: Int32Array | Uint32Array,
  count: number,
) {
  if (!base) return void out.fill(0, 0, count)
  out.set(base.subarray(0, count))
  opened.out = out
  opened.count = count
  closed.forEach(openNode)
  // The caller's view (the walk's WebAssembly memory) is not kept past the call.
  opened.out = NO_OUT
  opened.count = 0
}

/** A readiness with nothing resident. */
function emptyState(structure: ClusterStructureIndex | undefined): ReadinessState {
  return {
    resident: createSparseInts(),
    groupReady: createSparseInts(),
    closed: createSparseInts(),
    pending: [],
    work: [],
    touchedPages: [],
    touchedNodes: [],
    roots: structure && rootCounts(structure),
    rootsMoved: [],
  }
}

export function createCutReadiness(
  structure: ClusterStructureIndex | undefined,
  links: CullingLinks | undefined,
) {
  const state = emptyState(structure)
  const { resident, groupReady, closed, pending, touchedPages, touchedNodes } = state
  const base = structure && links ? baseOpen(links, structure) : undefined
  const bytes = () => resident.byteLength + groupReady.byteLength + closed.byteLength
  /** The bytes the last `settle` handed over. */
  let reported = 0
  const isReady = (page: number) => isReadyIn(structure, state, page)
  const isChildReady = (page: number) => isChildReadyIn(structure, state, page)
  const openAt = (node: number) => (base ? base[node] - closed.get(node) : 0)
  return {
    isReady,
    isChildReady,
    openAt,
    /** Writes the first `count` open counts into `out`: a walk that reads them densely. */
    writeOpen: (out: Int32Array | Uint32Array, count: number) =>
      writeOpenCounts(base, closed, out, count),
    /** Bytes of the state: what the resident pages hold, never the catalogue. Reads are
     *  functions, never accessors, which would make the readiness a dictionary. */
    hostBytes: bytes,
    /** True when nothing is resident and nothing is pending: the state reads as one just made. */
    holdsNothing: () => !pending.length && !resident.size && !groupReady.size && !closed.size,
    /** Records page `page`'s residency; `settle` propagates it. True when it changed. */
    set(page: number, value: boolean) {
      if (resident.set(page, value ? 1 : 0) === (value ? 1 : 0)) return false
      pending.push(page)
      countRoot(structure, state, page, value)
      return true
    },
    /** Propagates what `set` recorded, then hands over the pages whose `isReady` or
     *  `isChildReady` changed and the nodes whose `openAt` changed, each possibly more than once:
     *  from the state with nothing resident, which a reader derives from the accessors. Returns
     *  what `hostBytes` gained, or lost when negative, since the last settle: what a running total
     *  of many readinesses adds, so that it is read without walking them. */
    settle(onPage?: (page: number) => void, onNode?: (node: number) => void) {
      propagate(structure, links, state)
      if (onPage) for (const page of touchedPages) onPage(page)
      if (onNode) for (const node of touchedNodes) onNode(node)
      touchedPages.length = 0
      touchedNodes.length = 0
      const now = bytes(),
        moved = now - reported
      reported = now
      return moved
    },
  }
}
