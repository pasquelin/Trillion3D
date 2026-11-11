import test from 'node:test'
import assert from 'node:assert/strict'
// The log a mixer keeps while the mixers' update of layers, masks and root motion is on its way
// (`Mixer._log`, `mixerLog.ts`): each update its own group, so the walk once it arrived tells and
// moves update by update — two actions' events in the order their updates passed them, a root take
// of partial weight, several takes, each in the layer it had —; past 256 groups they merge two by
// two, every event kept; a seek of the actions the seek before posed replaces it, and one that
// left the mixer is posed no more. What keeps the mixer off the plain update (`Mixer._pending`)
// ends with what that update alone plays.
import { installRich } from './mixerRich.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'
import {
  drained,
  groupsOf,
  heldPose,
  heldWalk,
  lateAndLoadedOf,
  logged,
  onItsWay,
  pose,
  rig,
  rootAction,
  slideAction,
  slideRoot,
  walk,
  type Rig,
} from './mixerSeek.fixture.ts'

/** The root's position and quaternion, what the root motion moved. */
const rootOf = ({ root: { position: p, quaternion: q } }: Rig) => [p.x, p.z, q.y, q.w]

/** A rig after `play`, three updates of 0.1 s, `between`, then an update of none, the rich update
 *  arriving ahead of it, and one that had it all along: the root of each at the end. */
function walked(play: (r: Rig) => void, between: (r: Rig) => void = () => {}) {
  const steps = [
    (r: Rig) => {
      r.mixer.applyRootMotion = true
      play(r)
    },
    (r: Rig) => {
      for (let f = 0; f < 3; f++) r.mixer.update(0.1)
    },
    between,
    (r: Rig) => void r.mixer.update(0),
  ]
  const { late, loaded } = lateAndLoadedOf(rig, rootOf, steps, 3)
  assert.ok(loaded[3][1] > 0, 'it walked')
  return [late[3], loaded[3]]
}

test("two actions' events are told update by update once the rich update arrived: one an update passed before the other's of the next, as the rich update tells them", () => {
  const { late, loaded } = lateAndLoadedOf(
    () => {
      const on = slideRoot()
      for (const [name, time] of [
        ['a', 0.7],
        ['b', 0.3],
      ] as const)
        Object.assign(slideAction(on, name, 0, [{ time, name }]), { rootMotion: false }).play()
      return on
    },
    ({ told }) => [...told],
    [
      ({ mixer }) => {
        mixer.update(0.4)
        mixer.update(0.4)
      },
      ({ mixer }) => void mixer.update(0),
    ],
    1,
  )
  assert.deepEqual(loaded[1], ['b', 'a'])
  assert.deepEqual(late[1], loaded[1], 'update by update, not action by action')
})

test('a root take of partial weight moves the root update by update once the rich update arrived, each move topped up by none, as the rich update moves it', () => {
  const [late, loaded] = walked(
    (r) => void Object.assign(rootAction(r, walk), { weight: 0.5 }).play(),
  )
  near(late, loaded, 'the root, turned and moved update by update')
})

test('several root takes blend update by update once the rich update arrived, as the rich update blends them', () => {
  const [late, loaded] = walked((r) => {
    for (const clip of [walk, heldWalk]) rootAction(r, clip).play()
  })
  near(late, loaded, 'the root, turned and moved update by update')
})

test('a layer changed after an update was logged leaves its root motion blended in the layer it had, as the rich update blended it', () => {
  const [late, loaded] = walked(
    (r) => {
      rootAction(r, walk).play()
      Object.assign(rootAction(r, heldWalk), { layer: 1, weight: 0.5 }).play()
    },
    (r) => void (r.mixer.clipAction(heldWalk).layer = 0),
  )
  near(late, loaded, 'blended over the base, as it was')
})

test('past 256 groups a log left waiting merges them two by two: 100,000 updates whose weight changes each one keep at most 256, and once the rich update arrived each event is told once, in order', () => {
  let most = 0
  const { late, loaded } = lateAndLoadedOf(
    () => {
      const on = slideRoot()
      return { on, walk: slideAction(on, 'walk', 1.5, [{ time: 0.5, name: 'mid' }]) }
    },
    ({ on }) => ({ told: [...on.told], records: logged(on.mixer), drained: drained(on.mixer) }),
    [
      ({ walk }) => void walk.play(),
      ({ on, walk }) => {
        for (let f = 0; f < 100_000; f++) {
          walk.weight = f % 2 ? 0.5 : 1
          on.mixer.update(1 / 60)
          most = Math.max(most, groupsOf(on.mixer))
        }
      },
      ({ on }) => void on.mixer.update(0),
    ],
    2,
  )
  assert.equal(most, 256, 'at most 256 groups')
  assert.ok(late[1].records <= 2 * 256, "each its head and one stretch: the walk's join")
  assert.equal(loaded[2].told.length, 1667, 'told once a lap')
  assert.deepEqual(late[2].told, loaded[2].told, 'each event once')
  assert.ok(late[2].drained, 'walked once it arrived')
})

test('a seek of the same actions as the seek before, a layer waiting for the rich update, replaces it: a bake of seeks keeps one', () => {
  onItsWay()
  const r = rig(),
    over = Object.assign(r.mixer.clipAction(heldWalk), { layer: 1 })
  for (let k = 0; k <= 1000; k++) over.seek(k / 1000)
  assert.equal(logged(r.mixer), 2, 'its head and the action it posed')
  installRich()
  r.mixer.update(0)
  near(pose(r), heldPose(1), 'posed at the last seek')
})

test('a seek kept for the rich update leaves an action that left the mixer since as it stands: neither posed nor set', () => {
  onItsWay()
  const r = rig(),
    over = Object.assign(r.mixer.clipAction(heldWalk), { layer: 1 })
  over.seek(0.5)
  assert.equal(logged(r.mixer), 2, 'its head and the action it posed')
  r.mixer._forget(over)
  installRich()
  r.mixer.update(0)
  assert.deepEqual([over.playingNow, over.time], [false, 0], 'as its stop left it')
})

test('a fade ended while the rich update is on its way leaves its mixer to the plain update, which rests once its clocks stand still', () => {
  onItsWay()
  const { mixer } = rig(),
    action = Object.assign(mixer.clipAction(heldWalk), { timeScale: 0 }).fadeIn(0.1)
  mixer.update(0.05)
  assert.equal(mixer._pending, true, 'its fade runs: that update alone plays it')
  mixer.update(0.05)
  assert.deepEqual([action._fade, mixer._pending], [1, false], 'in whole: nothing left to it')
  assert.equal(mixer.update(0.05), false, 'its clocks still: it asks no frame')
})
