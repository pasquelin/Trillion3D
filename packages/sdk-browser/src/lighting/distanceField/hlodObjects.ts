import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { MARK_BITS } from '../../visibility/shader/castingMark.ts'
import type { TrackedRoot } from './objectTracker.ts'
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
}

/** An HLOD actor's root among the cut's roots. */
interface WorldRoot {
  readonly root: TrackedRoot
  readonly rank: number
}

/** The stand-in for actor `world` that places `field`, its cell's. It is listed only while
 *  the cut draws its cell's actor (`createHlodObjects`), so it is hidden as its root is; every
 *  value is read from the root as it stands. */
function standIn(world: WorldRoot, field: MeshField) {
  const { root, rank } = world
  return {
    field,
    instance: instanceOf(root),
    standsFor: rank,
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

/**
 * The stand-ins for the cells whose fields are `fields` (those flagged `hlodCell`; the others are
 * left alone). `join` returns the cut's roots as they are when there is nothing to place, else a
 * list of them with, after them, the stand-ins of the actors the cut draws now. The list is made again only when the cut's roots — the roots
 * their ranks name among them (`index`, the layout's `ranksEpoch`, which a compaction of the ranks
 * moves) —, its world cells or the actors it draws change, and then it is another list.
 */
export function createHlodObjects(fields: readonly MeshField[]) {
  const cells = fields.filter((field) => field.hlodCell),
    fieldsOf = new Map<number, MeshField[]>()
  for (const field of cells) appendTo(fieldsOf, field.mesh, field)
  let joined: readonly TrackedRoot[] = []
  let source: readonly TrackedRoot[] | undefined
  let length = -1,
    rootsAt = -1
  let cut: HlodDraws | undefined
  let worlds: WorldRoot[] = []
  /** The stand-in of every actor root whose cell has a field, and whether each is drawn as `joined` holds them. */
  let standIns: ReturnType<typeof standIn>[] = []
  let placed = new Uint8Array(0)
  /** Whether the stand-ins still stand for `roots`: the same list, as long, naming the same roots
   *  at its ranks (`index`), its world roots the same, the same world cells. */
  const standing = (roots: readonly TrackedRoot[], world: HlodDraws, index: number) =>
    roots === source &&
    roots.length === length &&
    index === rootsAt &&
    world === cut &&
    worlds.every(({ root, rank }) => roots[rank] === root)
  return {
    movingOf: heldMovingOf(),
    /** How many HLOD cells have a field. */
    count: cells.length,
    join(
      roots: readonly TrackedRoot[],
      world: HlodDraws | undefined,
      index = 0,
    ): readonly TrackedRoot[] {
      if (!cells.length || !world) return roots
      let changed = !standing(roots, world, index)
      if (changed) {
        source = roots
        length = roots.length
        rootsAt = index
        cut = world
        worlds = []
        roots.forEach((root, rank) => {
          if (isWorldRoot(root) && fieldsOf.has(root.hlod.cell)) worlds.push({ root, rank })
        })
        standIns = worlds.flatMap((at) =>
          fieldsOf.get(at.root.hlod!.cell)!.map((field) => standIn(at, field)),
        )
        placed = new Uint8Array(standIns.length)
      }
      for (let at = 0; at < standIns.length; at++) {
        const drawn = world.draws(standIns[at].instance, standIns[at].field.mesh) ? 1 : 0
        if (placed[at] === drawn) continue
        placed[at] = drawn
        changed = true
      }
      if (!changed) return joined
      const drawn = standIns.filter((_, at) => placed[at])
      return (joined = drawn.length ? [...roots, ...drawn] : roots)
    },
  }
}
