/**
 * THE WORLD'S HLOD IN THE ONE CUT, AND WHAT DRAWS EACH CELL AND EACH CELL FILE.
 *
 * The cook builds the world's HLOD chain (`world-roots.dag`, `hlod/chain.rs`): per HLOD
 * cell of each layer, the actor of the next — HLOD 1 per HLOD 0 cell, HLOD 2 per HLOD 1 cell, HLOD 3
 * per HLOD 2 cell —, each its own DAG with its true errors and its own culling hierarchy. An actor
 * is a placement of the one cut like any object's (`geometry/hlod/worldHlod.ts`) — one per
 * placement of its model, sharing its records and its hierarchy —, cut by the one rule at the one
 * threshold.
 *
 * What draws a cell is the HLOD switch: an HLOD actor is
 * visible while it is loaded and the cell its sources stream in is not visible. Per HLOD cell and
 * instance, one word says what draws there (`CELL_DRAW`): a visible HLOD 0 cell's placements — its
 * HLOD 0 actor, the source meshes instanced —, or the cell's own actor of the next layer while the
 * cell holding it is visible and the cell itself is not, or nothing of its own. Per cell file a
 * partition placed, one word says whether its main cell is visible: its placements — the source
 * meshes — draw then, whatever their HLOD 0 cell draws (`worldFiles.ts`). The host keeps both
 * (`worldFollow.ts`), switched as a streamed cell's are — shown once wished and loaded, hidden once
 * wished no more, an HLOD cell each after the warm-up of the actors it is about to draw.
 *
 * Behind the cold records: `LINK_HEADER` words (`LINK_HEADER_AT`), then per placement slot its
 * link — its HLOD 0 cell, or the HLOD cell whose actor it is, or an instanced row of it, with
 * `ACTOR_ROW` set (`../../hlod/hlodRows.ts`), the instance of the chain it lies in and its file's
 * word, `NO_INDEX` for none —, then the states, cell after cell for each instance, then a file word
 * per placement slot. The descent reads them (`../shader/worldGateWgsl.ts`): a placement neither its
 * file nor its HLOD 0 cell draws opens nothing, and an actor, like its rows, opens while its cell
 * draws it.
 *
 * Cost a frame: one word read per placement prepared, and the words that moved written; nothing
 * scans the world.
 */
import { structureOf } from '../../selection/actorShape.ts'
import type { DagRoot } from '../types.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { chainChildren } from '../../../../../sdk-core/src/manifest/worldRoots.ts'
import { MARK_BITS } from '../../../visibility/shader/castingMark.ts'

/** The children of each cell of a chain, by its parents' table: made once for the follower of the
 *  cut (`worldFollow.ts`) and the partition's HLOD cells (`../../hlod/hlodCells.ts`), which read
 *  one chain. */
const children = new WeakMap<Int32Array, readonly (readonly number[])[]>()

/** Each cell's children in the chain of `parent`s (`chainChildren`): the cells whose actors lie in
 *  it. */
export function cellChildren(parent: Int32Array) {
  let below = children.get(parent)
  if (!below) children.set(parent, (below = chainChildren(parent)))
  return below
}

/** The root mark's bit on each HLOD actor's placement (`ClusterRoot.mark`): a ray meets none
 *  of it, its objects standing in their own placements. */
export const WORLD_ROOT_MARK = MARK_BITS.worldRoot

/** What an HLOD cell's word draws, bit by bit (`worldFollow.ts`): a visible HLOD 0 cell's
 *  placements, and the cell's own actor of the next layer. Zero: nothing of its own. A cell file's
 *  word is `placements` while its main cell is visible, else zero (`worldFiles.ts`). */
export const CELL_DRAW = { placements: 1, hlod: 2 } as const

/** The bit of a placement's cell word (`setLink`) that says it is that cell's actor, or a row of it
 *  — an object standing as itself in it (`../../hlod/hlodRows.ts`) —: it draws while the cell draws its
 *  actor (`CELL_DRAW.hlod`), and its readiness counts in the actor's. A cell's rank stays below
 *  it. */
export const ACTOR_ROW = 0x80000000

/** The header's words, before the links, by rank: the first state word, the cell count and the
 *  first file word. */
export const LINK_HEADER_AT = { states: 0, cells: 1, files: 2 } as const
/** Words before the links. */
export const LINK_HEADER = 3
/** Words a placement's link takes: its HLOD cell, its instance of the chain, its file's word. */
export const LINK_WORDS = 3

/** The chain of HLOD cells a session switches, whatever actors of it a cut packs: the HLOD 0 cells
 *  first, each layer after the one below. */
export type WorldChain = {
  /** Each cell's parent, -1 for a top cell, its level, and its actor's flags (`CHAIN_ACTOR`: built,
   *  and whether it asks a warm-up; none for an actor not built). */
  parent: Int32Array
  layer: Uint8Array
  actor: Uint8Array
  /** The rows each cell's actor places (`WorldRoots.rows`): each must be covered before its actor
   *  is ready, as a root page must be resident. */
  rows: Uint32Array
  /** The placements of its model, each its own states: one per row of its pose, one without. */
  instances: number
}

/** The chain packed in a cut, each cell's actor placements, the links of every placement slot at
 *  `linkBase`, the state words at `stateBase`, `cells` per instance, their host copy `states`, and
 *  the file words at `fileBase`, one per placement slot, their host copy `files`. */
export type PackedWorld = WorldChain & {
  /** How many HLOD cells the chain holds. */
  cells: number
  /** The placement that is the actor of cell `h` of instance `k` at `k · cells + h`, -1 for none
   *  packed. */
  actorAt: Int32Array
  /** Per HLOD cell, how many ranks of its actor nothing replaces that wear a page: what must be
   *  resident before its actor is ready. */
  roots: Uint32Array
  /** `LINK_WORDS` per placement slot (`setLink`). */
  links: Uint32Array
  linkBase: number
  /** The state of cell `h` of instance `k` at `k · cells + h`, and where they lie in the cold
   *  table. */
  states: Uint32Array
  stateBase: number
  /** The word of the file whose slot is `f` at `f` (`worldFiles.ts`), and where they lie. */
  files: Uint32Array
  fileBase: number
}

/** Whether `root` is an HLOD actor: the one rule every reader of the cut's roots tells them by. */
export const isWorldRoot = <R extends object>(
  root: R,
): root is R & Required<Pick<DagRoot, 'hlod'>> => !!(root as Pick<DagRoot, 'hlod'>).hlod

/** The instance of the chain HLOD actor `root` lies in: the row that places it, 0 without one. */
export const instanceOf = (root: { readonly placement?: { readonly index: number } }) =>
  root.placement?.index ?? 0

/** The words `chain` takes behind the cold records for `slots` placement slots. */
export const worldLinkWords = (slots: number, { parent, instances }: WorldChain) =>
  LINK_HEADER + (LINK_WORDS + 1) * slots + parent.length * instances

/** The ranks of actor `root` nothing replaces that wear a page — its structure's roots; an actor of
 *  no group, one cluster, has no structure (`../../selection/structure.ts`'s `structureIndex`), and
 *  each of its pages no parent replaces is a root —: a root no surface wears is no page
 *  (`../../hlod/worldRecords.ts`), never resident, and nothing to wait for. */
export function actorRoots(root: DagRoot) {
  const roots =
    structureOf(root)?.roots ??
    root.pages.flatMap((page, rank) => (page.parentError == null ? [rank] : []))
  return Array.from(roots).filter((rank) => root.pages[rank].url)
}

/**
 * The world's `chain`, packed with its actors among `roots`, its words written into the cold table
 * `cold` from `at` for `slots` placement slots — those a growth appends included —: the header, each
 * actor linked to its cell and instance (`linkActors`), no other link until a placement says which
 * cell and file it lies in (`GpuSelection.placeInCell`, `worldFollow.ts`), then every state and file
 * word drawing nothing until the host walks them.
 */
export function packWorldLinks(
  chain: WorldChain,
  roots: readonly DagRoot[],
  slots: number,
  { cold, at }: { cold: Uint32Array; at: number },
): PackedWorld {
  const cells = chain.parent.length,
    linkBase = at + LINK_HEADER
  // Every word is resolved before the first cut (`worldFollow.ts`, `sync`).
  const links = new Uint32Array(LINK_WORDS * slots).fill(NO_INDEX),
    states = new Uint32Array(cells * chain.instances),
    files = new Uint32Array(slots)
  const stateBase = linkBase + links.length,
    fileBase = stateBase + states.length
  const world: PackedWorld = {
    ...chain,
    cells,
    actorAt: new Int32Array(states.length).fill(-1),
    roots: new Uint32Array(cells),
    ...{ links, linkBase, states, stateBase, files, fileBase },
  }
  linkActors(world, roots)
  cold[at + LINK_HEADER_AT.states] = stateBase
  cold[at + LINK_HEADER_AT.cells] = cells
  cold[at + LINK_HEADER_AT.files] = fileBase
  cold.set(links, linkBase)
  return world
}

/** The roots counted of an actor whose records are not in: one, never resident, till its records say how
 *  many it has. */
export const LATE_ROOTS = 1

/** Whether actor `root`'s records come with its cell and lie in slots alone (`LateActor`): one always
 *  loaded has them for good. */
export const comesLate = ({ parent }: Pick<PackedWorld, 'parent'>, { hlod }: DagRoot) =>
  !!hlod?.late && parent[hlod.cell] >= 0

/** Each HLOD actor of `roots` is the actor of its cell in the instance its row places. */
function linkActors(world: PackedWorld, roots: readonly DagRoot[]) {
  const { links, actorAt, cells, instances } = world
  roots.forEach((root, w) => {
    if (!isWorldRoot(root)) return
    const { cell } = root.hlod,
      instance = instanceOf(root)
    if (cell >= cells || instance >= instances)
      throw new Error(`WORLD_CELL_RANGE: actor of cell ${cell}, instance ${instance}`)
    world.roots[cell] ||= comesLate(world, root) ? LATE_ROOTS : actorRoots(root).length
    actorAt[instance * cells + cell] = w
    links[w * LINK_WORDS] = (cell | ACTOR_ROW) >>> 0
    links[w * LINK_WORDS + 1] = instance
  })
}

/** Placement `w` of `world` linked to cell `cell` (`-1` none), refused when that is no cell of the
 *  chain whose placements it may be, `WORLD_CELL_RANGE`: no state follows it. A row of a cell's
 *  actor (`actor`) lies in a cell whose actor places rows, of any layer; any other, in an HLOD 0
 *  cell. */
export function checkLinkCell(world: PackedWorld, w: number, cell: number, actor = false) {
  if (cell < 0) return
  if (cell < world.cells && (actor ? world.rows[cell] > 0 : world.layer[cell] === 0)) return
  const kind = actor ? 'cell placing rows' : 'HLOD 0 cell'
  throw new Error(`WORLD_CELL_RANGE: placement ${w} in cell ${cell}, no ${kind} of the chain`)
}

/** Placement `w` of `world` lies in HLOD 0 cell `cell` of instance `instance` now — or is a row of
 *  that cell's actor (`actor`, `ACTOR_ROW`) —, or none (`-1`), and in the file whose word is at
 *  slot `file`, or none (`NO_INDEX`, `worldFiles.ts`): its words written in `world.links`; whether
 *  they moved. A cell the placement cannot lie in is refused (`checkLinkCell`). An instance the cut
 *  does not pack yet links none: no actor of it is drawn, its placements alone stand for it until
 *  a growth packs it — an actor's row keeps its cell, in no instance, and draws nothing. */
export function setLink(
  world: PackedWorld,
  w: number,
  cell: number,
  instance: number,
  file = NO_INDEX,
  actor = false,
) {
  checkLinkCell(world, w, cell, actor)
  const at = w * LINK_WORDS,
    { links } = world,
    packed = instance < world.instances
  const h = cell < 0 ? NO_INDEX : actor ? (cell | ACTOR_ROW) >>> 0 : packed ? cell : NO_INDEX,
    f = packed ? file : NO_INDEX,
    k = packed && (h !== NO_INDEX || f !== NO_INDEX) ? instance : NO_INDEX
  if (links[at] === h && links[at + 1] === k && links[at + 2] === f) return false
  links[at] = h
  links[at + 1] = k
  links[at + 2] = f
  return true
}

/** Whether placement `w` is in no cell and no file (a node always loaded): it draws whatever the
 *  words say. */
export const isUnlinked = ({ links }: PackedWorld, w: number) =>
  links[w * LINK_WORDS] === NO_INDEX && links[w * LINK_WORDS + 2] === NO_INDEX

/** Whether a placement draws, given its link's cell word `h` (`NO_INDEX` for none, `ACTOR_ROW` set
 *  for a cell's actor and its rows), the word of that cell in its instance — `cellWord`, zero without a
 *  cell or an instance packed — and the word of its file — `fileWord`, zero without one
 *  (`CELL_DRAW`). An actor and its rows draw while its cell draws it; any other while its
 *  file or its HLOD 0 cell draws its placements. The host's twin of the shaders' `linkDraws`
 *  (`../shader/worldGateWgsl.ts`). */
const linkDraws = (h: number, cellWord: number, fileWord: number) =>
  h !== NO_INDEX && h & ACTOR_ROW
    ? (cellWord & CELL_DRAW.hlod) !== 0
    : ((cellWord | fileWord) & CELL_DRAW.placements) !== 0

/** Whether placement `w` draws as its words stand: one in neither cell nor file (`isUnlinked`)
 *  always does, any other as `linkDraws` has it. The host's twin of the shaders' `!worldCovers`
 *  (`../shader/worldGateWgsl.ts`). */
export function placementDraws(world: PackedWorld, w: number) {
  if (isUnlinked(world, w)) return true
  const { links, states, files, cells } = world,
    at = w * LINK_WORDS,
    h = links[at],
    k = links[at + 1],
    f = links[at + 2]
  const cellWord = h !== NO_INDEX && k !== NO_INDEX ? states[k * cells + (h & ~ACTOR_ROW)] : 0
  return linkDraws(h, cellWord, f === NO_INDEX ? 0 : files[f])
}
