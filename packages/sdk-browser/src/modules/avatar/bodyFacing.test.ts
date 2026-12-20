// The character's body turns to face what `bodyFacing` asks, at most `bodyTurnSpeed` a second, and
// says it as `bodyYaw` (`characterFacing.ts`): the walk asked, never the slide along a wall.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import type { CharacterBody } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { createCharacterCameraControls } from './characterControls.ts'
import { fixtureSurface } from '../../camera/controls/controls.fixture.ts'

/** A body against a wall across −Z: whatever it is asked, it slides along +X at 3 m/s while asked
 *  to walk, and stands still when asked nothing. */
function wallBody(): CharacterBody {
  const feet = new Float64Array(3),
    velocity = new Float64Array(3)
  return {
    feet,
    velocity,
    onGround: true,
    mode: 'walking',
    place: (x, y, z) => void feet.set([x, y, z]),
    pressJump() {},
    advance(_delta, input) {
      velocity[0] = input.wishX || input.wishZ ? 3 : 0
      return feet
    },
  }
}

const round = (v: number) => Math.round(v * 1e9) / 1e9 + 0

function character() {
  const controls = createCharacterCameraControls(
    new Camera('perspective'),
    fixtureSurface(400).element,
  )
  ;(controls as unknown as { physics: () => CharacterBody }).physics = wallBody
  return controls
}

test('asked into a wall that slides it sideways, the body faces the wall; asked nothing, it keeps its way', () => {
  const controls = character()
  assert.equal(controls.bodyFacing, 'wish')
  controls.bodyTurnSpeed = 0
  controls.input = { right: -1 }
  controls.update(1 / 60)
  assert.equal(round(controls.bodyYaw), round(Math.PI / 2), 'faces the walk asked, left')
  controls.input = { forward: 1 }
  controls.update(1 / 60)
  assert.equal(controls.velocity[0], 3, 'the wall slides it along +X')
  assert.equal(round(controls.bodyYaw), 0, 'faces the wall, not the slide')
  controls.input = {}
  controls.update(1 / 60)
  assert.equal(round(controls.bodyYaw), 0, 'asked nothing, it keeps its way')
  controls.dispose()
})

test('the movement faces the slide, the look the head; the turn takes `bodyTurnSpeed`', () => {
  const controls = character()
  controls.bodyTurnSpeed = 0
  controls.bodyFacing = 'movement'
  controls.input = { forward: 1 }
  controls.update(1 / 60)
  assert.equal(round(controls.bodyYaw), round(-Math.PI / 2), 'faces +X, where it goes')
  controls.bodyFacing = 'look'
  controls.update(1 / 60)
  assert.equal(round(controls.bodyYaw), 0, 'faces the head’s yaw')
  controls.bodyFacing = 'wish'
  controls.bodyTurnSpeed = Math.PI
  controls.input = { right: 1 }
  controls.update(0.25)
  assert.equal(round(controls.bodyYaw), round(-Math.PI / 4), 'a quarter of a half turn a second')
  controls.update(1)
  assert.equal(round(controls.bodyYaw), round(-Math.PI / 2), 'never past its aim')
  controls.dispose()
})
