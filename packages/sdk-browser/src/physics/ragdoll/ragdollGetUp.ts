/**
 * THE GET-UP (`Ragdoll.reflexes.getUp`), the page's reflex beside the module's
 * (`packages/physics-jolt-wasm/src/ragdollReflexes.h`, law 5): an `'active'` ragdoll the module
 * told at rest after a fall of its own waits `1 - getUp` of `GET_UP_WAIT` seconds, then rises. Its
 * model is turned about up and moved across it so that its animation's pelvis — the get-up clip of
 * the side it lies on (`getUpClips`) posed at its first frame, else the animation it has — lies
 * where its body's lies, turned by the yaw between them; its pose is drawn from its bodies there,
 * kept, and blended into the animation as `recover` blends it. The clip plays as Unreal's get-up
 * montage, over the model's own animation, and blends out into it at its end. Once the blend is
 * done and the clip has played, it is `'active'` again and tells `'gotUp'`. Nothing per frame
 * allocates.
 */
import {
  conjugateQuaternion,
  multiplyQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'
import { length2 } from '../../../../math/src/vector/vector.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  GET_UP_WAIT,
  RAGDOLL_CONTROLS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { Mixer, playingOn, type Action } from '../../../../sdk-core/src/world/animation/mixer.ts'
import { worldPoseOf } from '../bodies/bodyFrame.ts'
import type { Made } from './ragdollMade.ts'

/** A made ragdoll's get-up: the seconds it has rested, the mixer and the action of the clip it
 *  rises by, and whether it rises. */
export function createGetUp() {
  return { rested: 0, mixer: null as Mixer | null, action: null as Action | null, rising: false }
}

/** Scratch: the yaw, a turn, the parent's turn and its inverse, a vector. */
const yaw = new Float64Array(4),
  turn = new Float64Array(4),
  parentTurn = new Float64Array(4),
  inverse = new Float64Array(4),
  out = new Float64Array(3)

/** The get-up clip of `made`'s ragdoll for the side it lies on, posed at its first frame and
 *  played once, as Unreal plays a get-up montage: over the model's own animation — on the mixer
 *  playing on the model —, whole at once, blended out into it at its end. Nothing animating the
 *  model, on a mixer of its own, its last frame kept. `null` for none. */
function startClip(made: Made, faceDown: boolean) {
  const { ragdoll, getUp } = made
  const clip = faceDown ? ragdoll.getUpClips?.faceDown : ragdoll.getUpClips?.faceUp
  if (!clip) return null
  const own = playingOn(ragdoll.model, getUp.mixer)
  if (own) return own.playMontage(clip, { blendIn: 0 }).seek(0)
  getUp.mixer ??= new Mixer(ragdoll.model)
  return getUp.mixer.playMontage(clip, { blendIn: 0, blendOut: 0 }).seek(0)
}

/** Turns `made`'s model about up and moves it across up, in its parent's frame, so that its
 *  animation's pelvis (the root part) lies on its body's: by the twist about up of the turn
 *  between them. */
function placeModel(made: Made) {
  const { pose, ragdoll } = made,
    { model } = ragdoll
  const body = pose.part(0, true),
    clip = pose.part(0, false)
  multiplyQuaternion(turn, body.q, conjugateQuaternion(inverse, clip.q))
  const norm = length2(turn[1], turn[3]) || 1
  yaw.set([0, turn[1] / norm, 0, turn[3] / norm])
  const [ox, oy, oz] = worldPoseOf(model).position
  rotateByQuaternion(out, yaw, clip.p[0] - ox, clip.p[1] - oy, clip.p[2] - oz)
  const mx = body.p[0] - ox - out[0],
    mz = body.p[2] - oz - out[2]
  let scale = { x: 1, y: 1, z: 1 }
  parentTurn.set([0, 0, 0, 1])
  if (model.parent) {
    const parent = worldPoseOf(model.parent)
    parentTurn.set(parent.quaternion)
    scale = parent.scale
  }
  // A turn about up in the world is P⁻¹·yaw·P on the local turn; a move, P⁻¹·move over the scale.
  conjugateQuaternion(inverse, parentTurn)
  multiplyQuaternion(turn, yaw, parentTurn)
  multiplyQuaternion(turn, inverse, turn)
  multiplyQuaternion(turn, turn, model.quaternion.elements)
  rotateByQuaternion(out, inverse, mx, 0, mz)
  const { x, y, z } = model.position
  model.position.set(x + out[0] / scale.x, y + out[1] / scale.y, z + out[2] / scale.z)
  model.quaternion.set(turn[0], turn[1], turn[2], turn[3])
}

/** `made`'s ragdoll rises: its model placed onto its body, its pose drawn there and kept, blended
 *  into the animation from now on. */
function rise(made: Made) {
  const { ragdoll, pose, getUp } = made
  getUp.rested = 0
  getUp.action = startClip(made, (ragdoll._status & RAGDOLL_STATUS.faceDown) !== 0)
  pose.read()
  placeModel(made)
  pose.read()
  pose.draw(made.weights, false)
  pose.snap()
  ragdoll.mode = 'animated'
  made.recovery.left = made.recovery.total = RAGDOLL_CONTROLS.recover.default
  getUp.rising = true
}

/** `made`'s ragdoll rising: up once its blend is done and its clip played, `'active'` again; let
 *  go of when the page set another mode meanwhile. */
function risen(made: Made) {
  const { ragdoll, getUp } = made
  if (ragdoll.mode === 'animated' && (made.recovery.left > 0 || getUp.action?.playingNow)) return
  getUp.rising = false
  if (ragdoll.mode !== 'animated') return void getUp.action?.stop()
  getUp.action = null
  ragdoll.mode = 'active'
  ragdoll._emit('gotUp')
}

/** `made`'s get-up this frame, `seconds` on: the rest it waits, its rise, its end; whether it waits
 *  or rises. */
export function getUpFrame(made: Made, seconds: number) {
  const { ragdoll, getUp } = made
  if (getUp.rising) {
    risen(made)
    return getUp.rising
  }
  const reflex = ragdoll.reflexes.getUp
  const rested = (ragdoll._status & RAGDOLL_STATUS.rested) !== 0
  if (!rested || reflex <= 0 || ragdoll.mode !== 'active' || made.demoted || !made.drew) {
    getUp.rested = 0
    return false
  }
  getUp.rested += seconds
  if (getUp.rested >= (1 - reflex) * GET_UP_WAIT) rise(made)
  return true
}
