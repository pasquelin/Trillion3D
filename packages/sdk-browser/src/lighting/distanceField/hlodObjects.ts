import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { MARK_BITS } from '../../visibility/shader/castingMark.ts'
import type { TrackedRoot } from './objectTracker.ts'
import { joinedTo, type JoinedHead } from './joinedRoots.ts'
import { instanceOf, isWorldRoot } from '../../geometry/dag/worlds/worldLinks.ts'
import { appendTo } from '../../../../math/src/sequence/counts.ts'

/**
 * THE HLOD CELLS' FIELDS AS PLACEMENTS. The compiler builds a distance field for the actors of an
 * HLOD cell where their layer allows one (`allowDistanceField`): the merged shell's own triangles,
 * in the space of the world, which a compiled mesh's field never covers. An actor's root names no
 * mesh, so it places none: a stand-in root is made for each field and each of its cell's actor roots
 * — one for each placement of its model. A stand-in is at its root's world, with its mark — an HLOD actor's: its shell casts
 * and the sun's far-shadow test reaches it (`objectTracker.ts`) —, and it is one of the roots the
 * tracker reads only while the cut draws the cell's actor (`WorldCells.draws`): an actor the view
 * does not draw — its cell shown instead, or not loaded — holds no placement and no room in the
 * atlas, and casts nothing through its field. The tracker reads the stand-ins after the cut's roots,
 * as it reads the roots themselves.
 */

/** What tells the stand-ins whether an actor draws: the cut's world cells. */
export interface HlodDraws {
  /** Whether the actor of HLOD cell `cell` of instance `instance` draws at the last cut. */
  draws(instance: number, cell: number): boolean
  /** Moves whenever an answer of `draws` does (`WorldCells.drawRevision`); none asks every stand-in's again at each `join`. */
  readonly drawRevision?: number
}

/** An HLOD actor's root among the cut's roots. */
interface WorldRoot {
  readonly root: TrackedRoot
  readonly rank: number
}

/** The stand-in for actor `world` that places `field`, its cell's, its own id `id` (`TrackedRoot.standIn`: the instance and
 *  the cell's field numbered, the same whatever rows stream before it and whichever actors join or leave). It is listed only while
 *  the cut draws its cell's actor (`createHlodObjects`), so it is hidden as its root is; every
 *  value is read from the root as it stands. */
function standIn(world: WorldRoot, field: MeshField, id: number) {
  const { root, rank } = world
  return {
    field,
    instance: instanceOf(root),
    standsFor: rank,
    standIn: id,
    get world() {
      return root.world
    },
    get worldAt() {
      return root.worldAt
    },
    get parked() {
      return root.parked
    },
    get hidden() {
      return root.hidden
    },
    // An HLOD actor: its host root does not carry the world's own bit, which the
    // packing adds (`packRoots.ts`), and the far-shadow test reaches its shells by it.
    get mark() {
      return (root.mark ?? 0) | MARK_BITS.worldRoot
    },
    get drawDistance() {
      return root.drawDistance
    },
  } satisfies TrackedRoot
}

/** @internal Whether root `rank` of a list is often moving, for the list `joined` that `join` made of `roots`:
 *  a stand-in moves as the root it stands for, a root of the cut as `moving` says. */
export const movingOf = (
  roots: readonly TrackedRoot[],
  joined: readonly TrackedRoot[],
  moving: (rank: number) => boolean,
) => (joined === roots ? moving : (rank: number) => moving(joined[rank].standsFor ?? rank))

/** `movingOf`, one function while its list and `moving` stand: a list of stand-ins would make one
 *  each image, a still one included. */
function heldMovingOf() {
  let list: readonly TrackedRoot[] | undefined,
    of: ((rank: number) => boolean) | undefined,
    holds: (rank: number) => boolean
  return (
    roots: readonly TrackedRoot[],
    joined: readonly TrackedRoot[],
    moving: (rank: number) => boolean,
  ) => {
    if (joined !== list || moving !== of) {
      list = joined
      of = moving
      holds = movingOf(roots, joined, moving)
    }
    return holds
  }
}

/** The fields of the HLOD cells among `fields`: how many, and those of each cell, each with its place among them all. */
function cellFields(fields: readonly MeshField[]) {
  const of = new Map<number, { field: MeshField; at: number }[]>()
  let count = 0
  for (const field of fields) if (field.hlodCell) appendTo(of, field.mesh, { field, at: count++ })
  return { of, count }
}

/** A stand-in for each field of the cell of each of `worlds`, in the order of the list: numbered by the instance of the
 *  chain it lies in, then by the field's place among those of every cell. */
const standInsOf = (worlds: readonly WorldRoot[], { of, count }: ReturnType<typeof cellFields>) =>
  worlds.flatMap((world) =>
    of
      .get(world.root.hlod!.cell)!
      .map(({ field, at }) => standIn(world, field, instanceOf(world.root) * count + at)),
  )

/**
 * The stand-ins for the cells whose fields are `fields` (those flagged `hlodCell`; the others are
 * left alone). `join` returns the cut's roots as they are when there is nothing to place, else a
 * list of them with, after them, the stand-ins of the actors the cut draws now. The list is made again only when the cut's roots — the roots
 * their ranks name among them (`index`, the layout's `ranksEpoch`, which a compaction of the ranks
 * moves) —, its world cells or the actors it draws change, and then it is another list: where the actors
 * alone changed, the cut's roots stand in it at their ranks (`joinedRoots.ts`), and what follows the list
 * reads the stand-ins again, not the roots.
 */
export function createHlodObjects(fields: readonly MeshField[]) {
  let cells = cellFields(fields)
  let joined: readonly TrackedRoot[] = [],
    source: readonly TrackedRoot[] | undefined
  let length = -1,
    rootsAt = -1,
    drawsAt: number | undefined,
    head: JoinedHead = { length: 0 },
    cut: HlodDraws | undefined
  /** Every actor root whose cell has a field, its stand-ins, and whether each is drawn as `joined` holds them. */
  let worlds: WorldRoot[] = [],
    standIns: ReturnType<typeof standIn>[] = []
  let placed = new Uint8Array(0)
  /** Whether the stand-ins still stand for `roots`: the same list, as long, naming the same roots
   *  at its ranks (`index`), the same world cells. */
  const standing = (roots: readonly TrackedRoot[], world: HlodDraws, index: number) =>
    roots === source && roots.length === length && index === rootsAt && world === cut
  return {
    movingOf: heldMovingOf(),
    /** How many HLOD cells have a field. */
    get count() {
      return cells.count
    },
    /** The cells whose fields are `fields` from the next `join` on. */
    setFields(fields: readonly MeshField[]) {
      cells = cellFields(fields)
      ;[joined, worlds, standIns] = [[], [], []]
      source = cut = undefined
    },
    join(
      roots: readonly TrackedRoot[],
      world: HlodDraws | undefined,
      index = 0,
    ): readonly TrackedRoot[] {
      if (!cells.count || !world) return roots
      let changed = !standing(roots, world, index)
      if (changed) {
        ;[source, length, rootsAt, cut] = [roots, roots.length, index, world]
        head = { length }
        worlds = roots.flatMap((root, rank) =>
          isWorldRoot(root) && cells.of.has(root.hlod.cell) ? { root, rank } : [],
        )
        standIns = standInsOf(worlds, cells)
        placed = new Uint8Array(standIns.length)
      } else if (drawsAt !== undefined && world.drawRevision === drawsAt) return joined
      drawsAt = world.drawRevision
      for (let at = 0; at < standIns.length; at++) {
        const drawn = Number(world.draws(standIns[at].instance, standIns[at].field.mesh))
        if (placed[at] === drawn) continue
        placed[at] = drawn
        changed = true
      }
      if (!changed) return joined
      const drawn = standIns.filter((_, at) => placed[at])
      return (joined = joinedTo(head, drawn.length ? [...roots, ...drawn] : roots))
    },
  }
}
