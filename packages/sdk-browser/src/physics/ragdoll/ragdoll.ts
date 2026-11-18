/**
 * The ragdoll a page holds (`Ragdoll`, `ragdollTypes.ts`): what it asks — its mode, strengths,
 * blends, poses, reflexes, damping and tuning, a recovery, a hit or a shot, where its head and hands reach
 * (`ragdollReach.ts`) — and what the simulation told it — its parts' frames, fallen, settled,
 * gripping, demoted. The world's physics session reads what it asks each frame and makes it in the
 * module (`ragdollSession.ts`); every live ragdoll is listed in `liveRagdolls` for it to find.
 */
import {
  channelMaskWords,
  resolveCollision,
  type CollisionChannel,
  type CollisionOptions,
  type ResolvedCollision,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import type {
  RagdollAsset,
  RagdollRole,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import type {
  RagdollBehaviourId,
  RagdollState,
  RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import {
  checkRagdollAsset,
  refuseRagdollProblems,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollCheck.ts'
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
  RagdollBodyMeasures,
  RagdollTuningPatch,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../../session/host/families.ts'
import { ActControl } from './ragdollAct.ts'
import { bindAsset } from './ragdollBind.ts'
import { frozenCopy } from './ragdollFrozen.ts'
import { createGetUp, pageRise } from './ragdollGetUp.ts'
import { apartOf, frameOnAnimation, measuresOf } from './ragdollMake.ts'
import { bitAt, LASTING, partsOf, resolvedOf, type PartControl } from './ragdollParts.ts'
import { performBehaviour, ragdollIs, SETTLED, showBehaviour } from './ragdollPerform.ts'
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
import { rootHeldList } from '../../../../sdk-core/src/world/animation/engine.ts'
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
  RagdollStaged,
  RagdollStageOptions,
  RagdollStageWorld,
  RagdollTuning,
  RagdollWeapon,
} from './ragdollTypes.ts'

/** Every ragdoll made and not disposed, held by its model (`rootHeldList`): what each physics
 *  session makes of those in its scene. A model the page lets go of — a closed world's, its ragdoll
 *  never disposed — takes its ragdoll with it. */
export const liveRagdolls = rootHeldList((ragdoll: RagdollHandle) => ragdoll.model)

/** What the session that made a ragdoll answers its calls with. */
export interface RagdollSessionLink {
  /** Asks the world for a frame: what the ragdoll asks is sent at the next. */
  invalidate(): void
  /** Whether the world advances its mixers (its animation module runs): a get-up plays its clip
   *  only then (`ragdollGetUp.ts`). */
  animates(): boolean
}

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
  if (liveRagdolls.on(root)?.size)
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
  readonly _reach = new ReachControl(() => this._woke())
  readonly _acts = new ActControl(() => this._woke())
  readonly _tuning: TuningControl
  /** What hears each event, a part torn off told its part (`on('torn')`), a blow its part and
   *  what struck it (`on('struck')`). */
  readonly #events = new Map(
    RAGDOLL_EVENTS.map((event) => [
      event,
      createListeners<[part: RagdollPartControl, by: Object3D | null]>(),
    ]),
  )
  getUpClips: RagdollGetUpClips | null = null
  /** Each part's strength, blend and pose, made again with its parts (`setAsset`): its poses none
   *  until one is asked (`RagdollPartControl.pose`). */
  _strengths: Float32Array
  _blends: Float32Array
  _poses: Float32Array | null = null
  /** Counts what it asks: the drive (mode, strengths, blends, hold), its parts' poses, and the
   *  asset. */
  _asks = 0
  _poseChanges = 0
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
  /** What it was asked since the simulation last answered: 2 asked and not yet written, 1 written
   *  and not yet answered, 0 neither. While it is above 0 it is settled no more (`is('settled')`):
   *  what it asked may wake it. Written, the page's waking message its asks went in
   *  (`SessionState.wakes`, `_wokenAt`): only the answer of a tick that had heard it answers them —
   *  one of a tick run before, late on a busy worker, says nothing of them. */
  _woken = 0
  _wokenAt = 0
  /** Counts what it was asked that may wake it (`_woke`). */
  #wakes = 0
  /** The mode it held when the page last changed it, what it had asked then (`_asks`, `_woken`)
   *  and `#wakes` after the change: while no frame wrote it (`_woken` still 2) and nothing else was
   *  asked, that mode is the module's still. */
  #left: { mode: RagdollMode; asks: number; woken: number; wakes: number } | null = null
  /** Its parts whose joint is broken, and its parts torn off, a bit a part by its rank, as the
   *  simulation last told (`RagdollPartControl.broken`, `torn`). */
  _broken = 0
  _torn = 0
  _demoted = false
  /** As its last made ragdoll was let go of (`dropMade`): where the animation held its root
   *  (world, metres), whether the level of detail had let it go — its bodies asleep for that, not
   *  at rest —, and, let go of to be made again, the engine id of its body at each bone (`null`
   *  for good): what its next make is measured against and goes on from (`makeMade`). */
  readonly _dropped = {
    root: new Float32Array(3),
    demoted: false,
    bodies: null as ReadonlyMap<number, number> | null,
  }
  /** Its body's measures as it was made (`measures`); `null` before its make, when each read
   *  measures it as it stands — its root may be scaled until then. */
  _measures: RagdollBodyMeasures | null = null
  /** Whether a hand grips (`gripping`), and whether a grip it had when it was made again waits to
   *  be told by its new bodies: while they reach for it (`RAGDOLL_STATUS.reaching`), their status
   *  saying none tells nothing. */
  _gripping = false
  _regrip = false
  /** Whether its parts' frames (`parts`) are its simulated bodies': a ragdoll made again
   *  (`setAsset`, or after its module lost it) starts where they stand. */
  _shown = false

  readonly model: Object3D
  /** What its parts are to the other bodies (`RagdollOptions.collision`, `collision`), what that
   *  resolves to — the one object a frame's writer finds its filter by, resolved once — and the key
   *  of that filter once set (`filterKey`), whether they meet each other, and whose blows its
   *  stagger answers and their two words (`channelMaskWords`; none: every channel's); the count of
   *  their changes, written at the next frame (`writeCollision`). */
  #collision: CollisionOptions
  #resolved: ResolvedCollision | null = null
  #filter: string | null = null
  #selfCollision = true
  /** The pairs of its parts its make keeps apart, by rank (`partsApart`): read at the first ask
   *  of an asset. */
  #apart: readonly (readonly [number, number])[] | null = null
  #struckBy: readonly (CollisionChannel | number)[] | null = null
  _struckWords: readonly [number, number] | null = null
  _collisions = 0
  constructor(model: Object3D, asset: RagdollAsset, collision: CollisionOptions) {
    refuseSecond(model)
    this.model = model
    this.#collision = collision
    this._given = this.#asset = frozenAsset(model, asset)
    ;({
      parts: this.#parts,
      strengths: this._strengths,
      blends: this._blends,
      poses: this._poses,
    } = partsOf(this, this.#asset))
    this._tuning = new TuningControl(this.#asset, () => this._session?.invalidate())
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
    const left = this.#left,
      unsent = left !== null && left.wakes === this.#wakes && this._woken === 2
    // Set back to the mode no frame has written it out of, nothing else asked since, it asks
    // nothing: the module holds that mode still, and the same drive sent again would wake its
    // bodies asleep where they lie — it reads as it was.
    if (unsent && left.mode === mode) {
      this.#mode = mode
      this.#left = null
      this._asks = left.asks
      this._woken = left.woken
      return
    }
    const held = unsent
      ? left
      : { mode: this.#mode, asks: this._asks, woken: this._woken, wakes: 0 }
    this.#mode = mode
    this._asked()
    held.wakes = this.#wakes
    this.#left = held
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
    this._tuning.set(patch)
  }
  get collision() {
    return this.#collision
  }
  set collision(options: CollisionOptions) {
    if (options === this.#collision) return
    // Refused before it is kept: one that does not resolve leaves the one held.
    const { resolved, filter } = resolvedOf(options)
    this.#collision = options
    this.#resolved = resolved
    // The same filter as it held: nothing the module holds changes.
    if (filter === this.#filter) return
    this.#filter = filter
    this._collided()
  }
  /** What `collision` resolves to, resolved once (`resolveCollision`). */
  get _resolved() {
    return (this.#resolved ??= resolveCollision(this.#collision, 'ragdoll'))
  }
  get selfCollision() {
    return this.#selfCollision
  }
  set selfCollision(meet: boolean) {
    if (meet === this.#selfCollision) return
    this.#selfCollision = meet
    this._collided()
  }
  get partsApart() {
    const parts = this.#parts
    // A part torn off meets the body it left (`ragdollTear.cpp` meetTorn): apart from what tore
    // off with it alone.
    const apart = (one: PartControl, other: PartControl) => one.torn === other.torn
    // None meeting, every pair; else its make's, read once an asset (`apartOf`).
    if (!this.#selfCollision)
      return parts.flatMap((one, a) =>
        parts
          .slice(a + 1)
          .filter((other) => apart(one, other))
          .map((other) => [one, other] as const),
      )
    return (this.#apart ??= apartOf(this))
      .filter(([a, b]) => apart(parts[a], parts[b]))
      .map(([a, b]) => [parts[a], parts[b]] as const)
  }
  get struckBy() {
    return this.#struckBy
  }
  set struckBy(channels: readonly (CollisionChannel | number)[] | null) {
    // Each channel checked before the list is kept; a copy, frozen: the page's list is its own.
    const words = channels && channelMaskWords(channels)
    this.#struckBy = channels && Object.freeze(channels.slice())
    // The same channels as it held: nothing the module holds changes.
    const held = this._struckWords
    if (words?.[0] === held?.[0] && words?.[1] === held?.[1]) return
    this._struckWords = words
    this._collided()
  }
  /** What its parts collide with changed: compared and written at the next frame. */
  _collided() {
    this._collisions++
    this._session?.invalidate()
  }
  resetTuning() {
    this._tuning.forget(this.#asset)
  }
  resetReflexes() {
    this.#reflexes.reset()
  }
  resetDamping() {
    this.#damping.reset()
  }
  get measures() {
    return this._measures ?? measuresOf(this)
  }
  // Given back to the animation, it reads as the animation holds it at once — but what lasts for its
  // rig's life —: what its bodies told is kept, told no more, for a mode set back before a frame
  // sends `'animated'` (`frameMade` clears it then).
  get gripping() {
    return this.#mode !== 'animated' && this._gripping
  }
  get fallen() {
    return this.is('fallen')
  }
  get settled() {
    return this.is('settled')
  }
  get demoted() {
    return this._demoted
  }
  is(state: RagdollState) {
    // A recovery asked of a made ragdoll begins at its next frame: it is on its way already.
    const recovering = this._recovering || (!!this._session && !!this._recover)
    // Asked what may wake it, it is settled no more until the simulation answers.
    const kept = this.#mode === 'animated' ? this._status & LASTING : this._status
    const status = this._woken ? kept & ~SETTLED : kept
    return ragdollIs(status, this.#mode, state, recovering)
  }
  perform(id: RagdollBehaviourId, params?: RagdollPerformParams) {
    return performBehaviour(this, id, params)
  }
  show(
    id: RagdollBehaviourId,
    params?: RagdollPerformParams,
    stimulus?: RagdollStimulus,
  ): RagdollPartControl | undefined
  show(
    id: RagdollBehaviourId,
    params: RagdollPerformParams | undefined,
    stimulus: RagdollStimulus | undefined,
    world: RagdollStageWorld,
    options?: RagdollStageOptions,
  ): Promise<RagdollStaged>
  show(
    id: RagdollBehaviourId,
    params?: RagdollPerformParams,
    stimulus?: RagdollStimulus,
    world?: RagdollStageWorld,
    options?: RagdollStageOptions,
  ): RagdollPartControl | undefined | Promise<RagdollStaged> {
    if (!world) return showBehaviour(this, id, params, stimulus)
    // Staged first: its code a family of its own, fetched by the first staging.
    return families.ragdollStage
      .load()
      .then((stage) => stage.showStaged(this, id, params, stimulus, world, options))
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
  /** Queues a strike at `point` of `impulse` on the part of rank `part` — `null`, a push at its
   *  centre of mass, no blow —, written by the next frame of its made ragdoll after its drive
   *  (`writeStrikes`); returns that part. Not made, it keeps the last `STRIKES_UNMADE`. */
  _strike(
    part: number,
    point: readonly number[] | null,
    impulse: readonly number[],
    shot: Strike['shot'],
  ) {
    if (!this._session && this._strikes.length >= STRIKES_UNMADE) this._strikes.shift()
    this._strikes.push({ part, point, impulse, shot })
    this._woke()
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
    this._acts.act(name, options, this.#parts)
    // A rise asked is its get-up's own: ended and told as one it asks itself.
    if (name === 'rise') pageRise(this._getUp, options !== null)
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
  on(event: RagdollEvent, listener: (part: RagdollPartControl, by: Object3D | null) => void) {
    const heard = this.#events.get(event)
    if (!heard) throw new RangeError(`A ragdoll tells ${RAGDOLL_EVENTS.join(', ')}, not ${event}.`)
    const stop = heard.subscribe(listener)
    if (event !== 'struck') return stop
    // Its first listener asks the module for its blows (RAGDOLL_COLLISION's `struck`), its last
    // one gone asks it no more: a ragdoll none hears has none written.
    this._collided()
    return () => {
      stop()
      this._collided()
    }
  }
  /** Whether a page hears its blows (`on('struck')`): what its RAGDOLL_COLLISION asks. */
  get _tellsBlows() {
    return this.#events.get('struck')!.size > 0
  }
  /** The module told a blow its reflexes answered on its part of engine id `id`, struck by `by`
   *  (`EVENT.struck`): told to its listeners, but for a part its bodies no longer hold. */
  _struck(id: number, by: Object3D | null) {
    const part = this._partOf(id)
    if (part) this._emit('struck', part, by)
  }
  setAsset(asset: RagdollAsset) {
    this._given = this.#asset = frozenAsset(this.model, asset)
    // The strikes not yet written name the parts it had; its body is measured again.
    this._strikes.length = 0
    this._measures = null
    this.#apart = null
    this._tuning.reset(this.#asset)
    // Made again whole: nothing is torn or broken until its new bodies tell it.
    this.#unframeTorn()
    this._torn = this._broken = 0
    this._status &= ~(RAGDOLL_STATUS.torn | RAGDOLL_STATUS.broken)
    ;({
      parts: this.#parts,
      strengths: this._strengths,
      blends: this._blends,
      poses: this._poses,
    } = partsOf(this, this.#asset, this.#parts))
    this._remade()
  }
  /** Its joints' limits and soft limits as `asset` gives them, the rest of it its own
   *  (`perform('limits')`, `'softLimits'`): set in place on its made joints at the next frame
   *  (RAGDOLL_LIMITS) — its bodies and their motion, its grips and the strikes asked kept —, at its
   *  make while it is not made; the asset the page gave it kept (`_given`). */
  _limit(asset: RagdollAsset) {
    // Its bones those it is bound to already: the asset checked, no skeleton read again.
    refuseRagdollProblems(checkRagdollAsset(asset))
    this.#asset = frozenCopy(asset)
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
    this._woke()
  }
  /** What may wake its body was asked — its drive, an act, a reach, a strike —: sent at the next
   *  frame, and it is settled no more until the simulation answers (`_woken`). */
  _woke() {
    this.#wakes++
    this._woken = 2
    this._session?.invalidate()
  }
  /** A part's pose changed: written at the next frame (`writePoses`). */
  _posed() {
    this._poseChanges++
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
  /** The simulation told `status` (`_told`'s): each hand's grip that fell is marked opened on its
   *  reach — the module let go of it —, one that rose again opened no more (`ReachControl.opened`);
   *  but while its new bodies reach for the grip a remake held (`_regrip`), which they have not
   *  taken yet, none is. A status set on the page — given back to the animation, let go of for
   *  good — opens no grip: its grabs are asked anew as they stand. */
  _reported(status: number, broken: number, torn: number, heard: number) {
    if (!this._regrip) this._reach.opened(this._status & ~status, status & ~this._status)
    this._told(status, broken, torn, heard)
  }
  /** Its status is `status`: the events of the bits that rose are told, in the order a fall goes;
   *  settled once, asleep or at rest; a grip begun or the last one let go (`_regrip`). `broken`:
   *  its parts whose joint is broken, a bit a part; `torn`: its parts torn off, each one newly torn
   *  told by its part (`on('torn')`). What it was asked and written is answered (`_woken`) by a
   *  tick that had `heard` the page's waking message it went in (`PhysicsResults.heard`) — by
   *  default, told by the page itself, every one. */
  _told(status: number, broken = 0, torn = 0, heard = Infinity) {
    const was = this._status,
      rose = status & ~was,
      lost = torn & ~this._torn
    this._status = status
    this._broken = broken
    this._torn = torn
    if (this._woken === 1 && heard >= this._wokenAt) this._woken = 0
    for (let k = 0; k < 32 && lost >>> k; k++)
      if (bitAt(lost, k)) this._emit('torn', this.#parts[k])
    for (let i = 0; i < TOLD.length; i++) if (rose & TOLD[i][0]) this._emit(TOLD[i][1])
    if (status & SETTLED && !(was & SETTLED) && this.#mode !== 'animated') this._emit('settled')
    const grips = (status & RAGDOLL_STATUS.gripping) !== 0
    // Its new bodies grip, or reach for nothing: the grip a remake held is told as it stands.
    if (grips || !(status & RAGDOLL_STATUS.reaching)) this._regrip = false
    if (grips === this._gripping || this._regrip) return
    this._gripping = grips
    this._emit(grips ? 'grabbed' : 'released')
  }
  /** Its bodies let go of — to be made `again`, or for good —: for good, its status is none, its
   *  tears forgotten — a part torn off framed by none (`#unframeTorn`) — and a grip it had told let
   *  go; made again, what it was told holds until its new bodies tell
   *  otherwise — a bit is told again once it dropped —, a grip it had waiting for them. */
  _unmade(again: boolean) {
    this._regrip = again && this._gripping
    if (again) return
    this.#unframeTorn()
    this._told(0)
  }
  /** Its parts torn off framed by none, as it forgets its tears: made again whole, each one's new
   *  body hangs from its parent as the animation holds it, never joined across the gap its free
   *  limb lies at (`framesNow`). */
  #unframeTorn() {
    for (const part of this.#parts) if (part.torn) part._framed = false
  }
  /** Tells `event` — a part torn off, its `part`; a blow, its `part` and what struck it, `by`. */
  _emit(event: RagdollEvent, part?: RagdollPartControl, by: Object3D | null = null) {
    this.#events.get(event)!.emit(part!, by)
  }
}
