/**
 * The ragdoll a page holds (`Ragdoll`, `ragdollTypes.ts`): what it asks — its mode, strengths,
 * blends, reflexes, damping and tuning, a recovery, a hit or a shot, where its head and hands reach
 * (`ragdollReach.ts`) — and what the simulation told it — its parts' frames, fallen, settled,
 * gripping, demoted. The world's physics session reads what it asks each frame and makes it in the
 * module (`ragdollSession.ts`); every live ragdoll is listed in `liveRagdolls` for it to find.
 */
import type { CollisionOptions } from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type {
  RagdollAsset,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type {
  RagdollBehaviourId,
  RagdollState,
  RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { refuseRagdollProblems } from '../../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
import {
  boundedControl,
  RAGDOLL_CONTROLS,
  RAGDOLL_EVENTS,
  RAGDOLL_MODES,
  type RagdollMode,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { RagdollActName } from '../../../../sdk-core/src/physics/ragdoll/ragdollActs.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type {
  RagdollMeasures,
  RagdollTuningPatch,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { ActControl } from './ragdollAct.ts'
import { bindAsset } from './ragdollBind.ts'
import { frozenCopy } from './ragdollFrozen.ts'
import { createGetUp } from './ragdollGetUp.ts'
import { frameOnAnimation, measuresOf } from './ragdollMake.ts'
import { partsOf, type PartControl } from './ragdollParts.ts'
import { performBehaviour, ragdollIs, showBehaviour } from './ragdollPerform.ts'
import type { RagdollPose } from './ragdollPose.ts'
import { ReachControl } from './ragdollReach.ts'
import { DampingControl, ReflexControl } from './ragdollReflexes.ts'
import { skeletonOf } from './ragdollSkeleton.ts'
import {
  finiteXyz,
  nearestPart,
  shotReactions,
  STRIKES_UNMADE,
  type Strike,
} from './ragdollStrikes.ts'
import { TuningControl } from './ragdollTune.ts'
import type {
  Ragdoll,
  RagdollActOptions,
  RagdollDamping,
  RagdollEvent,
  RagdollGetUpClips,
  RagdollGrabOptions,
  RagdollPartControl,
  RagdollPerformParams,
  RagdollReflexes,
  RagdollShotReactions,
  RagdollTuning,
  RagdollWeapon,
} from './ragdollTypes.ts'

/** Every ragdoll made and not disposed: what each physics session makes of those in its scene. */
export const liveRagdolls = new Set<RagdollHandle>()

/** What the session that made a ragdoll answers its calls with. */
export interface RagdollSessionLink {
  /** Asks the world for a frame: what the ragdoll asks is sent at the next. */
  invalidate(): void
}

/** The status bits of a body at rest: asleep, or at rest after its fall (its reflexes'). */
const RESTING = RAGDOLL_STATUS.asleep | RAGDOLL_STATUS.rested
/** The status bits whose rise is told, and the event each tells, in the order a fall goes: a step,
 *  held back at the edge, the balance lost. */
const TOLD: readonly (readonly [number, RagdollEvent])[] = [
  [RAGDOLL_STATUS.stumbling, 'stumbled'],
  [RAGDOLL_STATUS.teetering, 'teetering'],
  [RAGDOLL_STATUS.lost, 'lostBalance'],
  [RAGDOLL_STATUS.kneeling, 'kneeled'],
  [RAGDOLL_STATUS.overWall, 'overWall'],
  [RAGDOLL_STATUS.fallen, 'fallen'],
  [RAGDOLL_STATUS.braced, 'braced'],
]

/** `asset` bound to `root`'s skeleton (`bindAsset`), refused by its first problem there, copied
 *  whole and frozen: what the page keeps of it changes nothing of the ragdoll's. */
function frozenAsset(root: Object3D, asset: RagdollAsset): RagdollAsset {
  const bound = bindAsset(asset, skeletonOf(root))
  refuseRagdollProblems(bound.problems)
  return frozenCopy(bound.asset)
}

/** Refuses a second ragdoll on `root`: a root holds one, as a skeletal mesh component holds one
 *  physics asset, swapped in place (`setAsset`). */
function refuseSecond(root: Object3D) {
  for (const live of liveRagdolls)
    if (live.model === root)
      throw new RangeError(
        `${skeletonOf(root).label} has a ragdoll: swap its asset (setAsset), or dispose it first.`,
      )
}

/** A ragdoll on a skeleton (`Ragdoll`). */
export class RagdollHandle implements Ragdoll {
  #parts: readonly PartControl[]
  #asset: RagdollAsset
  /** The asset the page last gave it (`make`, `setAsset`), bound and frozen: what a behaviour's own
   *  change of its joints is counted from (`perform('limits')`). */
  _given: RagdollAsset
  #mode: RagdollMode = 'animated'
  #strength: number = RAGDOLL_CONTROLS.strength.default
  #hold: number = RAGDOLL_CONTROLS.hold.default
  readonly #reflexes = new ReflexControl(() => this._asked())
  readonly #damping = new DampingControl(() => this._asked())
  /** Where its head and hands reach (`ragdollReach.ts`), what it is asked to do (`ragdollAct.ts`),
   *  and its tuning (`ragdollTune.ts`): each written by the frame that follows a change. */
  readonly _reach = new ReachControl(() => this._session?.invalidate())
  readonly _acts = new ActControl(() => this._session?.invalidate())
  readonly _tuning: TuningControl
  readonly #events = new Map(RAGDOLL_EVENTS.map((event) => [event, createListeners()]))
  getUpClips: RagdollGetUpClips | null = null
  /** Each part's strength and blend, made again with its parts (`setAsset`). */
  _strengths: Float32Array
  _blends: Float32Array
  /** Counts what it asks: the drive (mode, strengths, blends, hold), and the asset. */
  _asks = 0
  _remakes = 0
  /** Counts its joints' limits changed in place (`_limit`): written to its made ragdoll at the
   *  next frame. */
  _limits = 0
  /** Its get-up after a fall (`ragdollGetUp.ts`), kept over its remakes. */
  readonly _getUp = createGetUp()
  /** A recovery asked and not yet begun: its seconds. A mode set asks one of none: a recovery or a
   *  get-up going on ends at once. */
  _recover: number | null = null
  /** Whether a recovery goes on: its pose still blending back into the animation (`frameMade`). */
  _recovering = false
  /** The hits and shots asked and not yet written (`ragdollStrikes.ts`). */
  readonly _strikes: Strike[] = []
  /** The pose its parts are framed on the animation by while none of its bodies stood
   *  (`frameOnAnimation`): made once for what it is made of, let go of once it is made. */
  _framer: RagdollPose | null = null
  _disposed = false
  /** The session that made it, its root's world scale it was made at, the status the simulation
   *  last told (`RAGDOLL_STATUS`), and whether the level of detail let it go. */
  _session: RagdollSessionLink | null = null
  /** Its parts' engine ids while it is made (`RagdollPartControl._engine`). */
  _engines: readonly number[] | null = null
  _scale = 1
  _status = 0
  /** Its parts whose joint is broken, a bit a part by its rank, as the simulation last told
   *  (`RagdollPartControl.broken`). */
  _broken = 0
  _demoted = false
  /** As its last made ragdoll was let go of (`dropMade`): where the animation held its root
   *  (world, metres), and whether the level of detail had let it go — its bodies asleep for that,
   *  not at rest. What its next make is measured against (`makeMade`). */
  readonly _dropped = { root: new Float32Array(3), demoted: false }
  /** Its body's measures as it was made (`measures`); `null` before its make, when each read
   *  measures it as it stands — its root may be scaled until then. */
  _measures: RagdollMeasures | null = null
  /** Whether a hand grips (`gripping`), and whether a grip it had when it was made again waits to
   *  be told by its new bodies: while they reach for it (`RAGDOLL_STATUS.reaching`), their status
   *  saying none tells nothing. */
  _gripping = false
  _regrip = false
  /** Whether its parts' frames (`parts`) are its simulated bodies': a ragdoll made again
   *  (`setAsset`, or after its module lost it) starts where they stand. */
  _shown = false

  readonly model: Object3D
  /** What its parts are to the other bodies (`RagdollOptions.collision`). */
  readonly collision: CollisionOptions
  constructor(model: Object3D, asset: RagdollAsset, collision: CollisionOptions) {
    refuseSecond(model)
    this.model = model
    this.collision = collision
    this._given = this.#asset = frozenAsset(model, asset)
    ;({
      parts: this.#parts,
      strengths: this._strengths,
      blends: this._blends,
    } = partsOf(this, this.#asset))
    this._tuning = new TuningControl(this.#asset)
    liveRagdolls.add(this)
    this._remade()
  }
  get asset() {
    return this.#asset
  }
  get parts() {
    return this.#parts
  }
  /** Its part whose body the engine id `id` names while it is made, else `null`: what a scene
   *  query that met one of its bodies tells (`BodySlots.partOf`). */
  _partOf(id: number): RagdollPartControl | null {
    return this.#parts[this._engines?.indexOf(id) ?? -1] ?? null
  }
  get mode() {
    return this.#mode
  }
  set mode(mode: RagdollMode) {
    if (!RAGDOLL_MODES.includes(mode))
      throw new RangeError(`A ragdoll's mode is one of ${RAGDOLL_MODES.join(', ')}, not ${mode}.`)
    // Any mode set ends a recovery going on; the drive is asked again for a change alone.
    this._recover = 0
    this._recovering = false
    if (mode === this.#mode) return
    this.#mode = mode
    this._asked()
  }
  get strength() {
    return this.#strength
  }
  set strength(value: number) {
    const held = boundedControl('strength', value)
    if (held === this.#strength) return
    this.#strength = held
    this._asked()
  }
  get hold() {
    return this.#hold
  }
  set hold(value: number) {
    const held = boundedControl('hold', value)
    if (held === this.#hold) return
    this.#hold = held
    this._asked()
  }
  get reflexes(): ReflexControl {
    return this.#reflexes
  }
  set reflexes(values: Partial<RagdollReflexes>) {
    this.#reflexes.assign(values)
  }
  get damping(): DampingControl {
    return this.#damping
  }
  set damping(values: Partial<RagdollDamping>) {
    this.#damping.assign(values)
  }
  get tuning(): RagdollTuning {
    return this._tuning.values
  }
  set tuning(patch: RagdollTuningPatch) {
    const was = this._tuning.changes
    this._tuning.set(patch)
    if (this._tuning.changes !== was) this._session?.invalidate()
  }
  resetTuning() {
    const was = this._tuning.changes
    this._tuning.forget(this.#asset)
    if (this._tuning.changes !== was) this._session?.invalidate()
  }
  get measures() {
    return this._measures ?? measuresOf(this)
  }
  // `'animated'`: none of it, at once; what its bodies told is kept, told no more, for a mode set
  // back before a frame sends `'animated'` (`frameMade` clears it then).
  get gripping() {
    return this.#mode !== 'animated' && this._gripping
  }
  get fallen() {
    return this.#mode !== 'animated' && (this._status & RAGDOLL_STATUS.fallen) !== 0
  }
  get settled() {
    return this.#mode !== 'animated' && (this._status & RESTING) !== 0
  }
  get demoted() {
    return this._demoted
  }
  is(state: RagdollState) {
    // A recovery asked of a made ragdoll begins at its next frame: it is on its way already.
    const recovering = this._recovering || (!!this._session && !!this._recover)
    return ragdollIs(this.#mode === 'animated' ? 0 : this._status, this.#mode, state, recovering)
  }
  perform(id: RagdollBehaviourId, params?: RagdollPerformParams) {
    performBehaviour(this, id, params)
  }
  show(id: RagdollBehaviourId, params?: RagdollPerformParams, stimulus?: RagdollStimulus) {
    showBehaviour(this, id, params, stimulus)
  }
  part(which: number | RagdollRole, side?: -1 | 0 | 1): RagdollPartControl {
    const found =
      typeof which === 'number'
        ? this.parts[which]
        : this.parts.find((p) => p.role === which && (side === undefined || p.side === side))
    if (!found)
      throw new RangeError(
        `A ragdoll has no part ${which}${side === undefined ? '' : ` on side ${side}`}.`,
      )
    return found
  }
  below(part: number | RagdollPartControl, includeSelf = true) {
    const top = typeof part === 'number' ? part : (part as PartControl)._rank()
    const under = new Set([top])
    this.#asset.parts.forEach((p, k) => p.parent >= 0 && under.has(p.parent) && under.add(k))
    return this.parts.filter(({ index }) => under.has(index) && (includeSelf || index !== top))
  }
  hit(point: XYZLike, impulse: XYZLike, part?: RagdollPartControl | number): RagdollPartControl {
    const at = finiteXyz('hit point', point),
      push = finiteXyz('hit impulse', impulse)
    return this._strike(this.#struck('hit', at, part), at, push, null)
  }
  shot(
    point: XYZLike,
    impulse: XYZLike,
    reactions?: Partial<RagdollShotReactions>,
    part?: RagdollPartControl | number,
  ) {
    const at = finiteXyz('shot point', point),
      push = finiteXyz('shot impulse', impulse),
      reacts = shotReactions(reactions)
    return this._strike(this.#struck('shot', at, part), at, push, reacts)
  }
  /** The rank of the part a `what` at `at` (world) strikes: `part`'s — one of its own, or its rank
   *  —, else the nearest's; a `RangeError` for a part not its own. */
  #struck(what: string, at: readonly number[], part?: RagdollPartControl | number) {
    if (part === undefined) return this.#nearest(at)
    const rank = typeof part === 'number' ? part : part.index
    if (this.#parts[rank] === undefined || (typeof part !== 'number' && this.#parts[rank] !== part))
      throw new RangeError(`A ragdoll's ${what} is on one of its parts, not ${rank}.`)
    return rank
  }
  /** The rank of the part whose capsule, as it stands, is nearest `point` (world). */
  #nearest(point: readonly number[]) {
    this._frame()
    return nearestPart(this.#asset, this.#parts, this._scale, point).index
  }
  /** Its parts framed where its animation holds them while none of its bodies stood yet
   *  (`frameOnAnimation`): what a strike or a behaviour finds the body by. */
  _frame() {
    for (let k = 0; k < this.#parts.length; k++) if (this.#parts[k]._framed) return
    frameOnAnimation(this)
  }
  /** Queues a strike at `point` of `impulse` on the part of rank `part`, written by the next frame
   *  of its made ragdoll after its drive (`writeStrikes`); returns that part. Not made, it keeps
   *  the last `STRIKES_UNMADE`. */
  _strike(
    part: number,
    point: readonly number[],
    impulse: readonly number[],
    shot: Strike['shot'],
  ) {
    if (!this._session && this._strikes.length >= STRIKES_UNMADE) this._strikes.shift()
    this._strikes.push({ part, point, impulse, shot })
    this._session?.invalidate()
    return this.#parts[part]
  }
  lookAt(point: XYZLike | null) {
    this._reach.lookAt(point)
  }
  aim(point: XYZLike | null, side: -1 | 0 | 1 = 0) {
    this._reach.aim(point, side)
  }
  weapon(side: -1 | 1, weapon: RagdollWeapon | null) {
    this._reach.weapon(side, weapon)
  }
  grab(point: XYZLike, options?: RagdollGrabOptions) {
    this._reach.grab(point, options)
  }
  release(side: -1 | 0 | 1 = 0) {
    this._reach.release(side)
    // Nothing left to grab, a grip its new bodies were to take again is let go.
    if (!this._reach.grabbing) this._regrip = false
  }
  act(name: RagdollActName, options: RagdollActOptions | null = {}) {
    this._acts.act(name, options, this.#parts.length)
  }
  acting(name: RagdollActName) {
    return this._acts.acting(name)
  }
  fall() {
    this.mode = 'limp'
  }
  recover(seconds: number = RAGDOLL_CONTROLS.recover.default) {
    const time = boundedControl('recover', seconds)
    this.mode = 'animated'
    this._recover = time
  }
  on(event: RagdollEvent, listener: () => void) {
    const heard = this.#events.get(event)
    if (!heard) throw new RangeError(`A ragdoll tells ${RAGDOLL_EVENTS.join(', ')}, not ${event}.`)
    return heard.subscribe(listener)
  }
  setAsset(asset: RagdollAsset) {
    this._given = this.#asset = frozenAsset(this.model, asset)
    // The strikes not yet written name the parts it had; its body is measured again.
    this._strikes.length = 0
    this._measures = null
    this._tuning.reset(this.#asset)
    ;({
      parts: this.#parts,
      strengths: this._strengths,
      blends: this._blends,
    } = partsOf(this, this.#asset, this.#parts))
    this._remade()
  }
  /** Its joints' limits and soft limits as `asset` gives them, the rest of it its own
   *  (`perform('limits')`, `'softLimits'`): set in place on its made joints at the next frame
   *  (RAGDOLL_LIMITS) — its bodies and their motion, its grips and the strikes asked kept —, at its
   *  make while it is not made; the asset the page gave it kept (`_given`). */
  _limit(asset: RagdollAsset) {
    this.#asset = frozenAsset(this.model, asset)
    this._limits++
    this._session?.invalidate()
  }
  dispose() {
    if (this._disposed) return
    this._disposed = true
    this._strikes.length = 0
    liveRagdolls.delete(this)
    this._remade()
  }
  /** What it asks changed: sent at the next frame. */
  _asked() {
    this._asks++
    this._session?.invalidate()
  }
  /** What it is made of, or whether it is, changed: its world's physics makes it again. The link
   *  to the session that made it goes with what it was made of — its parts' body slots —: a hit
   *  before the next frame waits for the bodies it makes. */
  _remade() {
    this._remakes++
    this._session = null
    this._framer = null
    this.model._link?.collision?.(this.model)
  }
  /** Its status is `status`, and `broken` its parts whose joint is broken, a bit a part: the
   *  events of the bits that rose are told, in the order a fall goes; settled once, asleep or at
   *  rest; a grip begun or the last one let go (`_regrip`). `reported` by the simulation, each
   *  hand's grip that fell is marked opened on its reach (`ReachControl.opened`): the module let
   *  go of it — but while its new bodies reach for the grip a remake held (`_regrip`), which they
   *  have not taken yet. A status cleared on the page — given back to the animation, let go of for
   *  good — opens no grip: its grabs are asked anew as they stand. `'animated'` on the page, a
   *  record its bodies wrote before the module took the mode changes nothing: what they told
   *  before is kept, read as none and told no more, until the frame that sends `'animated'` clears
   *  it (`frameMade`) or a mode set back first reads it on — a bit that rose meanwhile is told by
   *  the next record then, never once `'animated'` is sent. */
  _told(status: number, broken = 0, reported = true) {
    if (reported && this.#mode === 'animated') return
    const was = this._status,
      rose = status & ~was
    this._status = status
    this._broken = broken
    for (let i = 0; i < TOLD.length; i++) if (rose & TOLD[i][0]) this._emit(TOLD[i][1])
    if (status & RESTING && !(was & RESTING)) this._emit('settled')
    // New bodies still reaching for the grip a remake held (`_regrip`) let go of nothing.
    if (reported && !this._regrip) this._reach.opened(was & ~status, rose)
    const grips = (status & RAGDOLL_STATUS.gripping) !== 0
    // Its new bodies grip, or reach for nothing: the grip a remake held is told as it stands.
    if (grips || !(status & RAGDOLL_STATUS.reaching)) this._regrip = false
    if (grips === this._gripping || this._regrip) return
    this._gripping = grips
    this._emit(grips ? 'grabbed' : 'released')
  }
  /** Its bodies let go of — to be made `again`, or for good —: for good, its status is none and a
   *  grip it had told let go; made again, what it was told holds until its new bodies tell
   *  otherwise — a bit is told again once it dropped —, a grip it had waiting for them. */
  _unmade(again: boolean) {
    this._regrip = again && this._gripping
    if (!again) this._told(0, 0, false)
  }
  /** Tells `event`. */
  _emit(event: RagdollEvent) {
    this.#events.get(event)!.emit()
  }
}
