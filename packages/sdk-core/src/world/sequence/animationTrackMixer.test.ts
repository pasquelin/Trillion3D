import test from 'node:test'
import assert from 'node:assert/strict'
// The sequence's animation track on a real mixer: one action a section (`clipAction` by instance),
// on the track's layer over the model's own animation, held still (`timeScale` 0), its time and
// its weight written each frame; a paused sequence asks no frame, and its seek asks one.
import { animation } from '../animation/family.ts'
import { Mixer, advanceMixers, richUpdate } from '../animation/mixer.ts'
import { installRich } from '../animation/mixerRich.ts'
import { viewScene } from '../animation/mixerHold.ts'
import { advanceSequences } from '../animation/sequenceSteps.ts'
import { Object3D } from '../object/object3d.ts'
import { createSequence } from './sequenceTracks.ts'
import type { AnimationSection } from './sequenceTypes.ts'

installRich()

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

/** A scene holding a model whose `arm` its own animation holds at x 100, held still, and a wave
 *  moving that arm from 0 to 40 over four seconds. */
function model() {
  const scene = new Object3D(),
    root = new Object3D(),
    arm = new Object3D(),
    asked: Object3D[] = []
  arm.name = 'arm'
  root.add(arm)
  scene.add(root)
  root._link = {
    pose: (node: Object3D) => asked.push(node),
    content: () => {},
    structure: () => {},
  } as unknown as typeof root._link
  const mixer = new Mixer(root)
  const own = mixer.play(
    animation.clip('own', 1, [animation.numberTrack('arm.position.x', [0, 1], [100, 100])]),
  )
  own.timeScale = 0
  const wave = animation.clip('wave', 4, [animation.numberTrack('arm.position.x', [0, 4], [0, 40])])
  return { scene, arm, mixer, wave, asked }
}

test('each section plays its own still action on the track layer, its time and weight written', () => {
  const { scene, arm, mixer, wave } = model()
  const first: AnimationSection = { clip: wave, start: 0, end: 2 },
    second: AnimationSection = { clip: wave, start: 2, end: 4, startOffset: 1, easeIn: 1 }
  const sequence = createSequence(scene, {
    end: 4,
    tracks: [{ kind: 'animation', mixer, sections: [first, second] }],
  })
  const a = mixer.clipAction(wave, { instance: first }),
    b = mixer.clipAction(wave, { instance: second })
  assert.notEqual(a, b, 'one action a section, though they play one clip')
  assert.deepEqual([a.layer, a.timeScale, a.loop], [100, 0, 'once'])
  sequence.seek(1)
  advanceMixers(scene, 0.5)
  close(arm.position.x, 10, 'the first section over the own animation, held at the head')
  sequence.seek(2.5)
  mixer.update(0)
  // Half eased in, a second and a half into its clip: half of 15 over half of the own 100.
  close(b.weight, 0.5, 'its weight written')
  close(arm.position.x, 0.5 * 100 + 0.5 * 15, 'a layer over the model, by its weight')
  sequence.seek(3.5)
  mixer.update(0)
  close(arm.position.x, 25, 'eased in: the clip alone')
})

test('a paused sequence asks no frame; its seek asks one and writes the pose', () => {
  const { scene, arm, mixer, wave, asked } = model()
  const sequence = createSequence(scene, {
    end: 4,
    tracks: [{ kind: 'animation', mixer, sections: [{ clip: wave, start: 0, end: 4 }] }],
  })
  sequence.play()
  assert.equal(advanceSequences(scene, 1), true)
  advanceMixers(scene, 1)
  close(arm.position.x, 10, 'played to a second')
  sequence.pause()
  assert.equal(advanceSequences(scene, 0.5), false)
  assert.equal(advanceMixers(scene, 0.5), false, 'every clock held: no frame asked')
  asked.length = 0
  sequence.seek(3)
  assert.ok(asked.length > 0, 'the seek asks a frame')
  advanceMixers(scene, 0.5)
  close(arm.position.x, 30, 'and the pose at the head')
})

test('a sequence made again and again on one model, each disposed, leaves its mixer as it was', () => {
  const { scene, mixer, wave } = model(),
    walked = new Set<number>()
  let section: AnimationSection = { clip: wave, start: 0, end: 4 }
  for (let i = 0; i < 100; i++) {
    section = { ...section }
    const sequence = createSequence(scene, {
      end: 4,
      tracks: [{ kind: 'animation', mixer, sections: [section] }],
    })
    sequence.seek(1)
    const write = richUpdate.write!
    richUpdate.write = (on, actions, ...rest) => (
      walked.add(actions.length),
      write(on, actions, ...rest)
    )
    mixer.update(0)
    richUpdate.write = write
    sequence.dispose()
  }
  assert.deepEqual([...walked], [2], 'its own action and the one section, never more')
  const made = createSequence(scene, {
    end: 4,
    tracks: [{ kind: 'animation', mixer, sections: [section] }],
  })
  const action = mixer.clipAction(wave, { instance: section })
  made.dispose()
  assert.notEqual(mixer.clipAction(wave, { instance: section }), action, 'nor handed out again')
})

test("a model given back its own held animation as a sequence ends draws it, not the sequence's", () => {
  const { scene, arm, mixer, wave } = model()
  // A view the held pose stays within half a pixel at: the mixer may keep the pose it wrote.
  const view = { eye: [0, 0, 10], forward: [0, 0, -1], focal: 1000, near: 0.1, perspective: 1 }
  viewScene(scene, () => view)
  try {
    advanceMixers(scene, 0.1)
    advanceMixers(scene, 0.1)
    close(arm.position.x, 100, 'its own pose, written then kept')
    const sequence = createSequence(scene, {
      end: 4,
      tracks: [{ kind: 'animation', mixer, sections: [{ clip: wave, start: 0, end: 4 }] }],
    })
    sequence.seek(2)
    advanceMixers(scene, 0.1)
    close(arm.position.x, 20, "the sequence's layer over it")
    sequence.stop()
    advanceMixers(scene, 0.1)
    close(arm.position.x, 100, 'the section given back: its own pose written again')
  } finally {
    viewScene(scene, null)
  }
})
