import { NO_INDEX } from '../../../../math/src/constants.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** The ids of the ignore sets the arms of a session use (`CAST_AT.ignoredSet`, 1 and above): one
 *  given back is taken again before a new one is made, so a game that takes pawn after pawn keeps
 *  as many sets as it has pawns in hand at once. */
export function createIgnoreSetIds() {
  const free: number[] = []
  let made = 0
  return {
    take: () => free.pop() ?? ++made,
    give: (set: number) => void free.push(set),
  }
}

/** The ignore sets' ids (`createIgnoreSetIds`). */
export type IgnoreSetIds = ReturnType<typeof createIgnoreSetIds>

/** Whether `node` is `root` or hangs under it. */
function under(node: Object3D | null, root: Object3D) {
  for (let at = node; at; at = at.parent) if (at === root) return true
  return false
}

/** No body: what a set given back holds in the module. */
const NONE = new Uint32Array(0)

/**
 * The bodies a possessed pawn's arm sweeps through: every body under its node — the node's own and
 * its children's, a group whose meshes have physics, a model's cooked bodies, a ragdoll's parts,
 * each found by its node (`bodiesOf`, `BodySlots.bodiesOf`) —, as Unreal's
 * `FCollisionQueryParams::AddIgnoredActor` ignores each component of the arm's owner. They are
 * read again only once a body under the node was made or one of them let go of (`heard`, told by
 * the session's body slots), or the tree under it changed (`moved`), never per sweep nor per
 * change elsewhere in the scene; read again unchanged, nothing is made nor sent. One body is named
 * by itself (`CAST_AT.ignored`, the query's one-body path, as every other query's), several by an
 * ignore set taken from `sets` and written to the module through `ignore` when they change
 * (`CAST_AT.ignoredSet`, `jolt_ignore_set`); the set is given back, emptied, when the pawn is let
 * go (`dispose`) or holds one body again. A body let go of is dropped at once: its id, kept, would
 * name the body its slot holds once the generations come round (`createSimulatedIds`).
 */
export function pawnBodies(
  node: Object3D,
  bodiesOf: (nodes: ReadonlySet<Object3D>, out: number[]) => void,
  ignore: (set: number, ids: Uint32Array) => void,
  sets: IgnoreSetIds,
) {
  const ids: number[] = [],
    found: number[] = [],
    nodes = new Set<Object3D>()
  let stale = true,
    set = 0
  const collect = (part: Object3D) => void nodes.add(part)
  const giveBack = () => {
    if (!set) return
    ignore(set, NONE)
    sets.give(set)
    set = 0
  }
  const gather = () => {
    if (!stale) return
    stale = false
    found.length = 0
    nodes.clear()
    node.traverse(collect)
    bodiesOf(nodes, found)
    found.sort((a, b) => a - b)
    if (found.length === ids.length && found.every((id, k) => id === ids[k])) return
    ids.length = 0
    appendAll(ids, found)
    if (ids.length < 2) return giveBack()
    set ||= sets.take()
    ignore(set, Uint32Array.from(ids))
  }
  return {
    /** The one body the sweep passes through, `NO_INDEX` for none or several. */
    body() {
      gather()
      return ids.length === 1 ? ids[0] : NO_INDEX
    },
    /** The ignore set the sweep passes through, 0 for none: the pawn has one body or none. */
    set() {
      gather()
      return ids.length > 1 ? set : 0
    },
    /** A body was made (`made`) or let go of, by its node and engine id: one under the pawn's
     *  node, or one of its own, has the bodies read again at the next sweep. */
    heard(changed: Object3D, id: number, made: boolean) {
      if (made ? under(changed, node) : ids.includes(id)) stale = true
    },
    /** The tree changed under `parent` — a node added under it, taken from it, moved —: one under
     *  the pawn's node has the bodies read again, a body moved in or out keeping its own. */
    moved(parent: Object3D) {
      if (under(parent, node)) stale = true
    },
    /** The pawn let go of: its set given back, emptied. */
    dispose: giveBack,
  }
}

/** A possessed pawn's bodies (`pawnBodies`). */
export type PawnBodies = ReturnType<typeof pawnBodies>
