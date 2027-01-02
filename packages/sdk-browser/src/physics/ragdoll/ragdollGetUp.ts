/**
 * THE GET-UP (`Ragdoll.reflexes.getUp`), the page's reflex beside the module's
 * (`ragdollReflexes.h` in `packages/physics-jolt-wasm/drivers/jolt/ragdoll/`, law 5): an
 * `'active'` ragdoll the module told at rest after a fall of its own waits `1 - getUp` of its
 * tuning's `getUp.wait`, then rises —
 * by the get-up clip of the side it lies on (`getUpClips`), else by its own muscles; its world's
 * animation module off, its world plays no clip, and it rises as with none.
 * With a clip, its model is turned about up and moved across it so that its animation's pelvis —
 * the clip posed at its first frame — lies where its body's lies, turned by the yaw between them,
 * and set on the ground it lies on — its body's lowest point: fallen off a ledge, it rises where it
 * landed, not toward a model left up there —; its pose is drawn from its bodies there, kept, and
 * blended over its tuning's `getUp.blend` into the animation as `recover` blends it. The clip
 * plays as a get-up montage, over the model's own animation, and blends out into it at its end.
 * Its bodies are set on that blend (`blendTargets`): from where they lay into the clip at the
 * blend's eased pace, never carried there in one step — a body thrown half a metre in a step throws
 * what lies on it or against it. Its model's height is one height, the ground it lay on — its
 * body's lowest point, sunk into it by up to the world's penetration slop as a body at rest is —;
 * the clip was made on a floor of its own, the plane through its model's origin, which each pose it
 * sends carries (RAGDOLL_POSE's `ground`, `ragdollMade.ts` clipGround). A fitted capsule is fatter
 * than the body the clip was made for: where the clip plants a hand or kneels, it reaches under
 * that floor, where the clip's author put it. A mat's raised top beside the floor, and the depth its model was
 * set under the ground, the world's ground asks over that floor. So each step its bodies are that
 * pose raised as one by the module by what the world's ground asks over its clip's floor — a part
 * held on or under it, the world's ground's height over it; a part over it, what lies under it —,
 * let down again no faster than they would fall (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`), and
 * it is drawn from them through its blend and its clip (`Made.grounded`): what is drawn is what the
 * physics holds — on flat ground with its model on it, the clip as its author made it.
 * Once the blend is done and the clip has played, it is `'active'` again and tells `'gotUp'`.
 * With none, a body with two arms is asked `act('rise')` — up by its own muscles against the ground,
 * where it lies (`ragdollActs.h` law 14), no blend —; once the module tells it on its feet it is let
 * go of, its model is set where it stands, facing as it does, and it tells `'gotUp'`; lain back too
 * weak — at rest again after it had left its rest —, it is let go of too, lies at rest — asleep, if
 * nothing stirs it — and tries again after `getUp.wait`, `getUp.retry` times longer for each try
 * lain back in a row past the first; stirred out of its rest meanwhile, from its plain wait. A rise
 * its page asks (`act('rise')`) is the get-up's own, ended and told as one it asked itself — asked
 * of a body on its feet, it lasts until the body has been down and is up again. A body with no two
 * arms to push on rises by the blend into its animation, as with a clip. Nothing per frame
 * allocates.
 */
import {
  conjugateQuaternion,
  multiplyQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { smoothstep } from '../../../../math/src/scalar/reals.ts'
import { length2 } from '../../../../math/src/vector/vector.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  Mixer,
  playingOn,
  type Action,
  type Clip,
} from '../../../../sdk-core/src/world/animation/engine.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import type { Made } from './ragdollMade.ts'
import { bitAt } from './ragdollParts.ts'

/** A ragdoll's get-up: the seconds it has rested — rising by its own muscles, those it has lain
 *  since asked, no answer yet —, the mixer and the action of the clip it rises by, whether it
 *  rises, whether by its own muscles (`act('rise')`), whether it has been down (fallen) since that
 *  rise was asked, whether the module has told it out of its rest since, how many of its rises by
 *  its own muscles in a row lay back, and the seconds its blend had left at its last frame and in
 *  all. Its ragdoll's, kept over its remakes: a rise goes on on its new bodies, its blend with it
 *  (`blendOn`). */
export function createGetUp() {
  return {
    rested: 0,
    mixer: null as Mixer | null,
    action: null as Action | null,
    rising: false,
    unaided: false,
    down: false,
    stirred: false,
    failed: 0,
    blend: { left: 0, total: 0 },
  }
}

/** A rise by its own muscles its page asked of `getUp`'s ragdoll (`act('rise')`, `asked`) is the
 *  get-up's own: it lasts until the body has been down and is up again — asked of a body on its
 *  feet, it waits for it to fall —, then is let go of, its model set where it stands and `'gotUp'`
 *  told, as one it asked itself (`risenUnaided`); let go of by its page (`asked` false), the get-up
 *  lets go of it too. A rise going on — its own, or a blend — goes on. */
export function pageRise(getUp: ReturnType<typeof createGetUp>, asked: boolean) {
  if (asked && !getUp.rising) {
    getUp.rising = getUp.unaided = true
    getUp.rested = 0
    getUp.stirred = getUp.down = false
  } else if (!asked && getUp.unaided) getUp.rising = getUp.unaided = false
}

/** Whether `made`'s ragdoll rises by a blend into its clip or its animation (`rise`), `'animated'`
 *  meanwhile: its bodies set on that blend (`blendTargets`) — from the moment its page asks a
 *  recovery or sets a mode (`_recover`), which end it at its next frame (`risen`), no more. One
 *  rising by its own muscles is simulated: its contacts hold it. */
export function blendsUp(made: Made) {
  const { _getUp: getUp, _recover: asked } = made.ragdoll
  return getUp.rising && !getUp.unaided && asked === null
}

/** Scratch: the yaw, a turn, the parent's turn and its inverse, a vector. */
const yaw = new Float64Array(4),
  turn = new Float64Array(4),
  parentTurn = new Float64Array(4),
  inverse = new Float64Array(4),
  out = new Float64Array(3)

/** `clip`, `made`'s ragdoll's get-up clip for the side it lies on, posed at its first frame and
 *  played once: over the model's own animation — on the mixer
 *  playing on the model —, whole at once, blended out into it at its end. Nothing animating the
 *  model, on a mixer of its own, its last frame kept. */
function startClip(made: Made, clip: Clip) {
  const { ragdoll } = made,
    getUp = ragdoll._getUp
  const own = playingOn(ragdoll.model, getUp.mixer)
  if (own) return own.playMontage(clip, { blendIn: 0 }).seek(0)
  getUp.mixer ??= new Mixer(ragdoll.model)
  return getUp.mixer.playMontage(clip, { blendIn: 0, blendOut: 0 }).seek(0)
}

/** The height of the lowest point of `made`'s body now, along up, its capsules at its root's
 *  scale: the ground it lies on — a part torn off the body's no more, wherever it went (the root
 *  never is). */
function groundOf(made: Made) {
  const { pose, ragdoll } = made,
    { parts } = ragdoll.asset,
    { _torn: torn, _scale: scale } = ragdoll
  let low = Infinity
  for (let k = 0; k < parts.length; k++) {
    if (bitAt(torn, k)) continue
    const { p, q } = pose.part(k, true),
      { center, rotation, halfHeight, radius } = parts[k]
    rotateByQuaternion(out, q, center[0] * scale, center[1] * scale, center[2] * scale)
    const centre = p[1] + out[1]
    // Its capsule's line: up as its own turn stands it in its body's frame, then in the world.
    rotateByQuaternion(out, rotation, 0, 1, 0)
    rotateByQuaternion(out, q, out[0], out[1], out[2])
    low = Math.min(low, centre - Math.abs(out[1]) * halfHeight * scale - radius * scale)
  }
  return low
}

/** Turns `made`'s model about up and moves it, in its parent's frame, so that its animation's
 *  pelvis (the root part) lies over its body's — by the twist about up of the turn between them;
 *  a half turn about a level axis has none, and turns it by none —, and the model stands on the
 *  ground its body lies on (`groundOf`). */
function placeModel(made: Made) {
  const { pose, ragdoll } = made,
    { model } = ragdoll
  const body = pose.part(0, true),
    clip = pose.part(0, false)
  multiplyQuaternion(turn, body.q, conjugateQuaternion(inverse, clip.q))
  const norm = length2(turn[1], turn[3])
  if (norm > 0) yaw.set([0, turn[1] / norm, 0, turn[3] / norm])
  else yaw.set([0, 0, 0, 1])
  const [ox, oy, oz] = worldPoseOf(model).position
  const my = groundOf(made) - oy
  rotateByQuaternion(out, yaw, clip.p[0] - ox, clip.p[1] - oy, clip.p[2] - oz)
  moveModel(model, yaw, body.p[0] - ox - out[0], my, body.p[2] - oz - out[2])
}

/** Turns `model` by `by` about its origin and moves it by `mx, my, mz`, both in the world, through
 *  its parent's frame: a page's own placing of its model — the get-up's, a showing's staging
 *  (`ragdollStage.ts`). */
export function moveModel(
  model: Object3D,
  by: ArrayLike<number>,
  mx: number,
  my: number,
  mz: number,
) {
  let scale = { x: 1, y: 1, z: 1 }
  parentTurn.set([0, 0, 0, 1])
  if (model.parent) {
    const parent = worldPoseOf(model.parent)
    parentTurn.set(parent.quaternion)
    scale = parent.scale
  }
  // A turn in the world is P⁻¹·by·P on the local turn; a move, P⁻¹·move over the scale.
  conjugateQuaternion(inverse, parentTurn)
  multiplyQuaternion(turn, by, parentTurn)
  multiplyQuaternion(turn, inverse, turn)
  multiplyQuaternion(turn, turn, model.quaternion.elements)
  rotateByQuaternion(out, inverse, mx, my, mz)
  const { x, y, z } = model.position
  model.position.set(x + out[0] / scale.x, y + out[1] / scale.y, z + out[2] / scale.z)
  model.quaternion.set(turn[0], turn[1], turn[2], turn[3])
}

/** The roles of an arm's parts: one of them torn off, the arm is none (`ragdollTear.cpp`). */
const ARM_ROLES: ReadonlySet<string> = new Set(['upperArm', 'lowerArm', 'hand'])

/** Whether `ragdoll` has the two arms a rise by its own muscles pushes on — each down to its forearm,
 *  no part of it torn off (`ragdollActs.h` law 14) —; its two legs it has, or it never gets up
 *  (`RAGDOLL_STATUS.passive`). An arm lost, it rises by the blend. */
function armed(ragdoll: Made['ragdoll']) {
  const { parts } = ragdoll
  return ([-1, 1] as const).every((side) => {
    const has = (role: string) => parts.some((part) => part.role === role && part.side === side)
    const torn = parts.some((part) => part.side === side && part.torn && ARM_ROLES.has(part.role))
    return has('upperArm') && has('lowerArm') && !torn
  })
}

/** Whether `made`'s world advances its mixers (its animation module runs): true for a ragdoll no
 *  session links yet, as before modules. */
const animates = (made: Made) => made.link?.animates() ?? true

/** `made`'s ragdoll rises: with no clip for the side it lies on — or one its world does not play,
 *  its animation module off (`animates`) — and two arms, asked to by its own
 *  muscles (`act('rise')`); else its model placed onto its body, its pose taken there, the pose
 *  drawn from its bodies as they lie — what its blend and they start from —, then
 *  recovered (`recover`, begun by this frame) into the clip, or into its animation with none — the
 *  frame's own read then sees no move. */
function rise(made: Made) {
  const { ragdoll, pose } = made,
    getUp = ragdoll._getUp
  getUp.rested = 0
  getUp.rising = true
  const faceDown = (ragdoll._status & RAGDOLL_STATUS.faceDown) !== 0
  // A clip its world does not advance (its animation module off) would hold it for ever: none.
  const clips = animates(made) ? ragdoll.getUpClips : null
  const clip = faceDown ? clips?.faceDown : clips?.faceUp
  getUp.unaided = !clip && armed(ragdoll)
  if (getUp.unaided) {
    // Its own rise starts where it lies at rest: down already.
    getUp.stirred = false
    getUp.down = true
    ragdoll.act('rise')
    return
  }
  getUp.action = clip ? startClip(made, clip) : null
  getUp.blend.left = getUp.blend.total = ragdoll.tuning.getUp.blend
  pose.read()
  placeModel(made)
  pose.read()
  made.weights.fill(1)
  pose.draw(made.weights, false)
  ragdoll.recover(ragdoll.tuning.getUp.blend)
}

/** `made`, made again while its ragdoll's get-up blended (`setAsset`, or its module lost it), its
 *  new made holding no recovery: it blends on from where its new bodies stand — made where its last
 *  frame drew the ones they replace (`framesNow`), on the targets the frame before it set, `left`
 *  of the blend's `total` seconds from its end as that last frame kept them (`blend`) —, its pose
 *  drawn from them and kept, as `rise` starts it; and its ease (`smoothstep` of its time left) goes
 *  on from there, never begun again from rest (`recoveryShare`): its bodies keep the ease's pace on
 *  its way — the clip's own motion counting the less for the clip's pose its kept one holds —, the
 *  frame behind the old ones its page drew them at. */
function blendOn(made: Made) {
  const { pose } = made,
    { left, total } = made.ragdoll._getUp.blend
  pose.read()
  made.weights.fill(1)
  pose.draw(made.weights, false)
  pose.snap(made.ragdoll._torn)
  made.drew = true
  made.recovery.left = left
  made.recovery.total = total
  made.recovery.snapped = smoothstep(left / total)
}

/** `made`'s ragdoll rising by its own muscles: up once the module tells it on its feet after it has
 *  been down (`RAGDOLL_STATUS.fallen`) — asked on its feet, nothing of its rise is read till it
 *  falls —, its model set where it stands, facing as it does (`placeModel`) — its animation goes on
 *  from there, never turning it back to where it fell from —, `'gotUp'` told; lain back too weak — at
 *  rest again once out of it —, or never out of it over `tuning.getUp.wait` — a rise the module
 *  does not take up —, it waits its rest anew, one more try lain back (`waitOf`); let go of when the
 *  page set a mode, asked a recovery or the level of detail let it go meanwhile. Its rise is let go
 *  of whichever ends it. */
function risenUnaided(made: Made, asked: boolean, seconds: number) {
  const { ragdoll } = made,
    getUp = ragdoll._getUp
  const stopped = asked || ragdoll.mode !== 'active' || made.demoted
  getUp.down ||= (ragdoll._status & RAGDOLL_STATUS.fallen) !== 0
  if (!getUp.down && !stopped) return
  const lies = (ragdoll._status & RAGDOLL_STATUS.rested) !== 0
  getUp.stirred ||= !lies
  if (!getUp.stirred) getUp.rested += seconds
  const lain = lies && (getUp.stirred || getUp.rested > ragdoll.tuning.getUp.wait)
  const up = ragdoll.is('standing')
  if (!up && !stopped && !lain) return
  getUp.rising = getUp.unaided = false
  getUp.rested = 0
  if (up) getUp.failed = 0
  else if (!stopped) getUp.failed++
  ragdoll.act('rise', null)
  if (!up || stopped) return
  // Placed by its animation as it is now; the frame's own read sees its model moved, and sends it.
  made.pose.read()
  placeModel(made)
  ragdoll._emit('gotUp')
}

/** `made`'s ragdoll rising: by its own muscles (`risenUnaided`); else up once its blend is done and
 *  its clip played — or, its world's animation switched off meanwhile, its clip let go of where
 *  it stands, the model's own animation holding again —, `'active'` again; let go of when the page
 *  set a mode or asked a recovery meanwhile (`_recover`). Made again while it blends, it blends on
 *  (`blendOn`). */
function risen(made: Made, seconds: number) {
  const { ragdoll } = made,
    getUp = ragdoll._getUp
  const asked = ragdoll._recover !== null
  if (getUp.unaided) return risenUnaided(made, asked, seconds)
  if (!asked && made.recovery.total === 0 && getUp.blend.left > 0) blendOn(made)
  getUp.blend.left = made.recovery.left
  const plays = getUp.action?.playingNow === true
  if (!asked && (made.recovery.left > 0 || (plays && animates(made)))) return
  getUp.rising = false
  if (asked || plays) getUp.action?.stop()
  if (asked) return
  getUp.action = null
  ragdoll.mode = 'active'
  ragdoll._emit('gotUp')
}

/** How long `ragdoll` rests before it rises, seconds: `1 - getUp` of its `getUp.wait`; after
 *  `failed` rises by its own muscles lain back in a row, that wait `getUp.retry` times longer for
 *  each past the first — a body too weak to rise tries less and less often, at rest meanwhile. */
function waitOf(ragdoll: Made['ragdoll']) {
  const { failed } = ragdoll._getUp,
    { wait, retry } = ragdoll.tuning.getUp
  return wait * (failed > 0 ? retry ** (failed - 1) : 1 - ragdoll.reflexes.getUp)
}

/** Whether nothing gets `ragdoll` up from its rest: its get-up off, an act that keeps it down held
 *  (a curl, a knock-out) — it waits for it to be let go of —, or a body with nothing to stand on,
 *  which never gets up (`RAGDOLL_STATUS.passive`). */
export const keptDown = (ragdoll: Made['ragdoll']) =>
  ragdoll.reflexes.getUp <= 0 ||
  ragdoll._acts.down ||
  (ragdoll._status & RAGDOLL_STATUS.passive) !== 0

/** `made`'s get-up this frame, `seconds` on: the rest it waits, its rise, its end; whether it waits
 *  or rises. A body on its feet reads its rest alone. */
export function getUpFrame(made: Made, seconds: number) {
  const { ragdoll } = made,
    getUp = ragdoll._getUp
  if (getUp.rising) {
    risen(made, seconds)
    return getUp.rising
  }
  // Stirred out of its rest, what kept it down may be gone: it tries again from its plain wait.
  if ((ragdoll._status & RAGDOLL_STATUS.rested) === 0) {
    getUp.rested = 0
    getUp.failed = 0
    return false
  }
  if (keptDown(ragdoll) || ragdoll.mode !== 'active' || made.demoted) {
    getUp.rested = 0
    return false
  }
  // Made again where it rests, it is drawn from its next frame: its wait goes on from there.
  if (!made.drew) return false
  getUp.rested += seconds
  if (getUp.rested >= waitOf(ragdoll)) rise(made)
  return true
}
