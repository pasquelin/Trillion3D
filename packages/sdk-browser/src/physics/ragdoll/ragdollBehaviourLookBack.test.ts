// A look let go with every reflex off (`ragdollTargets.cpp` wakeRig, `ragdollReflexes.cpp`
// reflexControl): the head turns back at its speed, then the controller leaves and the pose goes
// back to the animation — an arm the clip moves is moved by it. Realism: a person who looked
// aside and looks back goes on moving as before; nothing stays frozen where the look left it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { angleOf, centreOf, made, personJoints, STEP, tipOf } from './ragdollBehaviour.fixture.ts'
import { armsForward, deg, faceOf, n, rankOf, reader } from './ragdollBehaviourBody.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'

/** Frames it stands first, looks, turns back, then its clip swings its arms and holds them. */
const SETTLE = 30
const LOOK = 60
const BACK = Math.round(0.6 / STEP)
const SWING = 30
const HELD = 30
/** The point looked at: 60° to its right, 3 m from its eyes. */
const ASIDE = Math.PI / 3
const FAR = 3
/** How near its face before the look its face is back, rad; how near the clip's place each arm's
 *  tip is, metres — the same body never asked to look. */
const FACE_BACK = (5 * Math.PI) / 180
const ON_CLIP = 0.02

/** The clip: arms out at its sides until `from`, then swung straight ahead over `SWING` frames,
 *  eased, and held there. */
function swinging(model: LoadedModel, from: number) {
  return (frame: number) => {
    const s = Math.min(1, Math.max(0, (frame - from) / SWING))
    const turn = (s * s * (3 - 2 * s) * Math.PI) / 2
    const way = [Math.cos(turn), 0, -Math.sin(turn)]
    armsForward(model, way, way)()
  }
}

/** Every reflex 0, `'active'`, standing on its holds: looking `LOOK` frames at the point when
 *  `looks`, then not; its clip swinging its arms after. Its face's angle to its face before, at
 *  the end of `BACK`; its forearms' tips, frame by frame over `HELD`. */
async function lookedBack(looks: boolean) {
  const world = await ragdollWorld()
  const { ragdoll, model, id } = made(world, [0, 0, 0], { asset: personJoints })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.mode = 'active'
  const clip = swinging(model, SETTLE + LOOK + BACK)
  const run = reader(world, id)
  run.run(SETTLE, undefined, clip)
  const rest = faceOf(ragdoll)
  const eye = centreOf(ragdoll, rankOf(ragdoll, 'head'))
  const way = new Vector3(Math.sin(ASIDE), 0, -Math.cos(ASIDE))
  if (looks) ragdoll.lookAt(eye.add(way.multiplyScalar(FAR)))
  run.run(LOOK, undefined, clip)
  ragdoll.lookAt(null)
  run.run(BACK, undefined, clip)
  const face = angleOf(faceOf(ragdoll), rest)
  run.run(SWING, undefined, clip)
  const lowers = [rankOf(ragdoll, 'lowerArm', -1), rankOf(ragdoll, 'lowerArm', 1)]
  const tips: Vector3[][] = []
  run.run(HELD, () => tips.push(lowers.map((k) => tipOf(ragdoll, k))), clip)
  return { face, tips }
}

test('every reflex 0, a look let go: the head back on the animation within 5° in 0.6 s, then each arm follows its clip within 2 cm', async () => {
  const looked = await lookedBack(true)
  const plain = await lookedBack(false)
  assert.ok(looked.face <= FACE_BACK, `0.6 s after the look its face ${deg(looked.face)} off`)
  let most = 0
  looked.tips.forEach((tips, f) =>
    tips.forEach((tip, s) => (most = Math.max(most, tip.distanceTo(plain.tips[f][s])))),
  )
  assert.ok(most <= ON_CLIP, `a forearm's tip ${n(most)} m from where the clip holds it`)
})
