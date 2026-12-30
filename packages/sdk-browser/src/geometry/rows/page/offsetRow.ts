import { WPO_ROW_ALWAYS, WPO_ROW_VELOCITY } from '../../../visibility/types.ts'
import {
  PLACEMENT_CHANNELS_SHIFT,
  PLACEMENT_FIRST_PERSON,
  PLACEMENT_HOLDOUT,
  PLACEMENT_CAPSULE_INDIRECT_CASTER,
  PLACEMENT_NO_CONTACT_SHADOW,
  PLACEMENT_NO_MARKS,
} from '../../dag/info/placementInfoLayout.ts'
import { storedChannelsOf } from '../../../../../sdk-core/src/contracts/lightGroupsAbi.ts'
import { markedDepthWord } from '../../../../../sdk-core/src/contracts/markedDepthAbi.ts'
import type { SurfaceRow } from '../surfaceRow.ts'
import { bodyMoves, type Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { bodyOfNode } from '../../../../../sdk-core/src/physics/body/engine.ts'
import {
  holdsOffsetSwitches,
  offsetSwitchesOf,
  type OffsetSwitches,
  type ShadowCacheInvalidation,
} from '../../../../../sdk-core/src/world/object/offsetSwitches.ts'

/**
 * What a row's object says of the offset its surface moves its vertices by, as the row writer reads it
 * (`writeOffsetWords`): the switches of the object — whether it evaluates the offset, whether the
 * offset is a motion for the temporal pass, the distance past which it stops (`Object3D.evaluateWorldPositionOffset`,
 * `worldPositionOffsetWritesVelocity`, `worldPositionOffsetDisableDistance`) —, the centre of its
 * bounds in its primitive's space, which the distance is measured to, and the most the offset of its
 * surfaces may move a vertex, the greatest of them all (`maxWorldPositionOffset`). Written by
 * `frame/render/offsetReach.ts` for each root that wears an offset; a row of a root it names
 * nothing for takes the defaults of the switches.
 */
export interface RootOffsetRow {
  /** Whether a body that moves carries the object (`carriedByMovingBody`). */
  carried?: boolean
  evaluate: boolean
  velocity: boolean
  /** In metres, 0 for never. */
  disable: number
  centre: readonly [number, number, number]
  /** In metres, 0 for no limit. */
  most: number
  /** Whether one of the root's surfaces wears an offset the session holds, and whether one of them
   *  always evaluates it (`alwaysEvaluateWorldPositionOffset`). */
  worn: boolean
  always: boolean
  /** How the object keeps its shadows (`Object3D.shadowCacheInvalidation`). */
  cache: ShadowCacheInvalidation
  /** The object's bits (`objectBits`): first person, holdout, no contact shadow, its light groups stored, what its views see of
   *  it; 0 for none of them. */
  bits: number
  /** The object's marked depth word (`markedDepthWord`): its request, its stencil value and its write mask; 0 for an object that does not ask. */
  markedDepth: number
  /** The object's `renderOrder`: which of two placements lying in one plane shows (`../../../placement/coplanar/`). */
  order: number
}

/** What the views read of an object, in the bits of its row above every placement bit
 *  (`PLACEMENT_OBJECT_BITS` leaves them out of a placement's words): it hides from the views that
 *  own it (`Object3D.ownerNoSee`), from every view but those (`onlyOwnerSee`), or from the captures
 *  of the scene that lights it (`visibleInReflections` `false`): `hiddenFromViews` reads them. */
export const OBJECT_NOT_IN_CAPTURES = 1 << 28,
  OBJECT_OWNER_NO_SEE = 1 << 29,
  OBJECT_ONLY_OWNER_SEE = 1 << 30
/** The bits of an object that say what its views see of it. */
export const OBJECT_VIEW_BITS = OBJECT_NOT_IN_CAPTURES | OBJECT_OWNER_NO_SEE | OBJECT_ONLY_OWNER_SEE

/** The bits of an object whose node has switches `s` (`RootOffsetRow.bits`): the placement's own bits for the
 *  object (`PLACEMENT_OBJECT_BITS`: first person, holdout, no contact shadow, its light groups stored from
 *  `PLACEMENT_CHANNELS_SHIFT` where they are not the default, no tyre mark on a `movable` one), then what its views
 *  see of it (`OBJECT_VIEW_BITS`). */
export const objectBits = (s: ReturnType<typeof switchesOfObject>) =>
  (s.firstPerson ? PLACEMENT_FIRST_PERSON : 0) |
  (s.holdout ? PLACEMENT_HOLDOUT : 0) |
  (s.castContactShadow ? 0 : PLACEMENT_NO_CONTACT_SHADOW) |
  (s.castCapsuleIndirectShadow ? PLACEMENT_CAPSULE_INDIRECT_CASTER : 0) |
  (s.mobility === 'movable' ? PLACEMENT_NO_MARKS : 0) |
  (storedChannelsOf(s.lightGroups) << PLACEMENT_CHANNELS_SHIFT) |
  (s.ownerNoSee ? OBJECT_OWNER_NO_SEE : 0) |
  (s.onlyOwnerSee ? OBJECT_ONLY_OWNER_SEE : 0) |
  (s.visibleInReflections ? 0 : OBJECT_NOT_IN_CAPTURES)

/** The switches' defaults: evaluated, a motion, never stopped by the distance. */
const DEFAULT_OFFSET_ROW: RootOffsetRow = {
  evaluate: true,
  velocity: true,
  disable: 0,
  centre: [0, 0, 0],
  most: 0,
  worn: false,
  always: false,
  cache: 'auto',
  bits: 0,
  markedDepth: 0,
  order: 0,
}

const NO_NODE = {}

/** An object a row draws that answers its switches itself (`placedSwitches`): a placement's object
 *  of a compiled model's mesh, its node's switches and its model's where its node holds the
 *  default (`session/world/models/placedRows.ts`); none while neither holds one. */
type Answering = { readonly placedSwitches?: Readonly<OffsetSwitches> }

/** The switches of an object — those it answers itself (`Answering`), else its own —, the defaults
 *  for none. */
export const switchesOfObject = (node: object | undefined) =>
  (node as Answering | undefined)?.placedSwitches ?? offsetSwitchesOf(node ?? NO_NODE)

/** Whether `node` holds a switch, or answers some (`Answering`): one that does not holds every
 *  switch at its default. */
export const objectHoldsSwitches = (node: object) =>
  holdsOffsetSwitches(node) || !!(node as Answering).placedSwitches

/** Whether a body that moves (`bodyMoves`) carries `node`: it, or a node above it, is one. A tyre
 *  mark laid on the ground would not follow it (`PLACEMENT_NO_MARKS`). */
export function carriedByMovingBody(node: Object3D | undefined) {
  for (let at: Object3D | null | undefined = node; at; at = at.parent)
    if (bodyMoves(bodyOfNode(at))) return true
  return false
}

/** The row of an object: `node`'s switches (the defaults for none; `s` when the caller has read them) and its order, the
 *  centre of its bounds and what its surfaces ask (`facts`: the greatest offset, whether one always evaluates; none, it wears
 *  none); its bits take no tyre mark where a body that moves carries it (`carried`, `carriedByMovingBody` when the
 *  caller has not read it). */
export function objectOffsetRow(
  node: Object3D | undefined,
  centre: readonly [number, number, number],
  facts?: { most: number; always: boolean },
  s: ReturnType<typeof switchesOfObject> = switchesOfObject(node),
  carried = carriedByMovingBody(node),
): RootOffsetRow {
  return {
    evaluate: s.evaluate,
    velocity: s.writesVelocity,
    disable: s.disableDistance,
    centre,
    most: facts?.most ?? 0,
    worn: !!facts,
    always: facts?.always === true,
    cache: s.shadowCache,
    bits: objectBits(s) | (carried ? PLACEMENT_NO_MARKS : 0),
    carried,
    markedDepth: markedDepthWord(
      s.renderMarkedDepth,
      s.markedDepthStencilValue,
      s.markedDepthStencilWriteMask,
    ),
    order: node?.renderOrder ?? 0,
  }
}

/** Where a record keeps the offset words: the first word of each (`PageInfo`'s and a blend item's
 *  layouts both name them so). */
export interface OffsetWordsAt {
  readonly wpo: number
  readonly wpoDisableSq: number
  readonly wpoCentre: number
  readonly wpoMost: number
}

/** Writes the offset words of the record at `base` (`PageInfo.wpo`, `wpoDisableSq`, `wpoCentre`,
 *  `wpoMost`, at `at`): the bits of the surface's own (`SurfaceRow.wpo`) with the object's, zero for
 *  a surface that moves no vertex or an object that does not evaluate it (unless the surface always
 *  does). */
export function writeOffsetWords(
  ints: Uint32Array,
  floats: Float32Array,
  at: OffsetWordsAt,
  base: number,
  surface: SurfaceRow,
  object: RootOffsetRow = DEFAULT_OFFSET_ROW,
) {
  const moves = surface.wpo !== 0 && (object.evaluate || (surface.wpo & WPO_ROW_ALWAYS) !== 0)
  ints[base + at.wpo] = moves ? surface.wpo | (object.velocity ? WPO_ROW_VELOCITY : 0) : 0
  floats[base + at.wpoDisableSq] = moves ? object.disable * object.disable : 0
  for (let a = 0; a < 3; a++) floats[base + at.wpoCentre + a] = moves ? object.centre[a]! : 0
  floats[base + at.wpoMost] = moves ? Math.max(object.most, surface.wpoMost) : 0
}
