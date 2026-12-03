import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { lyingActive } from './ragdollGetUp.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** `ragdoll`'s parts' frames turned by the quaternion `turn` about its pelvis: a body lying so. */
function turnAboutPelvis(ragdoll: Ragdoll, turn: readonly number[]) {
  const by = new Quaternion(turn[0], turn[1], turn[2], turn[3])
  const pelvis = ragdoll.parts[0].position.clone()
  for (const { position, quaternion } of ragdoll.parts) {
    position.sub(pelvis).applyQuaternion(by).add(pelvis)
    quaternion.premultiply(by)
  }
}

/** A half turn about the body's right (`+x`), a level axis: its clip's first frame — unturned,
 *  standing — turned over along its length, head down. Its turn about up is none. */
const LEVEL_HALF_TURN = [1, 0, 0, 0] as const

test('lying a level half turn from its clip’s first frame, it rises turned by none about up: its model keeps a whole turn, never collapsed (no module)', () => {
  const { page, ragdoll, model } = lyingActive(0.1, (body) =>
    turnAboutPelvis(body, LEVEL_HALF_TURN),
  )
  page.frame()
  assert.equal(ragdoll.mode, 'animated', 'it rose')
  const turn = [...model.quaternion.elements]
  const whole = Math.hypot(turn[0], turn[1], turn[2], turn[3])
  assert.ok(
    Math.abs(whole - 1) < 1e-6,
    `its model's turn is a whole one: [${turn}], of length ${whole}`,
  )
  assert.ok(Math.abs(turn[3]) > 1 - 1e-6, `its model is turned by none about up: [${turn}]`)
})
