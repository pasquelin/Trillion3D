// Every avatar let go of gives its arm's sweep back to the physics (`CharacterSource.unprobe`), its
// ignore set freed for the next: unpossessed, replaced, lost with its body, by a `kind` written, by
// the controls disposed — and one respawned from `onUnpossessed` too.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { handWorld, linked, respawning } from './controlsHand.fixture.ts'
import { told } from './avatarTold.fixture.ts'

test('each avatar let go of gives its arm’s sweep back, however it is let go', () => {
  const unprobed: Object3D[] = []
  const { controls, frame } = handWorld('orbit', { unprobe: (node) => void unprobed.push(node) })
  const heard: string[] = []
  const [a, b, c, d] = ['A', 'B', 'C', 'D'].map((name) => told(heard, name))
  controls.possess(a)
  controls.possess(b)
  controls.unpossess()
  assert.deepEqual(unprobed, [a.body, b.body], 'replaced, unpossessed')
  const scene = linked()
  scene.add(c.body)
  controls.possess(c)
  frame()
  scene.remove(c.body)
  frame()
  assert.deepEqual(unprobed.at(-1), c.body, 'lost with its body')
  controls.possess(d)
  controls.kind = 'fly'
  assert.deepEqual(unprobed.at(-1), d.body, 'a kind written')
  // A respawn from `onUnpossessed`: the avatar before given back, then the one respawned on dispose.
  const { spawn, made } = respawning(scene, (avatar) => controls.possess(avatar), heard)
  controls.possess(spawn())
  controls.unpossess()
  assert.deepEqual(unprobed.at(-1), made[0].body, 'the one before the respawn')
  controls.dispose()
  assert.deepEqual(unprobed.at(-1), made[1].body, 'the respawned one, on dispose')
  assert.equal(unprobed.length, 6)
})
