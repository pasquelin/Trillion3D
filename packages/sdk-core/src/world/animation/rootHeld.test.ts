// What plays on a page is held by its root: a mixer a page plays and forgets plays on while its
// model is in a scene, and a scene let go — a closed world's — takes its mixers with it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { animation } from './family.ts'
import { advanceMixers, Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { collectUntil } from '../../runtime/collect.fixture.ts'

const ramp = () =>
  animation.clip('ramp', 4, [animation.numberTrack('.renderOrder', [0, 4], [0, 40])])

test('a mixer played and forgotten plays on while its model is in a scene the page holds', async () => {
  const scene = new Object3D()
  const model = new Object3D()
  scene.add(model)
  new Mixer(model).play(ramp())
  // Collections run between its play and the frame: the model holds it.
  await collectUntil(() => false, 3)
  assert.equal(advanceMixers(scene, 1), true, 'it still moves')
  assert.equal(model.renderOrder, 10)
})

test("a closed world's scene let go takes the mixers playing on it with it", async () => {
  const mixer = (() => {
    const scene = new Object3D()
    const model = new Object3D()
    scene.add(model)
    const playing = new Mixer(model)
    playing.play(ramp())
    advanceMixers(scene, 1)
    return new WeakRef(playing)
  })()
  assert.ok(await collectUntil(() => !mixer.deref()), 'no list of the page keeps it')
  assert.equal(advanceMixers(new Object3D(), 1), false, 'and none is walked')
})
