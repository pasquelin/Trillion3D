import test from 'node:test'
import assert from 'node:assert/strict'
// A seek poses its clip now, the update of layers, masks and root motion there or on its way
// (`mixerRich.ts`, not in the CDN core): while it is on its way the core writes the same pose as
// it — root motion's bone held at its clip's first key, a fade weighed, an additive blend added —,
// and keeps for it only what a layer or a mask asks. A mixer that asks none of it pays nothing.
import { advanceMixers, type Action } from './mixer.ts'
import { installRich } from './mixerRich.ts'
import {
  heldPose,
  heldWalk,
  lateAndLoaded,
  onItsWay,
  pose,
  rig,
  walk,
  type Rig,
} from './mixerSeek.fixture.ts'

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

/** The action of the walk on `rig`, taking root motion. */
const walking = ({ mixer }: Rig) => Object.assign(mixer.clipAction(walk), { rootMotion: true })

test('a seek of a stopped root-motion action poses its bones in the same call, its feet held, before the rich update arrived as after', () => {
  const { late, loaded } = lateAndLoaded([
    (r) => {
      const action = walking(r).seek(0.3)
      assert.equal(action.playingNow, false, 'stopped still')
    },
  ])
  assert.deepEqual(late[0], heldPose(0.3), 'the walk at 0.3 s, its feet at their first key')
  assert.notDeepEqual(late[0], pose(rig()), 'not the rest')
  assert.deepEqual(late, loaded, 'as the rich update poses it')
  const free = lateAndLoaded([
    (r) => {
      walking(r).play()
      r.mixer.clipAction(walk, { instance: 'free' }).seek(0.5)
    },
  ])
  assert.notDeepEqual(free.late[0].slice(0, 3), [0, 0, 0], 'one taking none carries the feet')
  assert.deepEqual(free.late, free.loaded)
})

test('a playing root-motion action is posed by a seek, an evaluate and the updates made while the rich update is on its way; the move owed lands with it', () => {
  const roots: number[][] = []
  const { late, loaded } = lateAndLoaded(
    [
      (r) => {
        r.mixer.applyRootMotion = true
        walking(r).play().seek(0.6)
      },
      (r) => void r.mixer.evaluate(0.25),
      (r) => void r.mixer.update(0.1),
      (r) => {
        r.mixer.update(0.1)
        roots.push([r.root.position.x, r.root.position.z])
      },
    ],
    3,
  )
  assert.deepEqual(late[0], heldPose(0.6), 'the seek')
  assert.deepEqual(late[1], heldPose(0.25), 'the evaluate')
  assert.deepEqual(late[2], heldPose(0.35), 'the update, its clock owed')
  assert.deepEqual(late, loaded, 'each as the rich update poses it')
  const [[lx, lz], [x, z]] = roots
  close(lx, x, 'x walked')
  close(lz, z, 'z walked')
  assert.ok(z > 0, 'the move owed played')
})

test('an action stopped while the rich update was on its way keeps the pose it stood in', () => {
  const { late, loaded } = lateAndLoaded(
    [
      (r) => void walking(r).play(),
      (r) => void r.mixer.update(0.25),
      (r) => void walking(r).stop(),
      (r) => void r.mixer.update(0.1),
    ],
    3,
  )
  assert.deepEqual(late[1], heldPose(0.25))
  assert.deepEqual(late, loaded)
})

test('a fade weighs, and an additive root-motion action adds its feet, as the rich update does', () => {
  const { late, loaded } = lateAndLoaded([
    (r) => void walking(r).fadeIn(1),
    (r) => void r.mixer.update(0.5),
    (r) => void walking(r).seek(0.3),
    (r) => {
      r.mixer.clipAction(heldWalk).play()
      Object.assign(walking(r), { blendMode: 'additive' }).seek(0.7)
    },
    // One faded out by an update is posed no more.
    (r) => {
      const out = r.mixer.clipAction(walk, { instance: 'out' }).play()
      r.mixer.update(0.2)
      out.fadeOut(0.1)
      r.mixer.update(0.1)
    },
  ])
  assert.notDeepEqual(late[2], heldPose(0.3), 'half faded in')
  assert.notDeepEqual(late[3].slice(0, 3), [0, 0, 0], 'the additive walk carries the feet')
  assert.deepEqual(late, loaded)
})

test("a write of an action's time hands the move owed to it on, at the time it stands at too: its clock goes on from the time written", () => {
  onItsWay()
  const r = rig(),
    action = walking(r).play()
  r.mixer.update(0.2)
  r.mixer.update(0.2)
  action.seek(0)
  installRich()
  r.mixer.update(0.1)
  close(action.time, 0.1, 'on from the time sought')
})

test('a seek while a layer or a mask plays waits for the rich update, and is posed once it arrived though all stopped', () => {
  const asks: [string, (r: Rig) => void][] = [
    ['a layer', (r) => Object.assign(r.mixer.clipAction(heldWalk), { layer: 1, weight: 0.5 })],
    ['a mask of bones', (r) => Object.assign(r.mixer.clipAction(heldWalk), { bones: ['Arm'] })],
    ['a mask of tracks', (r) => (r.mixer.clipAction(heldWalk).trackWeights = [1, 1, 0.5, 1, 0])],
  ]
  for (const [what, ask] of asks) {
    const steps = [
      (r: Rig) => {
        walking(r).play()
        ask(r)
        r.mixer.clipAction(heldWalk).seek(0.5)
      },
      (r: Rig) => r.mixer.stopAll(),
      (r: Rig) => void advanceMixers(r.scene, 0),
    ]
    const { late, loaded } = lateAndLoaded(steps, 2)
    assert.deepEqual(late[0], pose(rig()), `${what}: nothing written before it arrived`)
    assert.deepEqual(late[2], loaded[2], `${what}: posed once it arrived`)
    assert.notDeepEqual(late[2], late[0], what)
  }
})

test('a seek posed now while earlier ones wait is posed again after them, in order', () => {
  const { late, loaded } = lateAndLoaded(
    [
      (r) => void Object.assign(walking(r), { layer: 1 }).seek(0.5),
      (r) => void r.mixer.clipAction(heldWalk).seek(0.2),
      (r) => void r.mixer.update(0),
    ],
    2,
  )
  assert.deepEqual(late[1], heldPose(0.2), 'posed now')
  assert.deepEqual(late[2], loaded[2], 'the last seek wins')
  assert.deepEqual(late[2], heldPose(0.2))
})

test('a seek kept while a layer plays poses the other playing actions at their clocks with the move owed, which an action stopped after keeps', () => {
  const { late, loaded } = lateAndLoaded(
    [
      (r) => void walking(r).play(),
      (r) => void r.mixer.update(0.25),
      (r) => void Object.assign(r.mixer.clipAction(heldWalk), { layer: 1, weight: 0.5 }).seek(0.5),
      (r) => void walking(r).stop(),
      (r) => void r.mixer.update(0),
    ],
    4,
  )
  assert.deepEqual(late[4], loaded[4], 'the walk at 0.25 s under the layer')
})

test("a 'once' action an update took onto its end is posed no more while the rich update is on its way, nor by a seek kept or made once it arrived; its stretch is walked and its end told once it arrived", () => {
  const steps = [
    (r: Rig) => {
      Object.assign(walking(r), { loop: 'once' }).play()
      r.mixer.clipAction(heldWalk).play()
    },
    // The walk onto its end by the second update, at it exactly.
    (r: Rig) => void r.mixer.update(0.5),
    (r: Rig) => void r.mixer.update(0.5),
    (r: Rig) => void r.mixer.update(0.1),
    (r: Rig) => {
      const over = r.mixer.clipAction(heldWalk, { instance: 'over' })
      Object.assign(over, { layer: 1, weight: 0.5 }).seek(0.2)
    },
    (r: Rig) => r.mixer.stopAll(),
    (r: Rig) => void r.mixer.update(0),
  ]
  for (const arrive of [3, 4]) {
    const { late, loaded } = lateAndLoaded(steps, arrive)
    assert.deepEqual(late, loaded, `arrived ahead of step ${arrive}`)
  }
  const { late, loaded } = lateAndLoaded(steps, 6)
  assert.deepEqual(late.slice(0, 4), loaded.slice(0, 4), 'posed by the core, the walk left out')
  assert.deepEqual(late[6], loaded[6], 'the seek kept posed without the walk')
  // One sought to its end stands there, posed, until its clock moves on.
  const end = lateAndLoaded([
    (r) => void Object.assign(walking(r), { loop: 'once' }).play().seek(1),
    (r) => {
      r.mixer.update(0)
      assert.equal(walking(r).playingNow, true, 'its clock still: it plays on')
    },
    (r) => void r.mixer.update(0.1),
  ])
  assert.deepEqual(end.late[0], heldPose(1, 'once'), 'posed at its end')
  assert.deepEqual(end.late, end.loaded)
  onItsWay()
  const r = rig(),
    action = Object.assign(walking(r), { loop: 'once' as const })
  let told = 0
  action.onFinished = () => told++
  r.mixer.applyRootMotion = true
  action.play()
  r.mixer.update(0.6)
  r.mixer.update(0.6)
  assert.deepEqual([action.playingNow, told], [false, 0], 'ended on the update that took it there')
  close(action.time, 1.2, 'at the time its clock reached')
  r.mixer.update(0.1)
  assert.equal(r.root.position.z, 0, 'its move and its end wait for the rich update')
  installRich()
  r.mixer.update(0.1)
  assert.equal(told, 1, 'told once')
  close(action.time, 1.2, 'the stretch it walked onto its end, and no more')
  close(r.root.position.z, 2, 'its move landed')
})

test("a 'once' action ended while the rich update was on its way stays ended through a seek or a write of its time, its end told once", () => {
  const writes: [string, (action: Action) => void][] = [
    ['a seek', (action) => void action.seek(0.2)],
    ['a time written', (action) => void (action.time = 0.2)],
  ]
  for (const [what, write] of writes)
    for (const late of [true, false]) {
      if (late) onItsWay()
      else installRich()
      const r = rig(),
        action = Object.assign(walking(r), { loop: 'once' as const })
      let told = 0
      action.onFinished = () => told++
      action.play()
      r.mixer.update(0.6)
      r.mixer.update(0.6)
      write(action)
      installRich()
      r.mixer.update(0.1)
      const world = late ? 'before the rich update' : 'with it'
      assert.deepEqual([action.playingNow, told], [false, 1], `${what} ${world}`)
    }
})

test('a montage of the base layer blends out over its last seconds while the rich update is on its way, and once it arrived from the clock with the move owed', () => {
  const steps = [
    (r: Rig) => {
      r.mixer.clipAction(heldWalk).play()
      r.mixer.playMontage(walk, { layer: 0 })
    },
    ...Array.from({ length: 10 }, () => (r: Rig) => void r.mixer.update(0.1)),
  ]
  // Ahead of the update its blend out starts on (0.2 s left), or never.
  for (const arrive of [9, steps.length]) {
    const { late, loaded } = lateAndLoaded(steps, arrive)
    assert.deepEqual(late, loaded, `arrived ahead of step ${arrive}`)
  }
})
