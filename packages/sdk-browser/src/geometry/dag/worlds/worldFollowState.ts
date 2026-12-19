/**
 * WHAT THE WORLD'S FOLLOWER HOLDS (`worldFollow.ts`): the tables of its cells, the parts that count
 * them, and the switch of one cell (`settle`) that every cut takes up first.
 */
import type { PackedDag } from '../types.ts'
import type { RangeSource } from '../runWrites.ts'
import { createChangedRuns } from '../../residency/ranges.ts'
import { CELL_DRAW, LINK_WORDS, cellChildren, type PackedWorld } from './worldLinks.ts'
import { createMarkStack } from './worldMarks.ts'
import { createWorldFiles } from './worldFiles.ts'
import { heldBack } from './worldHeld.ts'
import { createWorldPlacements } from './worldPlacements.ts'
import { createCellReadiness, toldAt } from './worldReady.ts'
import { createSwitchedPages } from './worldSwitched.ts'
import { createSwitchWarmth } from './worldWarm.ts'
import { createVisibilityMoves } from './worldMoves.ts'
import { createUnshown } from './worldUnshown.ts'
import { alongside, NO_SOLO, soloWord, type HlodSolo } from '../../hlod/hlodSolo.ts'

/** What the partition tells of a cell (`show`), bit by bit:
 *  - wished, and every cell file of an HLOD 0 cell placed;
 *  - `failed`, its actor does not come: its hold failed for good, or its rows wait for room the
 *    session refused (`../../hlod/hlodRows.ts`, `roomless`) — the cell it lies in shows only along
 *    with it, wished and loaded, drawing its area itself, or stays on its own coarser actor
 *    (`worldReady.ts`);
 *  - `lost`, a file of it refused for good — never placed whole: nothing waits for its content
 *    (`shown`);
 *  - its rows placed;
 *  - only loaded — its sources ask it loaded, none activated (`../../hlod/hlodCells.ts`): it
 *    switches as ever, and nothing in it is drawn, neither its content nor its children's actors;
 *  - where it stands to the view (`veilHolds`, `../../streaming/viewBand.ts`): `aside`, beside or
 *    behind it, or `far`, ahead past the veil's reach; neither, ahead within it — or not told, as
 *    every cell before a view ranks it. What the first image waits for of a cell not shown
 *    (`holdsVeil`). */
export const CELL_TOLD = {
  wished: 1,
  placed: 2,
  failed: 4,
  lost: 8,
  rows: 16,
  dormant: 32,
  aside: 64,
  far: 128,
} as const

/** The words of each table the follower sends up. */
type FollowWords = { link: RangeSource; state: RangeSource; file: RangeSource }

/** What the follower holds, per cell and instance unless said:
 *  - `below`, each cell's children: the cells whose actors lie in it;
 *  - `told`, what it was told (`CELL_TOLD`), and `visible`, whether it is visible;
 *  - `unshown`, the cell slots wished and not visible at their last switch — an actor drawn for
 *    them, or nothing —, their content not lost (`CELL_TOLD.lost`) nor held back by a child's
 *    actor that failed (`waitsOnFailed`);
 *  - `blockOn`, per instance, the cell files a load blocking on slow streaming waits for
 *    (`blockingLoad`);
 *  - `marks`, the cell slots waiting to be switched again: every one at first, its word written;
 *  - `revision`, how many times a cell's or a file's visibility moved, `drawRevision`, how many
 *    times whether a cell's actor draws (`CELL_DRAW.hlod`) moved, and `refile`, whether every file's word is to be switched
 *    again at the next sync;
 *  - `moves`, the cells whose visibility moved per instance (`worldMoves.ts`), and `movedStates`,
 *    the words moved;
 *  - `warmth`, the warm-ups the switches that draw an actor wait on (`worldWarm.ts`);
 *  - `solo`, the cell shown alone or over the rest (`../../hlod/hlodSolo.ts`), none by default;
 *  - `files` (`worldFiles.ts`), `placed` (`worldPlacements.ts`), `switchedPages`
 *    (`worldSwitched.ts`), `ready` (`worldReady.ts`) and `visit`, the switch of a cell slot marked. */
export type Follow = {
  packed: PackedDag
  world: PackedWorld
  instances: number
  below: readonly (readonly number[])[]
  told: Uint8Array
  visible: Uint8Array
  unshown: ReturnType<typeof createUnshown>
  blockOn: (ReadonlySet<number> | undefined)[]
  marks: ReturnType<typeof createMarkStack>
  revision: number
  drawRevision: number
  refile: boolean
  moves: ReturnType<typeof createVisibilityMoves>
  movedStates: ReturnType<typeof createChangedRuns>
  warmth: ReturnType<typeof createSwitchWarmth>
  solo: HlodSolo
  files: ReturnType<typeof createWorldFiles>
  placed: ReturnType<typeof createWorldPlacements>
  switchedPages: ReturnType<typeof createSwitchedPages>
  ready: ReturnType<typeof createCellReadiness>
  visit: (at: number) => void
}

/** The links', the states' and the files' words of `world`, as the cut's run writer takes them. */
export const followWords = (world: PackedWorld): FollowWords => ({
  link: { data: world.links, sourceBase: 0, targetBase: world.linkBase, stride: LINK_WORDS },
  state: { data: world.states, sourceBase: 0, targetBase: world.stateBase, stride: 1 },
  file: { data: world.files, sourceBase: 0, targetBase: world.fileBase, stride: 1 },
})

/** Cell slot `at` waits to be switched again, and its parent's, whose load counts its actor. */
function markWithParent(marks: Follow['marks'], world: PackedWorld, at: number) {
  const cell = at % world.cells
  marks.mark(at)
  if (world.parent[cell] >= 0) marks.mark(at - cell + world.parent[cell])
}

/** Every cell slot waits to be switched again. */
export function markAll(marks: Follow['marks'], slots: number) {
  for (let at = slots - 1; at >= 0; at--) marks.mark(at)
}

/** The follower's state over `world` of `packed`, every cell marked to be switched. */
export function createFollowState(packed: PackedDag, world: PackedWorld): Follow {
  const { parent, cells, actor } = world
  const instances = world.roots.length,
    slots = cells * instances
  const below = cellChildren(parent)
  const told = new Uint8Array(slots),
    visible = new Uint8Array(slots)
  const warmth = createSwitchWarmth(actor, cells)
  const marks = createMarkStack(slots)
  markAll(marks, slots)
  // A cell shown alone draws no file (`alongside`); a file wished is held as `heldBack` says.
  const files = createWorldFiles(
    world.files,
    instances,
    slots,
    () => warmth.drawn && alongside(s.solo),
    (g, shown) => heldBack(s, g, shown),
  )
  const placed = createWorldPlacements(packed, world, files, {
    mark: marks.mark,
    markWithParent: (at: number) => markWithParent(marks, world, at),
  })
  const s: Follow = {
    packed,
    world,
    instances,
    below,
    told,
    visible,
    unshown: createUnshown(slots),
    blockOn: [],
    marks,
    revision: 0,
    drawRevision: 0,
    refile: false,
    moves: createVisibilityMoves(instances, cells),
    movedStates: createChangedRuns(),
    warmth,
    solo: NO_SOLO,
    files,
    placed,
    switchedPages: createSwitchedPages(packed, world),
    ready: createCellReadiness({
      world,
      below,
      told,
      visible,
      missing: placed.missing,
      refused: placed.refused,
      unready: placed.unready,
      warmth,
      bits: CELL_TOLD,
    }),
    visit: (at) => settle(s, at),
  }
  return s
}

/** The actors in cell `cell` at `base` — its children's — drawn or let go. */
function releaseIn(s: Follow, base: number, cell: number) {
  for (const child of s.below[cell]) s.warmth.release(base, child)
}

/** Whether the parent of cell `cell` at `base` is wished and not visible yet: it shows first, its
 *  actor drawn over the cell until then. */
function parentPending(s: Follow, base: number, cell: number) {
  const up = s.world.parent[cell]
  return up >= 0 && s.visible[base + up] === 0 && toldAt(s.told, base + up, CELL_TOLD.wished)
}

/** Whether a child of cell `cell` at `base` is visible and wished no more: it hides first, what
 *  it draws drawn until then — but one whose actor failed, which hides with it, its area drawn by
 *  the cell's actor in the same image (`worldReady.ts` `failedOut`). */
function childLeaving(s: Follow, base: number, cell: number) {
  for (const child of s.below[cell])
    if (
      s.visible[base + child] === 1 &&
      !toldAt(s.told, base + child, CELL_TOLD.wished) &&
      !s.ready.failedOut(base, child)
    )
      return true
  return false
}

/** Whether cell slot `at` is visible now: shown or hidden where it may, as it is wished and
 *  loaded and warmed up — the visible it was, otherwise. A swap is one image for both sides: a cell
 *  shows once its parent, wished, has shown, and hides once its children wished no more have hidden,
 *  so its parent's actor never stands over what it draws, nor its own over its children's. A parent
 *  wished no more stays as it is, its actor drawn over a child still wished (`writeState`). While a
 *  load blocks on slow streaming, the cells swap as they load, no warm-up waited for: the first
 *  image after it draws what the load waited for. */
function nextVisible(s: Follow, at: number, wished: boolean) {
  const cell = at % s.world.cells,
    base = at - cell
  const was = s.visible[at]
  if (was) {
    const hides = !wished && !childLeaving(s, base, cell) && s.ready.warmedOut(base, cell)
    return hides ? 0 : was
  }
  if (
    wished &&
    !parentPending(s, base, cell) &&
    s.ready.loaded(base, cell) &&
    s.ready.warmedIn(base, cell)
  )
    return 1
  return was
}

/** Cell slot `at`'s draw word written — the distance rule's (`worldReady.ts`: `actorDrawn`, its
 *  placements while it is shown, `drawsIn`, none with the HLOD actors off), the cell shown drawing
 *  its stand-in (`soloWord`) —, its pages told to move, if it moved. */
function writeState(s: Follow, at: number) {
  const { states, layer, cells } = s.world
  const cell = at % cells
  const stands = s.ready.actorDrawn(at - cell, cell) ? CELL_DRAW.hlod : 0
  const own = s.warmth.hlodOn && layer[cell] === 0 && s.ready.drawsIn(at) ? CELL_DRAW.placements : 0
  const word = soloWord(s.solo, cell, stands | own)
  if (states[at] === word) return
  const moved = states[at] ^ word
  s.switchedPages.cellMoved(at, moved)
  states[at] = word
  if (moved & CELL_DRAW.hlod) s.drawRevision++
  s.movedStates.mark(at)
}

/** Cell slot `at` switched where it may, its word written; its children switched again once it
 *  switched — their actors draw as it shows or hides. */
function settle(s: Follow, at: number) {
  const { cells } = s.world
  const cell = at % cells,
    base = at - cell
  const wished = toldAt(s.told, at, CELL_TOLD.wished)
  const was = s.visible[at]
  s.visible[at] = nextVisible(s, at, wished)
  writeState(s, at)
  const up = s.world.parent[cell]
  const pending = parentPending(s, base, cell)
  // A cell whose actor failed shows along with its parent: its load moves its parent's.
  if (pending && s.ready.failedOut(base, cell)) s.marks.mark(base + up)
  // A cell whose content is lost, held back by a child's actor that failed, or under a parent
  // wished that waits for nothing, waits for nothing; its children follow what it waits for.
  const above = !pending || s.unshown.has(base + up)
  const waits = !toldAt(s.told, at, CELL_TOLD.lost) && !s.ready.waitsOnFailed(base, cell) && above
  // Its children, and its files, follow what it waits for: an actor may come over them now.
  if (s.unshown.set(at, wished && !s.visible[at] && waits)) {
    for (const child of s.below[cell]) s.marks.mark(base + child)
    s.files.markCell(at)
  }
  if (s.visible[at] === was) {
    // Hidden and wished no more, it lets the actors in it go.
    if (!s.visible[at] && !wished) releaseIn(s, base, cell)
    return
  }
  // Shown, it draws the actors in it; hidden, it lets them go and shows its own.
  releaseIn(s, base, cell)
  if (!s.visible[at]) s.warmth.release(base, cell)
  s.revision++
  s.moves.note(base / cells, cell)
  // Its children show or hide after it, its parent hides after it.
  for (const child of s.below[cell]) s.marks.mark(base + child)
  if (up >= 0) s.marks.mark(base + up)
}

/** The cells and files waiting switched — the cells first, then each file wished as its hold says
 *  (`FILE_HOLD`, `worldHeld.ts`), the cells as they stand —, the links and words that moved ready
 *  to go up: whether any moved. */
export function settleAll(s: Follow) {
  s.warmth.again(s.marks.mark)
  s.marks.drain(s.visit)
  const redo = s.refile
  s.refile = false
  if (s.files.settle(redo)) {
    s.switchedPages.fileMoved()
    s.revision++
  }
  return s.placed.movedLinks.count + s.movedStates.count + s.files.moved.count > 0
}

/** Whether cell slot `at`, wished and not shown, holds the session's first image as the view band
 *  it was told says (`veilHolds`): ahead within the veil's reach always; ahead past it only while
 *  no stand-in is drawn over it — its own actor or one up the chain, there to be seen
 *  (`actorOver`); beside or behind never. */
export function holdsVeil(s: Follow, at: number) {
  if (toldAt(s.told, at, CELL_TOLD.aside)) return false
  const cell = at % s.world.cells
  return !toldAt(s.told, at, CELL_TOLD.far) || !s.ready.actorOver(at - cell, cell)
}

/** Whether the file of slot `g`, wished and not shown, holds the session's first image: as its
 *  HLOD 0 cell would (`holdsVeil`), always for a file in none. */
export function fileHoldsVeil(s: Follow, g: number) {
  const at = s.files.cellOf(g)
  return at < 0 || holdsVeil(s, at)
}

/** Cell slot `at` of the world told `word` (`CELL_TOLD`), its readiness and its parent's marked,
 *  its children's too once it is activated or only loaded: their actors draw in it or not. */
export function tell(s: Follow, at: number, word: number) {
  const moved = s.told[at] ^ word
  // Its actor's rows placed or parked count in its readiness (`worldPlacements.ts`).
  if (moved & CELL_TOLD.rows) s.placed.missing[at] += word & CELL_TOLD.rows ? -1 : 1
  s.told[at] = word
  // Its parent's load counts its actor, whose hold may have failed; its parent hides after it.
  markWithParent(s.marks, s.world, at)
  // Its children draw in it or not, and show after it.
  if (!(moved & (CELL_TOLD.dormant | CELL_TOLD.wished))) return
  const cell = at % s.world.cells
  for (const child of s.below[cell]) s.marks.mark(at - cell + child)
}
