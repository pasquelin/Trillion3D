import type { GpuCut } from '../../../gpu/core/selection.ts'
import { MAIN_VIEW, type CutOwner, type CutStamp } from '../owner/cutOwner.ts'
import type { FlagShape } from '../flagSections.ts'
import type { CutListCaps } from '../lists/cutListCaps.ts'

/** What the seats ask of the growth of the slots, and hear of it. */
type SlotNeeds = {
  /** The slots the loaded cells' actors ask, where more are owed (`CutSeats.owed`); else 0. */
  readonly owed: number
  /** `owed`, a growth asking them now: a refusal is told against the memory at this call. */
  ask(): number
  /** How many more to make, the most first, each tried where the one before is refused. */
  more(): number[]
  /** The packing took more: the actors that wait take them. */
  grown(): void
  /** The device or the cut's share refused what `asked` slots owed, or their making failed. */
  refuse(asked: number): void
}

/** What a camera cut's dispatches, readbacks and views aside share (`runtime.ts`). */
export type DagRuntimeState = {
  last: GpuCut | null
  /** What the readback copied last was cut under; a new object at each copy, so a dropped dispatch
   *  gives back the one before by its pointer (`../dispatch.ts`). The cut submitted last is the main
   *  view's in the owner (`../owner/cutOwner.ts`). */
  readback?: CutStamp
  pending: Promise<unknown>
  disposed: boolean
  dead: boolean
  worldRevision: number
  /** The rows' epoch its words and worlds are the rows' at (`GpuSelection.epoch`); none before
   *  its adoption. */
  epoch?: number
  /** Advanced by every residency the cut is told (`voidCuts`): a cut made under an older one is
   *  not the cut made now. */
  residencyRevision: number
  /** Advanced only when a page a cut may name left, or the roots changed (`voidCuts`): a readback
   *  copied under an older one may name what the kernel can no longer draw, and is never adopted.
   *  Pages that only arrived leave a readback adoptable: everything it draws is still resident. */
  withdrawnRevision: number
  /** Serial of the main cut whose lists `out` holds and no readback copied yet; -1 none
   *  (`../dispatch.ts`, `copyOwed`). */
  owed: number
  /** Tables being made beside the ones in place, settled once they are made or refused — never
   *  rejected: a failure is the owner's work's (`pending`) —, none once they are in place
   *  (`grown`) or refused: every frame meanwhile cuts on the ones in place, and no root is appended
   *  (`appendRoots`). */
  growing: Promise<void> | undefined
  /** The tables `growing` made, waiting for the next frame's entry to be put in place
   *  (`commitGrownTables`), or freed as the cut is released (`dropGrownTables`); none. */
  grown?: { commit(): void; destroy(): void }
  /** The lists' caps the session asked since the flags were laid out, and the shape they lay them
   *  out in, taken by the next growth (`../queueGrowth.ts`); none asked. */
  reshape?: { caps: CutListCaps; shape: FlagShape }
  /** The caps a growth queued lays the flags out for, held till its tables are in place or
   *  refused (`queueDagGrowth`): asked again meanwhile, they ask nothing (`holdListCaps`). */
  reshaping?: { caps: CutListCaps; shape: FlagShape }
  /** The caps the device or the cut's share last refused the lists at: not asked again while the
   *  session asks them; none. */
  refusedCaps?: CutListCaps
  /** The ranks the readout is to be made for, as the cut's demand moved its size since
   *  (`../queueGrowth.ts`, `askListCap`); 0: none. */
  growList: number
  /** The ranks the device or the cut's share last refused the readout at: none asked at or past
   *  them; 0: none. */
  refusedList: number
  /** The records the list of visible clusters is to be made for, as the cut's demand moved its size
   *  (`../visible/visibleGrowth.ts`); 0: none. */
  growVisible: number
  /** The records a longer list is being made for beside the one in place, till it is in place or
   *  refused; 0: none. */
  makingVisible: number
  /** The records the device or the cut's share last refused the visible list at: none asked at or
   *  past them; 0: none. */
  refusedVisible: number
  /** The slots the world's HLOD actors take in turn (`runtimeSeats.ts`), as their growth reads them
   *  (`../slotGrowth.ts`); none where the packing keeps none. */
  slots?: SlotNeeds
  /** Whether the placement tree's last sync left a fit owed (`TreeFollower.stale`): the cuts until
   *  the next sync read none of its cells' boxes (`OCCLUSION_TREE_STALE`). */
  treeStale: boolean
}

/** A cut's state before its first dispatch. */
export const createDagRuntimeState = (): DagRuntimeState => ({
  last: null,
  pending: Promise.resolve(),
  disposed: false,
  dead: false,
  worldRevision: 0,
  residencyRevision: 0,
  withdrawnRevision: 0,
  owed: -1,
  growing: undefined,
  growList: 0,
  refusedList: 0,
  growVisible: 0,
  makingVisible: 0,
  refusedVisible: 0,
  treeStale: false,
})

/** The next dispatch cuts and reads back again: the main view's cut and readback in hand stand on
 *  no residency any more. The cut in hand stays. */
export function recutMain(owner: CutOwner, state: DagRuntimeState) {
  recutView(owner, MAIN_VIEW)
  if (state.readback) state.readback.residency = -1
}

/** `view`'s next dispatch cuts again: its cut in hand stands on no residency any more. */
export function recutView(owner: CutOwner, view: number) {
  const cut = owner.cuts[view - 1]
  if (cut) cut.residency = -1
}
