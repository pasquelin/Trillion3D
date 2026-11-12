import test from 'node:test'
import assert from 'node:assert/strict'
// The log a mixer keeps while the mixers' update of layers, masks and root motion is on its way
// (`Mixer._log`, `mixerLog.ts`): each update its own group, so the walk once it arrived tells and
// moves update by update — two actions' events in the order their updates passed them, a root take
// of partial weight, several takes, each in the layer it had —; past 256 groups each folds into
// the last, and past 4096 records an action's stretches join, so the log stays bounded and nothing
// is told twice; a seek of the actions the seek before posed replaces it, and one that left the
// mixer is posed no more. What keeps the mixer off the plain update (`Mixer._pending`) ends with
// what that update alone plays.
import { installRich } from './mixerRich.ts'
import { animation } from './family.ts'
import type { Action } from './mixer.ts'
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
  type SlideRoot,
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

test('past 256 groups a log left waiting folds each update into the last: 100,000 updates whose weight changes each one keep at most 256, and once the rich update arrived each event is told once, in order', () => {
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

/** 10,000 updates of 1/60 s of the action `make` makes on a slide root, `before` each, the rich
 *  update on its way then arriving, and in a world that had it all along: the most records the log
 *  held, and what was told in each, once it arrived. */
function tenThousand(make: (on: SlideRoot) => Action, before: (action: Action) => void) {
  let most = 0
  const { late, loaded } = lateAndLoadedOf(
    () => {
      const on = slideRoot()
      return { on, action: make(on) }
    },
    ({ on }) => ({ told: on.told.length, drained: drained(on.mixer) }),
    [
      ({ action }) => void action.play(),
      ({ on, action }) => {
        for (let f = 0; f < 10_000; f++) {
          before(action)
          on.mixer.update(1 / 60)
          most = Math.max(most, logged(on.mixer))
        }
      },
      ({ on }) => void on.mixer.update(0),
    ],
    2,
  )
  assert.ok(most <= 4096, `at most 4096 records: ${most}`)
  assert.equal(loaded[2].told, 10_000, 'told each update where it was there all along')
  assert.ok(late[2].told > 0 && late[2].told <= loaded[2].told, `never twice: ${late[2].told}`)
  assert.ok(late[2].drained, 'walked once it arrived')
}

test("past 4096 records an action's stretches at one layer join: a clock set back to its start before each of 10,000 updates keeps the log bounded, and once the rich update arrived its event is told no more often than where it was there all along", () => {
  tenThousand(
    (on) => slideAction(on, 'walk', 1, [{ time: 0, name: 'start' }]),
    (action) => void (action.time = 0),
  )
})

test("past 4096 records a 'once' action's ends join: one played again to its end by each of 10,000 updates keeps the log bounded, and once the rich update arrived its end is told no more often than where it was there all along", () => {
  const blink = animation.clip('blink', 0.01, [
    animation.numberTrack('.renderOrder', [0, 1], [0, 1]),
  ])
  tenThousand(
    (on) => {
      const action = Object.assign(on.mixer.clipAction(blink), { loop: 'once' as const })
      action.onFinished = () => on.told.push('blinked')
      return action
    },
    (action) => void action.play(),
  )
})

test("past 4096 records a stretch joins its action's stretch that went the same way over both, never turned: a clock set back past where the update before it started, before each of 10,000 updates, keeps the log bounded, and once the rich update arrived its event is told", () => {
  onItsWay()
  const on = slideRoot(),
    action = slideAction(on, 'walk', 1, [{ time: 0.5, name: 'mid' }]).play()
  let most = 0
  for (let f = 0; f < 10_000; f++) {
    // Each update starts 0.02 s before the one before it started, and moves 1/60 s forward.
    action.time = 200 - f * 0.02
    on.mixer.update(1 / 60)
    most = Math.max(most, logged(on.mixer))
  }
  assert.ok(most <= 4096, `at most 4096 records: ${most}`)
  installRich()
  on.mixer.update(0)
  // Once the log reached 4096 records the stretches join one, from 0.02 s up to 123.28 s: each of
  // its 123 laps tells its event, none lost however far back its clock was set.
  assert.ok(
    on.told.length >= 123,
    `its event told each lap its late stretches spanned: ${on.told.length}`,
  )
  assert.ok(drained(on.mixer), 'walked once it arrived')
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
