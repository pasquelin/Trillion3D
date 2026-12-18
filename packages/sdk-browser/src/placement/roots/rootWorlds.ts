/**
 * EVERY ROOT'S WORLD ON THE GPU, IN DOUBLES: the one world the passes derive a root's and a cluster's
 * words from — the root boxes pass (`rootBoxes.ts`), the tree's leaves (`../tree/treeLeaves.ts`), the
 * decode of the visible clusters (`../../visibility/decode/decodeWgsl.ts`). A root no parent
 * composes has its world sent by the CPU, sixteen doubles — 128 bytes — once it moved
 * (`rootWorldSends.ts`); a root a parent composes has it written by the compose worlds pass
 * (`../compose/gpuComposeEncode.ts`), never by the CPU. Each root's local box goes up once, when the
 * tables are sent whole or the root is new: a move sends its world alone, never a box nor a word a
 * cluster of it holds. The world boxes are the root boxes pass's alone.
 *
 * Every send names the roots it moved to the root boxes pass, which takes its list when it runs
 * (`takeMoved`). A root the running cut took in place before it joins the session
 * (`../growth/webgpuGrowth.ts`) is sent at its rank and named to it too, which writes its stretch
 * before the cut reads it: the stretch is never the host's. The tables are sized by the roots, grown
 * by the one rule (`grownLength`) and copied on the GPU, so what the GPU wrote — a composed world, a
 * world box — survives a growth; a table made sends every root. A compaction of the roots' ranks
 * copies them run by run into tables of the same room (`renumberTables`): what the GPU wrote stays
 * with each root that stays.
 */
import { clamp } from '../../../../math/src/scalar/reals.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { grownByCopy, remadeByCopy } from '../../gpu/core/tableGrowth.ts'
import { forgetGroup } from '../../gpu/bind/bindIdentity.ts'
import { forgetRootList } from './rootListPass.ts'
import { letCastDiffTablesGo } from '../../lighting/shadows/casters/castDiff.ts'
import { letCasterWorldsGo } from '../../lighting/shadows/casters/casterFeed.ts'
import { createChangedRuns } from '../../geometry/residency/ranges.ts'
import { joinedRanges, joinedSpans } from '../../geometry/dag/runWrites.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { LazyComputePass } from '../../gpu/core/lazyComputePass.ts'
import { movedList, noteMoved, renumberMoved } from './rootMoves.ts'
import {
  copyRuns,
  holdRanks,
  keptBefore,
  renumberMarks,
  runsWithin,
  type Renumbering,
} from '../ranks/rankMap.ts'
import {
  cutRoots,
  ROOT_BOX_WORDS,
  ROOT_LOCAL_WORDS,
  ROOT_WORLD_WORDS,
  sendLocals,
  sendSpan,
} from './rootWorldSends.ts'

function createRootWorlds() {
  return {
    worlds: undefined as GPUBuffer | undefined,
    boxes: undefined as GPUBuffer | undefined,
    locals: undefined as GPUBuffer | undefined,
    /** Roots the tables hold; the session's roots sent so far, one past them is new; and the roots
     *  sent in all, those the running cut took in place included (`cutRoots`): the one count every
     *  pass over the roots runs over — the root boxes, the tree's leaves, the transparent
     *  entries —, so a root taken in place has its leaf and stretch on the frame the cut takes it. */
    capacity: 0,
    sent: 0,
    held: 0,
    /** Roots whose world moved since the last send; and those whose local box moved — a sprite's
     *  turn (`noteRootLocal`). */
    moved: createChangedRuns(),
    localsMoved: createChangedRuns(),
    /** Every root is sent at the next send; the table's age it last sent them at. */
    whole: true,
    /** How many times a root's world was noted moved (`noteRootWorld`), in all: the diagnostic
     *  `shadowPagedMapRootsNoted`. */
    noted: 0,
    worldWords: new Uint32Array(0),
    localWords: new Uint32Array(0),
    /** What the root boxes pass has still to derive. */
    roots: movedList(),
    /** The roots' one compute pass and the maker of its command buffer, made at the first write
     *  (`rootPasses.ts`). */
    pass: undefined as { open: LazyComputePass; encoder: () => GPUCommandEncoder } | undefined,
  }
}
export type RootWorlds = ReturnType<typeof createRootWorlds>

/** The runtime's root worlds, made at their first use. */
const rootWorldsOf = (rt: Pick<WebgpuPagesRuntime, 'rootWorlds'>) =>
  (rt.rootWorlds ??= createRootWorlds())

/** The tables, destroyed with the session. */
export function disposeRootWorlds(rt: Pick<WebgpuPagesRuntime, 'rootWorlds'>) {
  rt.rootWorlds?.worlds?.destroy()
  rt.rootWorlds?.boxes?.destroy()
  rt.rootWorlds?.locals?.destroy()
  rt.rootWorlds = undefined
}

/** Root `rank`'s local box moved — a sprite's quad turns in another box (`sendLocals`) —: sent at
 *  the next send. Its world moved with it, which has its box derived again. */
export function noteRootLocal(rt: Pick<WebgpuPagesRuntime, 'rootWorlds'>, rank: number) {
  rootWorldsOf(rt).localsMoved.mark(rank)
}

/** Root `rank`'s world moved: sent at the next send, and its box derived again. */
export function noteRootWorld(rt: Pick<WebgpuPagesRuntime, 'rootWorlds'>, rank: number) {
  const held = rootWorldsOf(rt)
  held.noted++
  held.moved.mark(rank)
}

/** The passes whose groups name the tables while they do not run (`letReadersGo`). */
type Readers = Pick<WebgpuPagesRuntime, 'blendState' | 'rootBoxes' | 'treeLeaves' | 'compose'> & {
  lights?: Pick<WebgpuPagesRuntime['lights'], 'casts' | 'casters'>
}

/** The tables just replaced (`ensureTables`, `renumberTables`): every group a pass made over the
 *  old ones is let go, made again at its next run — the transparent entries'
 *  (`../../blend/transparent/entryCorners.ts`), the root boxes' and the tree leaves', of copies too
 *  (`rootListPass.ts`: the roots listed, then the composed ones), the composition's two
 *  (`../compose/gpuComposeEncode.ts`), the shadows' diff of the boxes, its entries too
 *  (`letCastDiffTablesGo`), and the casters' decode, with the worlds its inputs name
 *  (`letCasterWorldsGo`). Each runs only once what it follows moved — an entry, a root's world, a
 *  leaf, a composed world, a placement's box —, the casters' decode in a frame that casts, and a
 *  still scene runs none: kept, its group named the old tables, retired and destroyed after the
 *  frame's submit, for as long as nothing moved (a compaction moves no root). The camera's decode
 *  and the depth pyramid's test bind them at every image they draw. */
function letReadersGo(rt: Readers) {
  const entries = rt.blendState?.occlusionEntries
  if (entries) forgetGroup(entries.group)
  forgetRootList(rt.rootBoxes?.pass)
  forgetRootList(rt.treeLeaves?.pass)
  forgetRootList(rt.treeLeaves?.copies)
  const compose = rt.compose?.gpu
  if (compose) {
    forgetGroup(compose.rootGroup)
    forgetGroup(compose.worldsGroup)
  }
  const casts = rt.lights?.casts,
    casters = rt.lights?.casters
  if (casts) letCastDiffTablesGo(casts)
  if (casters) letCasterWorldsGo(casters)
}

/** Words a root holds in each table, in the order `tablesOf` lists them: its world, its world box,
 *  its local box. */
const TABLE_WORDS = [ROOT_WORLD_WORDS, ROOT_BOX_WORDS, ROOT_LOCAL_WORDS] as const

/** The tables, in the order of `TABLE_WORDS`. */
const tablesOf = (held: RootWorlds) => [held.worlds, held.boxes, held.locals] as const

/** The tables at `roots` roots, grown when they no longer hold them by the one growth's release
 *  (`grownByCopy`): the roots held so far copied on the GPU into the new ones — worlds the
 *  composition wrote and boxes the root boxes pass derived among them —, never zeroed nor sent
 *  again, and the old ones retired, freed after the frame's submit that may still name them.
 *  Whether it replaced tables. */
function ensureTables(device: GPUDevice, held: RootWorlds, roots: number) {
  if (held.worlds && held.capacity >= roots) return false
  const capacity = grownLength(held.capacity, Math.max(1, roots)),
    usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
  const table = (label: string, words: number) =>
    device.createBuffer({ label, size: capacity * words * 4, usage })
  const old = tablesOf(held),
    kept = held.worlds ? held.held : 0
  held.worlds = table('Trillion3D root worlds', ROOT_WORLD_WORDS)
  held.boxes = table('Trillion3D root world boxes', ROOT_BOX_WORDS)
  held.locals = table('Trillion3D root local boxes', ROOT_LOCAL_WORDS)
  held.capacity = capacity
  const made = tablesOf(held)
  const copy = (encoder: GPUCommandEncoder) =>
    TABLE_WORDS.forEach((words, k) =>
      encoder.copyBufferToBuffer(old[k]!, 0, made[k]!, 0, kept * words * 4),
    )
  grownByCopy(device, old, kept ? copy : undefined, 'Trillion3D root worlds growth')
  return !!old[0]
}

/**
 * The tables at the roots `r` keeps (`../ranks/rankMap.ts`), between two images, while the old
 * ranks stand: copied run by run into new ones made as they were, the old ones retired by the one
 * growth's release (`remadeByCopy`) — a world the composition wrote, a box the root boxes pass
 * derived, stay with their root, never sent nor derived again —; the roots sent and held are those
 * of them that stay, so a root the running cut took in place past the session's is sent again at
 * its new rank (`sendTaken`); and the roots still to send or to derive are named at their new
 * ranks. O(runs) copies, once a compaction. Whether it replaced tables.
 */
function renumberTables(device: GPUDevice, held: RootWorlds, r: Renumbering) {
  if (!held.worlds) return false
  // Past the roots held, the tables hold nothing yet.
  const placed = runsWithin(r, held.held)
  ;[held.worlds, held.boxes, held.locals] = remadeByCopy(
    device,
    tablesOf(held),
    (encoder, from, to, k) => copyRuns(encoder, from, to, placed, TABLE_WORDS[k] * 4),
    'Trillion3D root worlds compaction',
  )
  held.sent = keptBefore(r, held.sent)
  held.held = keptBefore(r, held.held)
  renumberMarks(held.moved, r)
  renumberMarks(held.localsMoved, r)
  renumberMoved(held.roots, r)
  return true
}

/** The ranks `[from, to)`. */
const ranksFrom = (from: number, to: number) =>
  Int32Array.from({ length: to - from }, (_, k) => from + k)

/** Roots `[from, to)`, past the session's, that the running cut took in place: their worlds and
 *  local boxes sent at their ranks, and named to the root boxes pass, which writes their stretch
 *  into the cut's frame words before it reads them. */
function sendTaken(rt: WebgpuPagesRuntime, device: GPUDevice, from: number, to: number) {
  if (to <= from) return
  sendSpan(rt, device, from, to - 1)
  sendLocals(rt, device, from, to)
  const held = rt.rootWorlds!
  noteMoved(held.roots, ranksFrom(from, to))
}

/** Roots `[from, roots)` new since the last send; those the running cut took in place before they
 *  joined (`[from, held.held)`, `sendTaken`) were sent and named to the root boxes pass then: the
 *  others alone are sent and named to it. */
function sendNew(rt: WebgpuPagesRuntime, device: GPUDevice, held: RootWorlds, from: number) {
  const roots = rt.layout.selectionRoots.length,
    taken = clamp(held.held, from, roots)
  if (taken === roots) return
  sendSpan(rt, device, taken, roots - 1)
  sendLocals(rt, device, taken, roots)
  noteMoved(held.roots, ranksFrom(taken, roots))
}

/**
 * The worlds that moved since the last send, sent, and named to the pass that derives from them;
 * every root, its local box with it, when the tables are sent whole — made —; the roots the running
 * cut took in place since, sent (`sendTaken`). Each frame before the cut (`rootPasses.ts`): a world
 * the CPU moved since is on the GPU before anything reads it.
 */
export function sendRootWorlds(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const held = rootWorldsOf(rt),
    roots = rt.layout.selectionRoots.length,
    all = cutRoots(rt)
  // Tables made from none follow every compaction of the roots' ranks, on this device.
  if (!held.worlds)
    holdRanks(rt.layout, 'rootWorlds', ({ roots: ranks }) => {
      if (rt.rootWorlds && renumberTables(device, rt.rootWorlds, ranks)) letReadersGo(rt)
    })
  if (ensureTables(device, held, all)) letReadersGo(rt)
  if (held.whole) {
    held.whole = false
    held.moved.take()
    held.localsMoved.take()
    if (all) sendSpan(rt, device, 0, all - 1)
    sendLocals(rt, device, 0, all)
    held.sent = roots
    held.held = all
    held.roots.whole = true
    return
  }
  if (roots > held.sent) sendNew(rt, device, held, held.sent)
  // Those taken in place before: still at their ranks, sent; a cut that dropped them, none held.
  sendTaken(rt, device, clamp(held.held, roots, all), all)
  held.sent = roots
  held.held = all
  sendMovedLocals(rt, device, all)
  if (!held.moved.count) return
  // Joined by the engine's one rule (`joinedRanges`): scattered moves are a few writes, each
  // rewriting at most a few roots between them, which the host holds as they stand.
  const moved = held.moved.take(),
    runs = joinedRanges(moved, moved.length, ROOT_WORLD_WORDS)
  for (let r = 0; r < runs; r++) {
    const from = joinedSpans[r * 2]
    if (from < all) sendSpan(rt, device, from, Math.min(joinedSpans[r * 2 + 1], all - 1))
  }
  noteMoved(held.roots, moved)
}

/** The local boxes noted moved since the last send (`noteRootLocal`), sent run by run of neighbours. */
function sendMovedLocals(rt: WebgpuPagesRuntime, device: GPUDevice, all: number) {
  const held = rt.rootWorlds!
  if (!held.localsMoved.count) return
  const ranks = held.localsMoved.take()
  for (let k = 0; k < ranks.length;) {
    let end = k + 1
    while (end < ranks.length && ranks[end] === ranks[end - 1]! + 1) end++
    sendLocals(rt, device, ranks[k]!, Math.min(ranks[end - 1]! + 1, all))
    k = end
  }
}
