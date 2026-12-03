// A page's callback that `world.controls` calls and that throws — an avatar's `drive`, a vehicle's, the
// character's `onLand` —: reported (`diagnostic.error` in a world, `controlsReport.test.ts`), the
// step, the release or the dispose that called it going on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { CharacterSettings } from '../../../../../sdk-core/src/collision/characterSettings.ts'
import type { AvatarInput } from '../../../modules/avatar/index.ts'
import { floorPhysics } from '../characterSource.fixture.ts'
import { handWorld, linked } from './controlsHand.fixture.ts'

/** The floor fixture's bodies, told `onLand` and `onJump` once as they first stand on the floor. */
function landing() {
  const floor = floorPhysics()
  return {
    body() {
      const make = floor.body()!
      return (settings: CharacterSettings) => {
        const body = make(settings),
          { advance } = body
        let landed = false
        body.advance = (delta, input, events) => {
          const feet = advance(delta, input, events)
          if (body.onGround && !landed) {
            landed = true
            events?.onLand?.(1)
            events?.onJump?.()
          }
          return feet
        }
        return body
      }
    },
  }
}

test('what an avatar’s `drive` throws is reported: its release on dispose, on a body lost, goes on', () => {
  const { controls, frame, surface, reported } = handWorld()
  const thrown = new Error('the drone is torn down')
  let gone = false
  const drone = {
    body: new Object3D(),
    drive(input: Readonly<AvatarInput>) {
      if (gone && !input.forward) throw thrown
    },
  }
  controls.possess(drone)
  controls.input = { forward: 1 }
  frame()
  gone = true
  // The page tears its drone down, then the world: the dispose lets go of the drone, released.
  controls.dispose()
  assert.deepEqual([surface.listeners(), controls.avatar, reported], [0, null, [thrown]])
  // Lost with its body: released once, the controls given back, no frame after hears it.
  const lost = handWorld()
  const scene = linked()
  scene.add(drone.body)
  lost.controls.possess(drone)
  lost.controls.input = { forward: 1 }
  lost.frame()
  scene.remove(drone.body)
  lost.frame()
  lost.frame()
  assert.deepEqual([lost.controls.kind, lost.reported], ['orbit', [thrown]])
  lost.controls.dispose()
})

test('what the page’s vehicle `drive` throws is reported: the vehicle controls’ dispose goes on', () => {
  const { controls, surface, reported } = handWorld()
  const thrown = new Error('the car is gone'),
    heard: number[] = []
  const car = {
    drive(input: { throttle: number }) {
      heard.push(input.throttle)
      if (heard.length > 2) throw thrown
    },
  }
  controls.vehicle = car
  controls.kind = 'vehicle'
  surface.key('keydown', { code: 'KeyW', key: 'w' })
  // Set again, the same vehicle is driven on as it was: nothing released, nothing sent again.
  controls.vehicle = car
  assert.deepEqual(heard, [0, 1])
  controls.dispose()
  assert.deepEqual([heard, reported, surface.listeners()], [[0, 1, 0], [thrown], 0])
})

test('what the character’s `onLand` and `onJump` throw is reported: the character goes on', () => {
  const { controls, frame, reported } = handWorld('character', landing())
  const landed = new Error('the page’s landing'),
    jumped = new Error('the page’s jump')
  controls.onLand = () => {
    throw landed
  }
  controls.onJump = () => {
    throw jumped
  }
  for (let i = 0; i < 120; i++) frame()
  assert.deepEqual([reported, controls.onGround], [[landed, jumped], true])
  controls.dispose()
})

test('what a vehicle avatar’s `drive` throws is reported: its release on dispose goes on', () => {
  const { controls, frame, surface, reported } = handWorld()
  const thrown = new Error('the car is gone')
  controls.possess({
    body: new Object3D(),
    vehicle: {
      drive(input) {
        if (!input.throttle) throw thrown
      },
    },
  })
  surface.key('keydown', { code: 'KeyW', key: 'w' })
  frame()
  controls.dispose()
  assert.deepEqual([surface.listeners(), reported], [0, [thrown]])
})
