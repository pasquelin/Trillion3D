import test from 'node:test'
import assert from 'node:assert/strict'
// A world's frame moves its playing sequences by its own step, before its clips: an animation
// track's clip time is posed by the mixer in the same frame, on the world's fixed step too.
import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { animation } from '../../../../../sdk-core/src/world/animation/family.ts'
import { createSequence } from '../../../../../sdk-core/src/world/sequence/sequenceTracks.ts'
import type { SequenceMixer } from '../../../../../sdk-core/src/world/sequence/sequenceTypes.ts'
import { createWorldFrames } from './frames.ts'

test('a frame moves the sequences under its scene by its step, before the clips pose', (t) => {
  t.mock.method(performance, 'now', () => 1000)
  const frames = createWorldFrames(undefined, 1000, 100)
  const scene = new Object3D(),
    arm = new Object3D()
  arm.name = 'arm'
  scene.add(arm)
  const slide = animation.clip('slide', 4, [
    animation.numberTrack('arm.position.x', [0, 4], [0, 40]),
  ])
  // The mixer of the engine today, one action a clip: the track's layer is an extra field it keeps.
  const mixer = animation.createMixer(scene) as unknown as SequenceMixer
  const sequence = createSequence(scene, {
    end: 4,
    tracks: [{ kind: 'animation', mixer, sections: [{ clip: slide, start: 0, end: 4 }] }],
  })
  sequence.play()
  assert.equal(frames.step(null, scene), true, 'a playing sequence asks for the next frame')
  assert.equal(sequence.time, 0, 'the first frame spans nothing')
  frames.step(null, scene)
  assert.ok(Math.abs(sequence.time - 0.1) < 1e-12, 'the world fixed step moved the head')
  assert.ok(Math.abs(arm.position.x - 1) < 1e-9, 'its clip posed in the same frame')
  sequence.pause()
  frames.step(null, scene)
  assert.ok(Math.abs(sequence.time - 0.1) < 1e-12, 'paused, its head stays')
  assert.ok(Math.abs(arm.position.x - 1) < 1e-9, 'and its pose with it')
})
