// The pointer lock under `world.controls` is the canvas's, not its controller's: an avatar taken,
// another let go, another kind made keep it, and no release reaches the page, which reads one as a
// pause; the page alone lets it go — by the document, by `enabled = false`, by `dispose` —, and
// the viewer with Escape.
import test from 'node:test'
import assert from 'node:assert/strict'
import { handWorld } from './controlsHand.fixture.ts'
import { told } from './avatarTold.fixture.ts'

/** `world.controls` of the character over a canvas whose lock is let go through its document
 *  alone, each release counted (`exits`); `press()` is a press on the canvas, which asks a head
 *  for the lock. */
function lockedWorld() {
  const hand = handWorld('character')
  const owner = hand.surface.element.ownerDocument as { exitPointerLock(): void }
  const exit = owner.exitPointerLock
  let exits = 0
  owner.exitPointerLock = () => (exits++, exit())
  const press = () =>
    hand.surface.fire('pointerdown', { pointerId: 1, button: 0, clientX: 0, clientY: 0 })
  const locked = () => hand.surface.element.ownerDocument.pointerLockElement !== null
  return { ...hand, owner, press, locked, exits: () => exits }
}

test('a pointer locked under the character stays locked through a possess, another avatar, the character again and another kind, never released', () => {
  const { controls, frame, press, locked, exits } = lockedWorld()
  frame()
  press()
  assert.equal(locked(), true)
  const heard: string[] = []
  controls.possess(told(heard, 'A'))
  frame()
  controls.possess(told(heard, 'B'))
  frame()
  controls.possess('character')
  frame()
  assert.deepEqual(heard, ['A+', 'A-', 'B+', 'B-'])
  assert.deepEqual([locked(), exits()], [true, 0])
  for (const kind of ['firstPerson', 'orbit', 'character'] as const) {
    controls.kind = kind
    frame()
    assert.deepEqual([kind, locked(), exits()], [kind, true, 0])
  }
  controls.dispose()
})

test('the page alone lets the lock go: by its document, by `enabled = false`, by `dispose`', () => {
  const { controls, frame, press, locked, owner } = lockedWorld()
  frame()
  press()
  owner.exitPointerLock()
  assert.equal(locked(), false)
  press()
  controls.enabled = false
  assert.equal(locked(), false)
  press() // Disabled, the controls hear no press: none asks the lock.
  assert.equal(locked(), false)
  controls.enabled = true
  press()
  controls.possess(told([], 'A'))
  frame()
  assert.equal(locked(), true)
  controls.dispose()
  assert.equal(locked(), false)
})
