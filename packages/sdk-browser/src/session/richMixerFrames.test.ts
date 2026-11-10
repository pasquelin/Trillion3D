import test from 'node:test'
import assert from 'node:assert/strict'
// A mixer asking its update of layers, masks, fades, listeners or root motion — which the CDN
// core does not hold — makes the next frame wait for the animation graph's family, as a pool waits
// for the particles': no frame is drawn with its pose unwritten, and the family's arrival installs
// it.
import { animation } from '../../../sdk-core/src/world/animation/family.ts'
import { Mixer, richUpdate } from '../../../sdk-core/src/world/animation/mixer.ts'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { familiesArriving } from './host/families.ts'
import { frameFamilies } from './frameFamilies.ts'

test('a mixer asking the rich update makes the frame wait for its family, which installs it', async () => {
  const root = new Object3D(),
    mixer = new Mixer(root)
  const ramp = animation.clip('ramp', 1, [animation.numberTrack('.renderOrder', [0, 1], [0, 40])])
  mixer.play(ramp)
  assert.deepEqual(frameFamilies({}), [], 'a plain mixer waits for nothing')
  mixer.play(ramp).fadeOut(0.5)
  assert.deepEqual(frameFamilies({}), ['animationGraph'], 'asked by the call, before any update')
  await familiesArriving(frameFamilies({}))
  assert.equal(richUpdate.asked, false)
  assert.deepEqual(frameFamilies({}), [], 'arrived: the frame draws')
  mixer.update(0.25)
  assert.equal(root.renderOrder, 5, 'its pose written by the update installed: 10, half faded')
})
