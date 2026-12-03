import test from 'node:test'
import assert from 'node:assert/strict'
// Layers over the base pose (a montage's slot) and masks: the bones an action moves, a weight per
// track; a mixer that asks none of them keeps the plain update.
import { animation } from './family.ts'
import { Mixer, richUpdate } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'

// The update of layers, masks, fades, events and root motion, as its family installs it.
installRich()

const close = (actual: number, expected: number, what = '') =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what} ${actual} ≠ ${expected}`)

/** A root, a `spine` under it, an `arm` under the spine, and a `leg` beside the spine. */
function body() {
  const root = new Object3D()
  const named = (name: string, parent: Object3D) => {
    const node = new Object3D()
    node.name = name
    parent.add(node)
    return node
  }
  const spine = named('spine', root)
  return { root, spine, arm: named('arm', spine), leg: named('leg', root), mixer: new Mixer(root) }
}

/** A still clip holding each named node's x at `x`. */
const pose = (name: string, x: number, nodes = ['spine', 'arm', 'leg']) =>
  animation.clip(
    name,
    1,
    nodes.map((node) => animation.numberTrack(`${node}.position.x`, [0, 1], [x, x])),
  )

test('a layer replaces the layers under it by its weight, not as a mean with them', () => {
  const { arm, mixer } = body()
  mixer.play(pose('base', 10))
  const over = mixer.play(pose('over', 20))
  over.layer = 1
  over.weight = 1
  mixer.update(0.1)
  close(arm.position.x, 20, 'a layer at weight 1')
  over.weight = 0.25
  mixer.update(0.1)
  close(arm.position.x, 12.5, 'a quarter of the way')
  over.weight = 0
  mixer.update(0.1)
  close(arm.position.x, 10, 'the base again')
})

test("a layer's actions blend among themselves, their mean once they weigh more than one", () => {
  const { arm, mixer } = body()
  mixer.play(pose('base', 0))
  const a = mixer.play(pose('a', 10)),
    b = mixer.play(pose('b', 40))
  a.layer = b.layer = 2
  a.weight = b.weight = 0.25
  mixer.update(0.1)
  // The base by 1 − 0.5, the layer's weighted samples on top.
  close(arm.position.x, 0.5 * 0 + 0.25 * 10 + 0.25 * 40)
  a.weight = b.weight = 1
  mixer.update(0.1)
  close(arm.position.x, 25, 'their mean')
})

test('layers lie in their order whatever the order the actions were made in', () => {
  const { arm, mixer } = body()
  const top = mixer.play(pose('top', 30))
  top.layer = 2
  top.weight = 0.5
  const mid = mixer.play(pose('mid', 20))
  mid.layer = 1
  mixer.play(pose('base', 10))
  mixer.update(0.1)
  // The middle layer replaces the base, the top one halves it.
  close(arm.position.x, 25)
})

test('the bones of an action are each named node with every node under it', () => {
  const { spine, arm, leg, mixer } = body()
  mixer.play(pose('walk', 10))
  const wave = mixer.play(pose('wave', 20))
  wave.layer = 1
  wave.bones = ['spine']
  mixer.update(0.1)
  close(spine.position.x, 20, 'the named bone')
  close(arm.position.x, 20, 'a bone under it')
  close(leg.position.x, 10, 'a bone beside it keeps the base')
  wave.bones = null
  mixer.update(0.1)
  close(leg.position.x, 20, 'all bones again')
})

test('another array set to the bones is read by the next update', () => {
  const { arm, leg, mixer } = body()
  const action = mixer.play(pose('p', 5))
  action.bones = ['leg']
  mixer.update(0.1)
  assert.deepEqual([arm.position.x, leg.position.x], [0, 5])
  action.bones = ['arm']
  mixer.update(0.1)
  // The leg no action writes now keeps the pose it was given last.
  assert.deepEqual([arm.position.x, leg.position.x], [5, 5])
})

test('a weight per track takes the action on that track alone', () => {
  const { spine, arm, mixer } = body()
  mixer.play(pose('base', 0))
  const over = mixer.play(pose('over', 10))
  over.layer = 1
  over.trackWeights = [0.5, 1, 0]
  mixer.update(0.1)
  close(spine.position.x, 5)
  close(arm.position.x, 10)
})

test('track weights alone take the update that reads them', () => {
  const { spine, arm, mixer } = body()
  mixer.play(pose('p', 10)).trackWeights = [0.5, 1, 0]
  mixer.update(0.1)
  close(spine.position.x, 5, 'half of it over the rest')
  close(arm.position.x, 10)
})

test('a mask reads again when a node it names arrives under the root', () => {
  const { root, mixer } = body()
  mixer.play(pose('base', 1, ['hand']))
  const over = mixer.play(pose('over', 9, ['hand']))
  over.layer = 1
  over.bones = ['wrist']
  mixer.update(0.1)
  const wrist = new Object3D(),
    hand = new Object3D()
  wrist.name = 'wrist'
  hand.name = 'hand'
  root.add(wrist)
  wrist.add(hand)
  mixer.update(0.1)
  close(hand.position.x, 9)
})

test('a mask weighs the node a track writes, as bound, not another found by the name since', () => {
  const { root, arm, mixer } = body()
  const over = mixer.play(pose('over', 9, ['arm']))
  over.layer = 1
  over.bones = ['spine']
  mixer.update(0.1)
  close(arm.position.x, 9, 'the arm under the spine')
  // The arm the track writes renamed, another of its old name beside the spine: the binding stays.
  arm.name = 'forearm'
  const decoy = new Object3D()
  decoy.name = 'arm'
  root.add(decoy)
  arm.position.x = 0
  over.bones = ['spine']
  mixer.update(0.1)
  close(arm.position.x, 9, 'the arm it writes is still under the spine')
  assert.equal(decoy.position.x, 0, 'the other one is written by nobody')
})

test('a layer below 0, or no number, is refused by name; one from 0 up is read as set', () => {
  const action = body().mixer.clipAction(pose('p', 1))
  for (const layer of [-1, -0.5, NaN])
    assert.throws(() => (action.layer = layer), /A layer is a number from 0 up/, `${layer}`)
  assert.equal(action.layer, 0, 'a refused layer leaves the one it had')
  action.layer = 3
  assert.equal(action.layer, 3)
})

test('a property no playing action writes is left as the page set it, on either update', () => {
  for (const layer of [0, 1]) {
    const { spine, arm, mixer } = body()
    const moving = mixer.play(pose('spine only', 3, ['spine']))
    const other = mixer.play(pose('arm only', 4, ['arm']))
    moving.layer = layer
    mixer.update(0.1)
    other.stop()
    arm.position.x = 99
    mixer.update(0.1)
    assert.equal(arm.position.x, 99, `layer ${layer}`)
    close(spine.position.x, 3)
  }
})

test('a node taken off the root is let go, and one of its name added after it bound instead', () => {
  const { root, arm, mixer } = body()
  mixer.play(pose('p', 7, ['arm']))
  mixer.update(0.1)
  arm.parent!.remove(arm)
  const again = new Object3D()
  again.name = 'arm'
  root.add(again)
  arm.position.x = 0
  mixer.update(0.1)
  assert.equal(again.position.x, 7)
  assert.equal(arm.position.x, 0, 'the node let go is written no more')
})

test('a node let go among others leaves the others watched, each in turn let go too', () => {
  const { root, spine, leg, mixer } = body()
  mixer.play(pose('p', 7))
  mixer.update(0.1)
  // The arm goes first, then the leg, the last track: each is let go and bound again in turn.
  spine.remove(spine.children[0])
  mixer.update(0.1)
  root.remove(leg)
  const again = new Object3D()
  again.name = 'leg'
  root.add(again)
  mixer.update(0.1)
  assert.equal(again.position.x, 7)
})

test('a mixer whose playing actions ask only a blend keeps the plain update', () => {
  const write = richUpdate.write!
  let rich = 0
  richUpdate.write = (...args) => (rich++, write(...args))
  try {
    const { mixer } = body()
    const action = mixer.play(pose('p', 1)),
      stopped = mixer.clipAction(pose('q', 2))
    stopped.layer = 2
    action.weight = 0.5
    mixer.update(0.1)
    assert.equal(rich, 0, 'no update of the rich kind: a stopped action asks nothing')
    action.layer = 1
    mixer.update(0.1)
    assert.equal(rich, 1)
    action.layer = 0
    mixer.update(0.1)
    assert.equal(rich, 1, 'back to the plain update once nothing asks more')
  } finally {
    richUpdate.write = write
  }
})
