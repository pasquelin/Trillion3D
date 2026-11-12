// The character's input given by the game (`world.controls.input`), read in place of the keys.
import '../../../camera/pawn/pawnFamily.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixtureDrag } from '../../../camera/controls/controls.fixture.ts'
import { onFloor } from './controlsOnFloor.fixture.ts'

/** The body's horizontal velocity, rounded to the millimetre per second. */
const walk = (controls: ReturnType<typeof onFloor>['controls']) =>
  [controls.velocity.x, controls.velocity.z].map((v) => Math.round(v * 1000) / 1000 + 0)

test('`input` walks the body in place of the keys: a stick along the head, a wish along the world', () => {
  const { surface, controls, live } = onFloor()
  controls.input = { forward: 0.5 }
  surface.key('keydown', { code: 'KeyW' })
  live(0.5)
  assert.deepEqual(walk(controls), [0, -3], 'half a stick ahead: half the walk, W unheard')
  controls.input = { wishX: 1 }
  live(0.5)
  assert.deepEqual(walk(controls), [6, 0], 'along the world’s x, whatever the head')
  controls.input = { forward: 1, right: 1, wishX: 1 }
  live(0.5)
  const [x, z] = walk(controls)
  assert.ok(Math.abs(Math.hypot(x, z) - 6) < 1e-3, `cut to the walk speed: ${x}, ${z}`)
  // The head turned a quarter to the left: ahead is −x.
  controls.lookSpeed = Math.PI / 200
  fixtureDrag(surface, -100, 0)
  controls.input = { forward: 1 }
  live(0.5)
  assert.deepEqual(walk(controls), [-6, 0])
  controls.input = null
  live(0.5)
  assert.deepEqual(walk(controls), [-6, 0], 'the keys again: W held walks ahead')
  controls.dispose()
})

test('`input.jump` jumps as it goes from false to true, once a press; Space is unheard meanwhile', () => {
  const { surface, controls, live } = onFloor()
  let jumps = 0
  controls.onJump = () => jumps++
  const input = { jump: false }
  controls.input = input
  surface.key('keydown', { code: 'Space' })
  live(0.2)
  assert.equal(jumps, 0, 'Space does not jump while the game gives the input')
  surface.key('keyup', { code: 'Space' })
  input.jump = true // written in place: read at the next update
  live(2)
  assert.equal(jumps, 1, 'held through the landing: one jump')
  input.jump = false
  live(0.1)
  input.jump = true
  live(0.1)
  assert.equal(jumps, 2, 'pressed again')
  controls.dispose()
})

test('setting an `input` that asks for anything wakes a still world, one that asks nothing does not', () => {
  const { controls, live, redraws } = onFloor()
  live(1)
  const still = redraws()
  controls.input = { forward: 0, jump: false }
  assert.equal(redraws(), still)
  controls.input = { forward: 1 }
  assert.equal(redraws(), still + 1)
  controls.dispose()
})
