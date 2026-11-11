import test from 'node:test'
import assert from 'node:assert/strict'
// Root motion: the root bone's move taken out of the pose, given to the page or to the root.
import { animation } from './family.ts'
import { Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'

// The update of layers, masks, fades, events and root motion, as its family installs it.
installRich()

const close = (actual: number, expected: number, what = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what} ${actual} ≠ ${expected}`)

/** A model root, an armature scaled by `scale` under it, a `hips` bone under that. */
function rig(scale = 1) {
  const root = new Object3D(),
    armature = new Object3D(),
    hips = new Object3D()
  hips.name = 'hips'
  armature.scale.set(scale, scale, scale)
  root.add(armature)
  armature.add(hips)
  const mixer = new Mixer(root)
  mixer.rootBone = 'hips'
  return { root, hips, mixer }
}

/** A walk of one second carrying the hips from z 0 to z 2, swaying x by a bump at the middle. */
const walk = animation.clip('walk', 1, [
  animation.vectorTrack('hips.position', [0, 0.5, 1], [0, 1, 0, 0.5, 1, 1, 0, 1, 2]),
])

/** The components of a quarter turn about y. */
const quarter = Math.SQRT1_2

test("the root bone's move is taken out of the pose and given to the mixer", () => {
  const { hips, mixer } = rig()
  const action = mixer.play(walk)
  action.rootMotion = true
  mixer.update(0.25)
  // Locked at its first key, the hips stand still; the move is the clip's from 0 to 0.25.
  assert.deepEqual([hips.position.x, hips.position.y, hips.position.z], [0, 1, 0])
  const { position } = mixer.rootMotion
  close(position.x, 0.25)
  close(position.z, 0.5)
  mixer.update(0.5)
  close(mixer.rootMotion.position.x, 0, 'out to the bump and back')
  close(mixer.rootMotion.position.z, 1)
})

test('a move across the lap seam is the end of one lap then the start of the next', () => {
  const { root, mixer } = rig()
  mixer.play(walk).rootMotion = true
  mixer.applyRootMotion = true
  mixer.update(0.75)
  mixer.update(0.5)
  // 1.25 s walked: two metres a lap, the bump's x gone out and half back.
  close(root.position.z, 2.5, 'z')
  close(root.position.x, 0.25, 'x')
})

test('a bone turned at its first key moves along its own forward, not turned again', () => {
  const { mixer } = rig()
  const turned = [0, quarter, 0, quarter]
  const forward = animation.clip('forward', 1, [
    animation.vectorTrack('hips.position', [0, 1], [0, 0, 0, 0, 0, 1]),
    animation.quaternionTrack('hips.quaternion', [0, 1], [...turned, ...turned]),
  ])
  mixer.play(forward).rootMotion = true
  mixer.update(0.5)
  close(mixer.rootMotion.position.z, 0.5)
  close(mixer.rootMotion.quaternion.w, 1)
})

test('a turn of the clip turns the root that applies it, and the moves after it', () => {
  const { root, mixer } = rig()
  const turnThenStep = animation.clip('turn then step', 2, [
    animation.vectorTrack('hips.position', [0, 1, 2], [0, 0, 0, 0, 0, 0, 1, 0, 0]),
    animation.quaternionTrack(
      'hips.quaternion',
      [0, 1, 2],
      [0, 0, 0, 1, 0, quarter, 0, quarter, 0, quarter, 0, quarter],
    ),
  ])
  mixer.play(turnThenStep).rootMotion = true
  mixer.applyRootMotion = true
  mixer.update(1)
  close(root.quaternion.y, quarter, 'the root turned a quarter')
  close(root.quaternion.w, quarter)
  // The clip then steps along its x, which the bone turned a quarter faces: the bone's own +z.
  mixer.update(1)
  close(mixer.rootMotion.position.z, 1, 'the step, seen from the bone that turned')
  close(root.position.x, 1, "the step, in the root's parent, the root turned")
})

test('stretches of one update compose: a lap that turned turns the laps after it', () => {
  const { mixer } = rig()
  const turnWhileStepping = animation.clip('turn while stepping', 1, [
    animation.vectorTrack('hips.position', [0, 1], [0, 0, 0, 0, 0, 1]),
    animation.quaternionTrack('hips.quaternion', [0, 1], [0, 0, 0, 1, 0, quarter, 0, quarter]),
  ])
  mixer.play(turnWhileStepping).rootMotion = true
  mixer.update(2)
  // The second lap's step, along the bone's +z, faces +x once the first lap turned it.
  close(mixer.rootMotion.position.x, 1, 'x')
  close(mixer.rootMotion.position.z, 1, 'z')
  close(Math.abs(mixer.rootMotion.quaternion.y), 1, 'a half turn')
})

test('the move is read in the frame of the root, through the nodes above the bone', () => {
  const { mixer } = rig(0.01)
  mixer.play(walk).rootMotion = true
  mixer.update(1)
  close(mixer.rootMotion.position.z, 0.02)
})

test("the actions' moves blend by their weights, topped up by no move", () => {
  const { mixer } = rig()
  const action = mixer.play(walk)
  action.rootMotion = true
  action.weight = 0.5
  mixer.update(1)
  close(mixer.rootMotion.position.z, 1)
  action.rootMotion = false
  mixer.update(0.5)
  close(mixer.rootMotion.position.z, 0, 'no root motion asked, none given')
})

test('a mixer naming no root bone takes none, and leaves the pose as the clip has it', () => {
  const { hips, mixer } = rig()
  mixer.rootBone = null
  mixer.play(walk).rootMotion = true
  mixer.update(0.5)
  close(hips.position.z, 1)
  close(mixer.rootMotion.position.z, 0)
})

test("a listener that seeks during an update finds that update's root motion published and kept: what its clock passed is told once it ended, as Unreal dispatches its notifies, and a seek leaves the root motion as it stands", () => {
  const { root, mixer } = rig()
  const cued = animation.clip('cued walk', 1, walk.tracks, { events: [{ time: 0.1, name: 'cue' }] })
  const action = Object.assign(mixer.play(cued), { rootMotion: true })
  mixer.applyRootMotion = true
  const heard: number[] = []
  action.onEvent = () => {
    heard.push(mixer.rootMotion.position.z)
    action.seek(action.time)
  }
  mixer.update(0.25)
  assert.equal(heard.length, 1, 'told once')
  close(heard[0], 0.5, 'the update ended: its move published')
  close(mixer.rootMotion.position.z, 0.5, 'the seek took none and left it')
  close(root.position.z, 0.5, 'the root moved by it')
})
