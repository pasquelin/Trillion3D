import test from 'node:test'
import assert from 'node:assert/strict'
// The site's motion retargeting, reduced: a source walk taking root motion is sought key by key
// before the update of layers, masks and root motion arrived, each pose read off its bones and
// baked into a clip of each target's own bones, which a plain mixer plays.
import { animation } from './family.ts'
import { Matrix4 } from '../math/matrix4.ts'
import { heldPose, onItsWay, pose, rig, walk } from './mixerSeek.fixture.ts'

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${what}: ${actual} ≠ ${expected}`)

test('seeks bake a root-motion walk onto two skeletons before the rich update arrived: both are posed', () => {
  onItsWay()
  const source = rig(),
    walking = source.mixer.clipAction(walk)
  walking.rootMotion = true
  const targets = [rig(['m:Root', 'm:Hips', 'm:Arm']), rig(['base', 'pelvis', 'upperarm'])],
    times = [0, 0.25, 0.5, 0.75, 1],
    turns = [[], []] as number[][],
    over: number[] = []
  const [feet, hips, arm] = source.bones
  // Seeks one after the other in one tick, each pose read at once, as the example's bake loop.
  for (const time of times) {
    walking.seek(time)
    assert.deepEqual(pose(source), heldPose(time), `the source at ${time} s, its feet held`)
    source.scene.updateMatrixWorld(true)
    // The hips over the feet, as the example reads them, and each bone's turn.
    const at = hips.getWorldPosition().sub(feet.getWorldPosition())
    over.push(at.x, at.y, at.z)
    for (const [k, { quaternion: q }] of [hips, arm].entries()) turns[k].push(q.x, q.y, q.z, q.w)
  }
  const expected = heldPose(0.5),
    rest = pose(rig())
  for (const target of targets) {
    const [, tHips, tArm] = target.bones
    const baked = animation.clip('baked', 1, [
      animation.vectorTrack(`${tHips.name}.position`, times, over),
      animation.quaternionTrack(`${tHips.name}.quaternion`, times, turns[0]),
      animation.quaternionTrack(`${tArm.name}.quaternion`, times, turns[1]),
    ])
    target.mixer.play(baked)
    target.mixer.update(0.5)
    const posed = pose(target)
    posed.forEach((x, n) => close(x, expected[n], `${tHips.name}'s skeleton, number ${n}`))
    assert.notDeepEqual(posed, rest, 'not the rest')
    // Its skin bends: the hips' palette is no more the identity of the bind pose.
    target.scene.updateMatrixWorld(true)
    const palette = target.skeleton.palette(new Matrix4().elements, new Float32Array(36))
    assert.notDeepEqual([...palette.slice(12, 24)], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0])
  }
  assert.equal(walking.playingNow, false, 'the source stopped all along')
})
