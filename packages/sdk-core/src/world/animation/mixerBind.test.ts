// A track naming a node its mixer's root does not hold — a clip carrying a bone its model lacks —
// is looked up by name once, then again only once the scene's names or parents changed
// (`objectEdits`): no split of its path nor walk of the skeleton at each update.
import test from 'node:test'
import assert from 'node:assert/strict'
import { animation } from './family.ts'
import { Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'

const UPDATES = 60,
  STEP = 1 / 60

test('a track whose node the root lacks is looked up once, again only once a node was added or renamed, and binds then', () => {
  const root = new Object3D(),
    arm = new Object3D(),
    other = new Object3D()
  arm.name = 'arm'
  other.name = 'elsewhere'
  root.add(arm)
  const clip = animation.clip('reach', 1, [
    animation.numberTrack('arm.position.x', [0, 1], [0, 1]),
    animation.numberTrack('hand.position.x', [0, 1], [0, 2]),
  ])
  const mixer = new Mixer(root)
  mixer.clipAction(clip).play()
  let lookups = 0
  const find = root.getObjectByName.bind(root)
  root.getObjectByName = (name) => {
    lookups++
    return find(name)
  }
  mixer.update(STEP)
  const first = lookups
  assert.ok(first >= 1, 'looked up at the first update')
  for (let f = 1; f < UPDATES; f++) mixer.update(STEP)
  assert.equal(lookups, first, `no lookup over ${UPDATES - 1} more updates`)
  // A node added elsewhere: the missing one looked up once more, still missing.
  arm.add(other)
  mixer.update(STEP)
  mixer.update(STEP)
  assert.equal(lookups, first + 1, 'once after a node was added')
  // A node renamed to the track's: found, bound, written.
  other.name = 'hand'
  mixer.update(STEP)
  assert.equal(lookups, first + 2, 'once after a node was renamed')
  assert.ok(other.position.x > 0, 'bound: the node renamed moves')
  mixer.update(STEP)
  assert.equal(lookups, first + 2, 'bound, never looked up again')
})
