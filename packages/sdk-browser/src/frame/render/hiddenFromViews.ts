import {
  OBJECT_NOT_IN_CAPTURES,
  OBJECT_ONLY_OWNER_SEE,
  OBJECT_OWNER_NO_SEE,
} from '../../geometry/rows/page/offsetRow.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { appendNodeRoots, placedRevision } from './targetRoots.ts'

/** The revision the views' lists are kept at: an owner holding a loaded model reads it through the
 *  world (`placedRevision`). */
const ownersRevision = (rt: WebgpuPagesRuntime) =>
  placedRevision(rt.run.gate.revisions.scene, rt.context.placedTargets)

/**
 * THE ROOTS A VIEW DOES NOT DRAW WHATEVER ITS LISTS SAY (`../../geometry/selection/viewFilter.ts`, its
 * `forced`): an object that casts while hidden, and is hidden, is drawn by no view (`bCastHiddenShadow`);
 * and what the view's owner sees of it (`Camera.owner`): a view is the owner's, and owns an object, when
 * its camera's owner is the object or a node above it, and it does not draw an object that is owned and
 * sets `ownerNoSee`, or is not owned and sets `onlyOwnerSee`. An object that stands for a first-person
 * one is `ownerNoSee` whatever it sets (the reference forces it); until a camera names an owner, the
 * main view alone is taken for the owner's and hides it.
 * A capture of the scene that lights it (`ViewOverrides.reflectionCapture`: a reflection capture's
 * face, the sky light's captured scene) does not draw an object not visible in reflections
 * (`visibleInReflections` `false`, `bVisibleInReflectionCaptures`). The shadow maps draw the
 * world-space representation and the object that casts while hidden all the same
 * (`MOBILITY_WORLD_SPACE`, `MOBILITY_HIDDEN_SHADOW`). The roots that may be hidden from a view are the layout's sparse sets
 * (`viewHidden.ts`): each owner's list is derived from them, once for as long as they, the roots' index by node and the scene stand.
 */

/** The views that name no owner: the main view, which takes the stand-ins of first-person objects
 *  for its owner's, the others, and the captures of the scene; and the captures of each owner. */
const MAIN_VIEW = {}
const OTHER_VIEW = {}
const CAPTURE_VIEW = {}
const ownerCaptures = new WeakMap<Object3D, object>()

/** What the list of a view is kept under: its owner, or the kind of view that names none; a
 *  capture's apart. */
function listKey(main: boolean, owner: Object3D | null, capture: boolean) {
  if (!capture) return owner ?? (main ? MAIN_VIEW : OTHER_VIEW)
  if (!owner) return CAPTURE_VIEW
  let key = ownerCaptures.get(owner)
  if (!key) ownerCaptures.set(owner, (key = {}))
  return key
}

/** The roots under an owner, and the set of them, scratch. */
const under: number[] = []
const owned = new Set<number>()

/** The ranks of the roots the view drawn now does not draw: those hidden that cast, those its owner
 *  does not see (`owner`; with none, the stand-ins of first-person objects for the main view
 *  (`main`) and the objects that only an owner sees), and, where it is a capture of the scene
 *  (`ViewOverrides.reflectionCapture`), those not visible in reflections. The same array until the
 *  scene moves. */
export function hiddenFromViews(
  rt: WebgpuPagesRuntime,
  main: boolean,
  owner: Object3D | null,
): readonly number[] {
  const { layout, vis } = rt,
    hidden = layout.viewHidden,
    capture = rt.views?.active.overrides.reflectionCapture === true
  hidden.sync(layout.selectionRoots.length, layout.rootIndex.revision, ownersRevision(rt))
  const key = listKey(main, owner, capture)
  let list = hidden.lists.get(key)
  if (!list) {
    hidden.lists.set(key, (list = []))
    // The roots the owner's view owns. With none, nothing is owned, and the stand-ins of first-person objects
    // keep the main view's rule.
    owned.clear()
    if (owner)
      for (
        let k = 0, end = appendNodeRoots(layout, rt.context.placedTargets, owner, under, 0);
        k < end;
        k++
      )
        owned.add(under[k]!)
    for (const rank of hidden.ranks) {
      const bits = vis.rootOffsets.rowOf(rank)?.bits ?? 0,
        standIn = hidden.isStandIn(rank),
        noSee = (bits & OBJECT_OWNER_NO_SEE) !== 0 || standIn,
        isOwned = owner ? owned.has(rank) : main && standIn
      if (
        hidden.isCaster(rank) ||
        (capture && (bits & OBJECT_NOT_IN_CAPTURES) !== 0) ||
        (isOwned && noSee) ||
        (!isOwned && (bits & OBJECT_ONLY_OWNER_SEE) !== 0)
      )
        list.push(rank)
    }
  }
  return list
}

/** The ranks of the roots that stand, in the world, for a first-person object (`WORLD_SPACE_ROOT`), by rank: read with the lists of
 *  `hiddenFromViews`, again when they change. The same array until the scene moves. */
export function worldSpaceRanks(rt: WebgpuPagesRuntime): readonly number[] {
  const { layout } = rt
  layout.viewHidden.sync(
    layout.selectionRoots.length,
    layout.rootIndex.revision,
    ownersRevision(rt),
  )
  return layout.viewHidden.standInRanks
}
