import test from 'node:test'
import assert from 'node:assert/strict'
// The log a mixer keeps while the mixers' update of layers, masks and root motion is on its way
// (`Mixer._log`, `mixerLog.ts`) stays as long as its actions, however long it waits: an update
// that goes on from the one before folds into it, exact for events and a lone root take, as
// Unreal accumulates a montage's ticks (`FRootMotionMovementParams::Accumulate`); a seek of the
// same actions as the seek before replaces it. What keeps the mixer off the plain update
// (`Mixer._pending`) ends with what that update alone plays.
import { installRich } from './mixerRich.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'
import {
  heldPose,
  heldWalk,
  lateAndLoadedOf,
  logged,
  onItsWay,
  pose,
  rig,
  slideAction,
  slideRoot,
  walk,
  type Rig,
} from './mixerSeek.fixture.ts'

/** A slide whose walk tells `mid` at 0.5 s of each lap. */
function walking() {
  const on = slideRoot()
  return { on, walk: slideAction(on, 'walk', 1.5, [{ time: 0.5, name: 'mid' }]) }
}
type Walking = ReturnType<typeof walking>

/** The root's x, what was told and how many records the mixer logged (`logged`). */
const reading = ({ on }: Walking) => ({
  x: on.root.position.x,
  told: [...on.told],
  log: logged(on.mixer),
})

test('a mixer left waiting for the rich update keeps a log as long as its actions: each update that goes on from the one before folds into it, its events and root motion told and moved alike once it arrived', () => {
  const steps = [
    ({ walk }: Walking) => void walk.play(),
    ({ on }: Walking) => {
      for (let f = 0; f < 100_000; f++) on.mixer.update(1 / 60)
    },
    ({ on }: Walking) => void on.mixer.update(0),
  ]
  const { late, loaded } = lateAndLoadedOf(walking, reading, steps, 2)
  assert.equal(late[1].log, 2, "one update's group: its head and the walk's stretch")
  assert.equal(loaded[2].told.length, 1667, 'told once a lap')
  assert.deepEqual(late[2].told, loaded[2].told)
  near(late[2].x, loaded[2].x, 'the root walked', 1e-6)
  assert.equal(late[2].log, 0, 'walked once it arrived')
})

test('an update folds only into the one it goes on from: a time written or a weight changed between them keeps them apart', () => {
  const cuts: [string, (w: Walking) => void][] = [
    ['a time written', ({ walk }) => void (walk.time = 0.1)],
    ['a weight changed', ({ walk }) => void (walk.weight = 0.5)],
  ]
  for (const [what, cut] of cuts) {
    const steps = [
      ({ walk }: Walking) => void walk.play(),
      ({ on }: Walking) => void on.mixer.update(0.3),
      cut,
      ({ on }: Walking) => void on.mixer.update(0.3),
      ({ on }: Walking) => void on.mixer.update(0),
    ]
    const { late, loaded } = lateAndLoadedOf(walking, reading, steps, 4)
    near(late[4].x, loaded[4].x, what)
    assert.ok(loaded[4].x > 0.5, `${what}: the walk moved the root`)
  }
})

/** The walk and the held walk, each taking root motion, played on `r`, which moves its root. */
function twoTakes(r: Rig) {
  r.mixer.applyRootMotion = true
  for (const clip of [walk, heldWalk])
    Object.assign(r.mixer.clipAction(clip), { rootMotion: true }).play()
}

test('several root takes blend update by update: their updates are kept apart, so the root lands where it would have, up to a bound past which they fold', () => {
  const { late, loaded } = lateAndLoadedOf(
    rig,
    ({ root: { position: p, quaternion: q } }) => [p.x, p.z, q.y, q.w],
    [
      twoTakes,
      (r) => {
        for (let f = 0; f < 3; f++) r.mixer.update(0.1)
      },
      (r) => void r.mixer.update(0),
    ],
    2,
  )
  near(late[2], loaded[2], 'the root, turned and moved update by update')
  onItsWay()
  const r = rig()
  twoTakes(r)
  for (let f = 0; f < 2000; f++) r.mixer.update(1 / 60)
  assert.equal(logged(r.mixer), 256 * 3, '256 updates kept apart, each its head and two stretches')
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
