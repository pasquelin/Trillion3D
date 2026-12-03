import test from 'node:test'
import assert from 'node:assert/strict'
// The mixers' update of layers, masks, fades, listeners and root motion is not in the CDN core.
// The first call that will need it fetches it at once; an update that runs before it arrived moves
// the clocks and the fades and logs what they passed, a seek a layer waits on is logged too, and
// the first rich update walks the log: the pose lands where a world that had it all along stands.
// This file installs it itself, late, on purpose: each test leans on the one before.
import { animation } from './family.ts'
import { Mixer, advanceMixers, richUpdate, type Action } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { lateAndLoadedOf, onItsWay } from './mixerSeek.fixture.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'

test('the first call that will need the rich update fetches it, before any update', () => {
  let fetched = 0
  richUpdate.fetch = () => fetched++
  const mixer = new Mixer(new Object3D()),
    still = animation.clip('still', 1, [])
  const asks: [string, (action: Action) => void][] = [
    ['a layer above the base', (action) => (action.layer = 1)],
    ['a fade', (action) => action.fadeIn(0.5)],
    ['a play of an action with bones', (action) => ((action.bones = ['arm']), action.play())],
    ['a montage', () => mixer.playMontage(still)],
    ['root motion taken, nothing played', (action) => (action.rootMotion = true)],
    ['a mask of bones, nothing played', (action) => (action.bones = ['arm'])],
    ['a mask of tracks, nothing played', (action) => (action.trackWeights = [1])],
  ]
  for (const [what, ask] of asks) {
    richUpdate.asked = false
    ask(mixer.clipAction(still, { instance: what }))
    assert.equal(richUpdate.asked, true, what)
  }
  assert.equal(fetched, asks.length, 'each asked once')
  mixer.clipAction(still).fadeIn(0.5)
  assert.equal(fetched, asks.length, 'asked already: not fetched again')
  richUpdate.fetch = null
})

/** A world: four nodes, and the clips moving their x. `run` tells an event at 0.15 s. */
function world() {
  const root = new Object3D(),
    nodes = ['a', 'b', 'c', 'd'].map((name) => {
      const node = new Object3D()
      node.name = name
      root.add(node)
      return node
    })
  const ramp = (name: string, node: string, from: number, to: number) =>
    animation.clip(name, 1, [animation.numberTrack(`${node}.position.x`, [0, 1], [from, to])], {
      events: [{ time: 0.15, name }],
    })
  const mixer = new Mixer(root),
    told: string[] = []
  const [walk, run, wave, lean, nod] = [
    ramp('walk', 'a', 0, 40),
    ramp('run', 'a', 100, 140),
    ramp('wave', 'b', 0, 10),
    ramp('lean', 'c', 0, 20),
    ramp('nod', 'd', 0, 30),
  ].map((clip) => mixer.clipAction(clip))
  run.onEvent = (name) => told.push(name)
  /** What the page writes ahead of frame `f`'s update. */
  const page = (f: number) => {
    if (f === 0) walk.play()
    if (f === 1) {
      walk.crossFadeTo(run, 0.5)
      nod.play()
    }
    if (f === 2) {
      wave.layer = 1
      wave.play()
      lean.seek(0.5)
      nod.stop()
    }
    if (f === 3) {
      walk.time = 0.2
      walk.timeScale = 2
      run.weight = 0.8
      nod.play()
      wave.fadeOut(1)
    }
  }
  const pose = () => nodes.map((node) => node.position.x)
  return { mixer, page, pose, told }
}

test('three frames late, the pose lands where a world that had the update stands', () => {
  const late = world(),
    poses: number[][] = []
  for (let f = 0; f < 6; f++) {
    // The family arrives ahead of frame 4: frames 1 to 3 asked it and waited.
    if (f === 4) installRich()
    late.page(f)
    late.mixer.update(0.1)
    if (f >= 4) poses.push(late.pose())
  }
  const loaded = world()
  for (let f = 0; f < 6; f++) {
    loaded.page(f)
    loaded.mixer.update(0.1)
    if (f < 4) continue
    const at = poses[f - 4]
    loaded.pose().forEach((x, n) => near(at[n], x, `node ${'abcd'[n]} after frame ${f}`))
  }
  assert.deepEqual(late.told, loaded.told, 'the events told, each once')
  assert.deepEqual(late.told, ['run'])
})

test('a seek of an idle world before the update arrived asks a frame, and is posed once it has', () => {
  // A page whose family is still on its way.
  onItsWay()
  const scene = new Object3D(),
    root = new Object3D(),
    asked: Object3D[] = []
  scene.add(root)
  root._link = {
    pose: (node: Object3D) => asked.push(node),
    content: () => {},
    structure: () => {},
  } as unknown as typeof root._link
  const ramp = animation.clip('ramp', 1, [animation.numberTrack('.renderOrder', [0, 1], [8, 40])])
  const action = new Mixer(root).clipAction(ramp)
  action.layer = 1
  // The layer written asks one of its own; at the time it stands at, no write of its time asks the
  // frame: the seek alone does.
  asked.length = 0
  action.seek(0)
  assert.deepEqual(asked, [root], 'a frame asked, though nothing plays')
  assert.equal(root.renderOrder, 0, 'nothing written without it')
  installRich()
  assert.equal(advanceMixers(scene, 0.1), false, 'the frame poses it, and asks no more')
  assert.equal(root.renderOrder, 8, 'the seek posed')
  assert.equal(action.playingNow, false)
})

test('each seek kept is posed again with the actions it posed alone', () => {
  onItsWay()
  const root = new Object3D(),
    mixer = new Mixer(root),
    ramp = (name: string, from: number) =>
      animation.clip(name, 1, [animation.numberTrack('.renderOrder', [0, 1], [from, from + 10])])
  const [low, high] = [ramp('low', 0), ramp('high', 100)].map((clip) =>
    Object.assign(mixer.clipAction(clip), { layer: 1 }),
  )
  low.seek(0.5)
  high.seek(0.5)
  installRich()
  mixer.update(0)
  assert.equal(root.renderOrder, 105, 'the last seek alone, not its layer shared with the first')
})

test("an action's clock moved while the rich update is on its way outlives what asked for that update: a fade in ended, the clock goes on from where it stands, which that update alone walks", () => {
  const ramp = animation.clip('ramp', 1, [animation.numberTrack('a.position.x', [0, 1], [0, 1])])
  const make = () => {
    const root = new Object3D(),
      node = Object.assign(new Object3D(), { name: 'a' })
    root.add(node)
    return { node, mixer: new Mixer(root) }
  }
  type Ramp = ReturnType<typeof make>
  const steps = [
    ({ mixer }: Ramp) => void mixer.clipAction(ramp).fadeIn(0.25),
    // The fade in ends on the fifth update; the rich update arrives ahead of the eighth.
    ...Array.from(
      { length: 8 },
      () =>
        ({ mixer }: Ramp) =>
          void mixer.update(0.05),
    ),
  ]
  const { late, loaded } = lateAndLoadedOf(make, ({ node }) => node.position.x, steps, 8)
  near(late[5], 0.25, 'in whole at 0.25 s')
  near(late[6], 0.3, 'on from the clock it moved, not from the time it stood at')
  near(late, loaded, 'each update')
})
