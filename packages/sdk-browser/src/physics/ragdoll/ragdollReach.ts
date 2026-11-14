/**
 * What a ragdoll's head and hands are asked to reach and hold (`Ragdoll.lookAt`, `aim`, `grab`,
 * `release`, `weapon`): kept on the ragdoll — each hand its own aim, grip and weapon —, each change
 * marked, and written to the module (`ragdollLayout.ts` RAGDOLL_TARGET, RAGDOLL_WEAPON) by the next
 * frame of its made ragdoll, after its drive, two hands asked one same thing in one write; made —
 * again too —, all it holds is written anew but a grip the simulation opened and has not closed
 * again. An object a weapon or a grab names is told by its body's engine id: until that body is
 * simulated, what names it waits, and it is written again when its body is made again. A grab's
 * point on an object is kept and written in the object's frame, its body's (`RAGDOLL_HAND.local`):
 * the module carries it with the body's newest pose, and a point less than `KEPT` from it there is
 * the one kept, as a page naming each frame where the object carries it rounds it. A call asking
 * what is held already changes nothing — but for a grip the simulation told opened (its hand's bit
 * of RAGDOLL_STATUS fell: let go, pulled past its strength), which a call asking it again writes
 * anew —, and a look, an aim or a grab makes nothing: a page calls them each frame.
 */
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { sameRange } from '../../../../math/src/matrix/matrixElements.ts'
import { lengthVector3, normalizeVector3 } from '../../../../math/src/vector/vector.ts'
import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { JointEnd } from '../../../../sdk-core/src/physics/joint/joint.ts'
import {
  writeRagdollTarget,
  writeRagdollWeapon,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import {
  RAGDOLL_HAND,
  RAGDOLL_STATUS,
  RAGDOLL_TARGET,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { boundedGrip, RAGDOLL_GRIP } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { endPoseOf } from '../joints/jointFrames.ts'
import { finiteXyz, refuseNotFinite } from './ragdollStrikes.ts'
import type { RagdollGrabOptions, RagdollWeapon } from './ragdollTypes.ts'

/** What changed since a frame wrote it: the look, the aims, the grabs, each hand's weapon. */
const LOOK = 1,
  AIM = 2,
  GRAB = 4,
  WEAPON = [8, 16] as const
/** Each hand's bit, the left one's first; both; the bit that sets a target. */
const HANDS = [RAGDOLL_HAND.left, RAGDOLL_HAND.right] as const
const BOTH = RAGDOLL_HAND.left | RAGDOLL_HAND.right
const ON = RAGDOLL_HAND.on
/** Each hand's grip in a ragdoll's status, the left one's first. */
const GRIPS = [RAGDOLL_STATUS.leftGripping, RAGDOLL_STATUS.rightGripping] as const
/** The bit that names a grab's point in its body's frame. */
const LOCAL = RAGDOLL_HAND.local
/** A bare hand's line: what RAGDOLL_WEAPON names when a hand holds nothing. */
const BARE = { muzzle: [0, 0, 0], direction: [0, 0, 1] } as const
/** The point a let-go names: none the module reads. */
const NOWHERE: readonly number[] = [0, 0, 0]
/** A grab's options when none are given. */
const NO_OPTIONS: RagdollGrabOptions = {}

/** The hands of `side` — the left (-1), the right (1), both (0) —; a `RangeError` naming `what`
 *  for another. */
function handsOf(side: number, what: string) {
  if (side === -1) return RAGDOLL_HAND.left
  if (side === 1) return RAGDOLL_HAND.right
  if (side === 0) return BOTH
  throw new RangeError(`A ragdoll's ${what} is on side -1, 0 or 1, not ${side}.`)
}

/** Whether `a` and `b` hold the same three numbers. */
const same = (a: ArrayLike<number>, b: ArrayLike<number>) => sameRange(a, b, 3)
/** How far, metres, a grip's point may move in its object's frame and still be the one it grips:
 *  what a page naming each frame where the object carries the point rounds it by. */
const KEPT = 1e-6
/** Whether `a` and `b` lie less than `KEPT` apart. */
function near(a: ArrayLike<number>, b: ArrayLike<number>) {
  const x = a[0] - b[0],
    y = a[1] - b[1],
    z = a[2] - b[2]
  return x * x + y * y + z * z < KEPT * KEPT
}
/** Whether `a` holds `point`'s three numbers. */
const holds = (a: ArrayLike<number>, { x, y, z }: XYZLike) => a[0] === x && a[1] === y && a[2] === z
/** `point`'s three numbers into `out`; `out`. */
function put(out: Float64Array, { x, y, z }: XYZLike) {
  out[0] = x
  out[1] = y
  out[2] = z
  return out
}

/** The point a grab asks: in the world, then in its object's frame. */
const asked = new Float64Array(3)
/** `at`, a point of the world, into `object`'s frame in place — a node's, or another ragdoll's
 *  part's —, its scale left out: turned about the object's place by the conjugate of its turn,
 *  `rotateByQuaternion`'s arithmetic written out so that no number leaves the call. */
export function toLocal(object: JointEnd, at: Float64Array) {
  const { position: p, quaternion: q } = endPoseOf(object)
  const x = at[0] - p[0],
    y = at[1] - p[1],
    z = at[2] - p[2]
  const tx = 2 * (q[2] * y - q[1] * z),
    ty = 2 * (q[0] * z - q[2] * x),
    tz = 2 * (q[1] * x - q[0] * y)
  at[0] = x + q[3] * tx - q[1] * tz + q[2] * ty
  at[1] = y + q[3] * ty - q[2] * tx + q[0] * tz
  at[2] = z + q[3] * tz - q[0] * ty + q[1] * tx
}

/** A weapon as a hand holds it: its object, and in its frame its muzzle, its line's unit way and
 *  where the other hand holds it (`null`: nowhere). */
interface Held {
  readonly object: Object3D
  readonly muzzle: readonly number[]
  readonly direction: readonly number[]
  readonly support: readonly number[] | null
}

/** `weapon` checked: its object given, its numbers finite, its line's way not of length 0. */
function heldOf({ object, muzzle, direction, support }: RagdollWeapon): Held {
  if (!object) throw new RangeError("A ragdoll's weapon is an object of the simulation.")
  const way = direction ? finiteXyz("weapon's direction", direction) : [0, 0, 1]
  if (!lengthVector3(way)) throw new RangeError("A ragdoll's weapon points no way.")
  normalizeVector3(way)
  return {
    object,
    muzzle: muzzle ? finiteXyz("weapon's muzzle", muzzle) : [0, 0, 0],
    direction: way,
    support: support ? finiteXyz("weapon's support", support) : null,
  }
}

/** Whether two weapons are one: the same object, line and support. */
function sameHeld(a: Held | null, b: Held | null) {
  if (!a || !b) return a === b
  const supported = a.support && b.support ? same(a.support, b.support) : a.support === b.support
  const line = same(a.muzzle, b.muzzle) && same(a.direction, b.direction)
  return a.object === b.object && line && supported
}

/** What one made ragdoll last wrote of its reach: the hands it asked to aim and to grab, and the
 *  body each hand's grab and weapon names (`NO_INDEX`: none, as a ragdoll is made). */
export const createReachSent = () => ({
  aim: 0,
  grab: 0,
  grips: [NO_INDEX, NO_INDEX],
  weapons: [NO_INDEX, NO_INDEX],
})
/** What one made ragdoll last wrote of its reach (`createReachSent`). */
export type ReachSent = ReturnType<typeof createReachSent>

/** The engine id of an object's body: -1 while it is not simulated. */
type IdOf = (node: Object3D) => number

/** Where a hand's grab reaches: the body the point is on (none: the world), the point in its
 *  frame, and the grip's strength and pull. */
interface Grip {
  object: Object3D | null
  readonly at: Float64Array
  strength: number
  pull: number
}
const createGrip = (): Grip => ({ object: null, at: new Float64Array(3), strength: 0, pull: 0 })
/** Whether two grips are one: one point on one body, as strong, pulling as much. */
const sameGrip = (a: Grip, b: Grip) =>
  a.object === b.object && same(a.at, b.at) && a.strength === b.strength && a.pull === b.pull

/** What a target write names — its kind, hands and body —, filled in place: a write makes
 *  nothing. */
const named = { kind: 0, hands: 0, body: NO_INDEX }
/** Writes ragdoll `id`'s target of `kind` for `hands` on the body `body` (`NO_INDEX`: the
 *  world's), at `at`, a grip's `strength` and `pull`. */
function writeTarget(
  writer: CommandWriter,
  id: number,
  kind: number,
  hands: number,
  body: number,
  at: ArrayLike<number>,
  strength = 0,
  pull = 0,
) {
  named.kind = kind
  named.hands = hands
  named.body = body
  writeRagdollTarget(writer, id, named, at, strength, pull)
}

/** The reach of one ragdoll, `asked` told of each change. */
export class ReachControl {
  #changed = 0
  #looking = false
  readonly #look = new Float64Array(3)
  /** The hands that aim, those a call named since it was written, and each hand's point. */
  #aims = 0
  #aimsNamed = 0
  readonly #aimAt = [new Float64Array(3), new Float64Array(3)] as const
  /** The hands that grab, those named since — or whose object's body was made again —, those whose
   *  grip the simulation told opened since it was written (`opened`), and each hand's grip. */
  #grabs = 0
  #grabsNamed = 0
  #opened = 0
  readonly #grips = [createGrip(), createGrip()] as const
  readonly #weapons: (Held | null)[] = [null, null]
  readonly #asked: () => void
  constructor(asked: () => void) {
    this.#asked = asked
  }
  /** Whether a hand is asked to grab. */
  get grabbing() {
    return this.#grabs !== 0
  }
  #mark(change: number) {
    this.#changed |= change
    this.#asked()
  }
  lookAt(point: XYZLike | null) {
    if (!point) {
      if (!this.#looking) return
      this.#looking = false
      return this.#mark(LOOK)
    }
    refuseNotFinite('look point', point)
    if (this.#looking && holds(this.#look, point)) return
    this.#looking = true
    put(this.#look, point)
    this.#mark(LOOK)
  }
  aim(point: XYZLike | null, side: -1 | 0 | 1 = 0) {
    const hands = handsOf(side, 'aim')
    if (!point) {
      if (!(this.#aims & hands)) return
      this.#aims &= ~hands
      this.#aimsNamed &= ~hands
      return this.#mark(AIM)
    }
    refuseNotFinite('aim point', point)
    let moved = 0
    for (let s = 0; s < 2; s++) {
      const bit = HANDS[s]
      if (!(hands & bit) || ((this.#aims & bit) !== 0 && holds(this.#aimAt[s], point))) continue
      put(this.#aimAt[s], point)
      moved |= bit
    }
    if (!moved) return
    this.#aims |= moved
    this.#aimsNamed |= moved
    this.#mark(AIM)
  }
  grab(point: XYZLike, options: RagdollGrabOptions = NO_OPTIONS) {
    refuseNotFinite('grab point', point)
    const at = put(asked, point)
    const hands = handsOf(options.hands ?? 0, 'grab')
    const strength = boundedGrip('strength', options.strength ?? RAGDOLL_GRIP.strength.default)
    const pull = boundedGrip('pull', options.pull ?? RAGDOLL_GRIP.pull.default)
    const object = options.object ?? null
    if (object) toLocal(object, at)
    let moved = 0
    for (let s = 0; s < 2; s++)
      if ((hands & HANDS[s]) !== 0 && this.#grip(s, object, at, strength, pull)) moved |= HANDS[s]
    if (!moved) return
    this.#grabs |= moved
    this.#grabsNamed |= moved
    this.#mark(GRAB)
  }
  /** Hand `s` asked to grip `at` on `object` (`null`: the world) as strong and pulling as
   *  `strength` and `pull` say; whether that changed what it grips — a grip opened since it was
   *  written did. On an object, a point less than `KEPT` from its grip's is its grip's. */
  #grip(s: number, object: Object3D | null, at: Float64Array, strength: number, pull: number) {
    const grip = this.#grips[s],
      hand = HANDS[s]
    const point = object ? near(grip.at, at) : same(grip.at, at)
    const kept = grip.object === object && point && grip.strength === strength
    if ((this.#grabs & ~this.#opened & hand) !== 0 && kept && grip.pull === pull) return false
    this.#opened &= ~hand
    grip.object = object
    grip.at.set(at)
    grip.strength = strength
    grip.pull = pull
    return true
  }
  release(side: -1 | 0 | 1 = 0) {
    const hands = handsOf(side, 'release')
    if (!(this.#grabs & hands)) return
    this.#grabs &= ~hands
    this.#grabsNamed &= ~hands
    // A hand let go holds its object no more.
    for (let s = 0; s < 2; s++) if (hands & HANDS[s]) this.#grips[s].object = null
    this.#mark(GRAB)
  }
  weapon(side: -1 | 1, weapon: RagdollWeapon | null) {
    if (side !== -1 && side !== 1)
      throw new RangeError(`A ragdoll's weapon is in hand -1 or 1, not ${side}.`)
    const s = side < 0 ? 0 : 1,
      held = weapon && heldOf(weapon)
    // Asked what it holds already: nothing to write.
    if (sameHeld(held, this.#weapons[s])) return
    this.#weapons[s] = held
    this.#mark(WEAPON[s])
  }
  /** Its ragdoll is made — again too —: all it holds is written anew by the next frame, but for a
   *  grip the simulation opened and has not closed again (`opened`), which only a grab asking it
   *  again writes. */
  remade() {
    const looks = this.#looking ? LOOK : 0,
      aims = this.#aims ? AIM : 0,
      grabs = this.#grabs ? GRAB : 0
    const weapons = (this.#weapons[0] ? WEAPON[0] : 0) | (this.#weapons[1] ? WEAPON[1] : 0)
    this.#changed = looks | aims | grabs | weapons
    this.#aimsNamed = this.#aims
    this.#grabsNamed = this.#grabs & ~this.#opened
  }
  /** The simulation told the grips whose bits of `RAGDOLL_STATUS` are in `fell` opened — let go,
   *  pulled past their strength —: a grab asking one again is written anew; and those in `rose`
   *  closed again — a hand whose grip parted, or a teleport opened, reaches on and grips by
   *  itself —: opened no more. */
  opened(fell: number, rose: number) {
    for (let s = 0; s < 2; s++)
      if (fell & GRIPS[s]) this.#opened |= HANDS[s]
      else if (rose & GRIPS[s]) this.#opened &= ~HANDS[s]
  }
  /** Writes what changed for the made ragdoll `id`, which last wrote `sent`, an object named by its
   *  body's engine id (`idOf`). */
  write(writer: CommandWriter, id: number, sent: ReachSent, idOf: IdOf) {
    const changed = this.#changed
    if (changed & LOOK) {
      writeTarget(writer, id, RAGDOLL_TARGET.look, this.#looking ? ON : 0, NO_INDEX, this.#look)
      this.#changed &= ~LOOK
    }
    if (changed & AIM) this.#writeAim(writer, id, sent)
    if (changed & GRAB || this.#grabs) this.#writeGrab(writer, id, sent, idOf)
    for (let s = 0; s < 2; s++)
      if (this.#weapons[s] || changed & WEAPON[s]) this.#writeWeapon(s, writer, id, sent, idOf)
  }
  /** The hands that stopped aiming let go; those named since aim at their points — both in one
   *  write when they aim at one point. */
  #writeAim(writer: CommandWriter, id: number, sent: ReachSent) {
    const off = sent.aim & ~this.#aims,
      on = this.#aimsNamed & this.#aims,
      kind = RAGDOLL_TARGET.aim
    if (off) writeTarget(writer, id, kind, off, NO_INDEX, NOWHERE)
    const both = on === BOTH && same(this.#aimAt[0], this.#aimAt[1])
    for (let s = 0; s < 2; s++) {
      const hands = both ? BOTH : HANDS[s]
      if ((on & HANDS[s]) === 0 || (both && s > 0)) continue
      writeTarget(writer, id, kind, hands | ON, NO_INDEX, this.#aimAt[s])
    }
    sent.aim = this.#aims
    this.#aimsNamed = 0
    this.#changed &= ~AIM
  }
  /** The hands released let go; those named since, or whose object's body was made again, reach
   *  for their grips — both in one write when they take one grip —, each once its object's body
   *  is simulated. */
  #writeGrab(writer: CommandWriter, id: number, sent: ReachSent, idOf: IdOf) {
    const off = sent.grab & ~this.#grabs
    if (off) writeTarget(writer, id, RAGDOLL_TARGET.grab, off, NO_INDEX, NOWHERE)
    sent.grab &= ~off
    this.#grabsNamed |= this.#remadeGrips(sent, idOf)
    const on = this.#grabsNamed & this.#grabs,
      both = on === BOTH && sameGrip(this.#grips[0], this.#grips[1])
    for (let s = 0; s < 2; s++) {
      const hands = both ? BOTH : HANDS[s]
      if ((on & HANDS[s]) === 0 || (both && s > 0)) continue
      const body = this.#writeGrip(writer, id, s, hands, idOf)
      if (body === -1) continue
      sent.grab |= hands
      sent.grips[s] = body
      if (both) sent.grips[1] = body
      this.#grabsNamed &= ~hands
    }
    if (!this.#grabsNamed) this.#changed &= ~GRAB
  }
  /** The hands written gripping an object whose body is no longer the one written: made again, or
   *  gone. */
  #remadeGrips(sent: ReachSent, idOf: IdOf) {
    let remade = 0
    for (let s = 0; s < 2; s++) {
      const { object } = this.#grips[s]
      if ((sent.grab & HANDS[s]) !== 0 && object && idOf(object) !== sent.grips[s])
        remade |= HANDS[s]
    }
    return remade
  }
  /** Hand `s`'s grip written for `hands` once its object's body is simulated: that body's engine
   *  id (`NO_INDEX`: the world), or -1 while it waits. */
  #writeGrip(writer: CommandWriter, id: number, s: number, hands: number, idOf: IdOf) {
    const { object, at, strength, pull } = this.#grips[s]
    const body = object ? idOf(object) : NO_INDEX
    if (body === -1) return body
    // On an object, its point in the object's frame: the module carries it with its body's pose.
    const flags = object ? ON | LOCAL : ON
    writeTarget(writer, id, RAGDOLL_TARGET.grab, hands | flags, body, at, strength, pull)
    return body
  }
  /** Hand `s`'s weapon, when it changed or its object's body did: its body's engine id and line
   *  (none: the bare hand's) — once that body is simulated. */
  #writeWeapon(s: number, writer: CommandWriter, id: number, sent: ReachSent, idOf: IdOf) {
    const held = this.#weapons[s]
    const body = held ? idOf(held.object) : NO_INDEX
    if (body === -1) return
    // Held as it was written, or a bare hand the module holds bare: nothing to write.
    const changed = (this.#changed & WEAPON[s]) !== 0 && !!held
    this.#changed &= ~WEAPON[s]
    if (body === sent.weapons[s] && !changed) return
    writeRagdollWeapon(writer, id, { side: s, body }, held ?? BARE, held?.support ?? null)
    sent.weapons[s] = body
  }
}
