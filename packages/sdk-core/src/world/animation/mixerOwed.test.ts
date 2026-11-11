import test from 'node:test'
import assert from 'node:assert/strict'
// While the mixers' update of layers, masks and root motion is on its way (`mixerRich.ts`), the
// clocks move and each update logs what they passed for it (`Mixer._log`): once it arrived it walks
// them update by update — events, root motion, then the ends —, as Unreal takes a tick's root
// motion and notifies in that tick, so a write of an action's time or a stop drops none of it. A
// mixer that asks none of it reads none of it.
import { animation } from './family.ts'
import { Mixer, advanceMixers, richUpdate, type Action } from './mixer.ts'
import { installRich } from './mixerRich.ts'
import { Blends } from './blend.ts'
import { Object3D } from '../object/object3d.ts'
import { heldWalk, onItsWay, rig } from './mixerSeek.fixture.ts'

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

/** A root in a scene, its bone `Root` slid along x a metre a second by a one-second clip that also
 *  counts the root's `renderOrder` up to 100 and tells `early` at 0.2 s and `step` at 0.9 s, its
 *  action taking root motion and the mixer moving the root by it; what its listeners told. The
 *  rich update on its way (`late`) or there. */
function slide(late: boolean) {
  if (late) onItsWay()
  else installRich()
  const scene = new Object3D(),
    root = new Object3D(),
    mixer = new Mixer(root),
    told: string[] = []
  scene.add(root)
  root.add(Object.assign(new Object3D(), { name: 'Root' }))
  mixer.rootBone = 'Root'
  mixer.applyRootMotion = true
  const tracks = [
    animation.vectorTrack('Root.position', [0, 1], [0, 0, 0, 1, 0, 0]),
    animation.numberTrack('.renderOrder', [0, 1], [0, 100]),
  ]
  const events = [
      { time: 0.2, name: 'early' },
      { time: 0.9, name: 'step' },
    ],
    clip = animation.clip('slide', 1, tracks, { events }),
    action = Object.assign(mixer.clipAction(clip), { rootMotion: true })
  action.onEvent = (name) => told.push(name)
  return { scene, root, mixer, clip, action, told }
}
type Slide = ReturnType<typeof slide>

/** `steps` played on a slide whose rich update arrives ahead of the last step, then on one that
 *  had it all along: the root's x and `renderOrder`, the action's time and what was told, each. */
function lateAndLoaded(steps: ((s: Slide) => void)[]) {
  return [true, false].map((late) => {
    const s = slide(late)
    steps.forEach((step, at) => {
      if (late && at === steps.length - 1) installRich()
      step(s)
    })
    return { x: s.root.position.x, order: s.root.renderOrder, time: s.action.time, told: s.told }
  })
}

/** Each of `late` and `loaded`'s numbers the same. */
function same(late: { [k: string]: unknown }, loaded: { [k: string]: unknown }, what: string) {
  for (const key of ['x', 'order', 'time'])
    close(late[key] as number, loaded[key] as number, `${what}: ${key}`)
}

test("a 'once' action's end is told once the rich update arrived, after the events of the stretch that took it there, and a stop by its listener drops no move", () => {
  const [late, loaded] = lateAndLoaded([
    (s) => {
      s.action.loop = 'once'
      s.action.onFinished = (action) => {
        s.told.push('finished')
        action.stop()
      }
      s.action.play()
    },
    (s) => void s.mixer.update(0.6),
    (s) => void s.mixer.update(0.6),
    (s) => {
      const logged = s.mixer._log?.length
      s.mixer.clipAction(s.clip, { instance: 'idle' }).seek(0.5)
      assert.equal(s.mixer._log?.length, logged, 'a seek logs nothing')
    },
    (s) => void s.mixer.update(0.1),
  ])
  assert.deepEqual(loaded.told, ['early', 'step', 'finished'])
  assert.deepEqual(late.told, loaded.told, 'in that order')
  close(loaded.x, 1, 'the clip slid to its end')
  same(late, loaded, 'its move landed, though stopped')
})

/** A montage of the slide in the base layer, in at once. */
const montage = (s: Slide) => void s.mixer.playMontage(s.clip, { layer: 0, blendIn: 0 })

test('a stretch owed lands though a seek, a seek kept, a write of the time, a stop, stopAll, a fade out ending or a montage played again cut the clock before the rich update arrived', () => {
  const play = (s: Slide) => void s.action.play()
  const cuts: [string, (s: Slide) => void, (s: Slide) => void][] = [
    ['a seek', play, (s) => void s.action.seek(0.2)],
    [
      'a seek kept under a layer',
      play,
      (s) => {
        const over = s.mixer.clipAction(s.clip, { instance: 'over' })
        Object.assign(over, { layer: 1, weight: 0 }).seek(0.5)
      },
    ],
    ['a time written', play, (s) => void (s.action.time = 0.2)],
    ['a stop', play, (s) => void s.action.stop()],
    ['stopAll', play, (s) => s.mixer.stopAll()],
    [
      'a fade out ended',
      play,
      (s) => {
        s.action.fadeOut(0.05)
        s.mixer.update(0.1)
      },
    ],
    ['a montage played again', montage, montage],
  ]
  for (const [what, start, cut] of cuts) {
    const [late, loaded] = lateAndLoaded([
      start,
      (s) => void s.mixer.update(0.3),
      (s) => void s.mixer.update(0.3),
      cut,
      (s) => void advanceMixers(s.scene, 0.1),
    ])
    assert.ok(loaded.x > 0.5, `${what}: the slide moved the root`)
    same(late, loaded, what)
  }
})

test('the updates logged are walked in the order their clocks walked them, a seek between them; a listener that stops an action as they are walked leaves nothing logged', () => {
  const [late, loaded] = lateAndLoaded([
    (s) => void s.action.play(),
    (s) => void s.mixer.update(0.5),
    (s) => void s.action.seek(0.6),
    (s) => void s.mixer.update(0.35),
    (s) => void s.mixer.update(0),
  ])
  assert.deepEqual(loaded.told, ['early', 'step'])
  assert.deepEqual(late.told, loaded.told)
  const s = slide(true),
    other = s.mixer.clipAction(s.clip, { instance: 'other' })
  s.action.onEvent = (name) => void (name === 'step' && other.stop())
  s.action.play()
  other.play()
  s.mixer.update(0.5)
  s.mixer.update(0.5)
  installRich()
  s.mixer.update(0)
  assert.deepEqual([s.mixer._log, s.mixer._pending], [undefined, false], 'nothing left logged')
})

test('a montage played again goes on blending out from where its clock stands', () => {
  const [late, loaded] = lateAndLoaded([
    montage,
    (s) => void s.mixer.update(0.3),
    (s) => void s.mixer.update(0.3),
    montage,
    (s) => void s.action.seek(0),
  ])
  close(loaded.order, 30, 'half of each')
  close(late.order, loaded.order, 'the earlier instance at 0.6 s')
})

/** Counts each read of `fields` of `action` from now on. */
function readsOf(action: Action, fields: readonly ('_fade' | '_fadeRate')[]) {
  const reads: Record<string, number> = {}
  for (const field of fields) {
    let value = action[field]
    reads[field] = 0
    Object.defineProperty(action, field, {
      get() {
        reads[field]++
        return value
      },
      set(written: number) {
        value = written
      },
    })
  }
  return reads
}

test('a mixer that asks no layer, mask or root motion never takes the path written while the rich update is on its way: no fetch, no blend, none of its fields read', () => {
  onItsWay()
  let fetched = 0,
    blended = 0
  richUpdate.fetch = () => fetched++
  const write = Blends.prototype.write
  Blends.prototype.write = function (this: Blends) {
    blended++
    return write.call(this)
  }
  try {
    const { mixer } = rig(),
      action = mixer.play(heldWalk)
    // Its first update binds the tracks through the blend; each after writes straight.
    mixer.update(1 / 60)
    blended = 0
    const reads = readsOf(action, ['_fade', '_fadeRate'])
    for (let f = 0; f < 100; f++) mixer.update(1 / 60)
    assert.deepEqual(reads, { _fade: 0, _fadeRate: 0 }, 'one flag of the mixer read')
    action.seek(0.5)
    mixer.evaluate(0.25)
    assert.equal(
      blended,
      0,
      'its lone action written straight, each update, a seek and an evaluate',
    )
    assert.equal(fetched, 0, 'nothing fetched')
    assert.equal(richUpdate.asked, false, 'nothing asked')
    assert.equal(mixer._seeks, undefined, 'no seek kept')
    // A fade ended, the rich update there, it is back on the plain update.
    installRich()
    action.stop().fadeIn(0.05)
    mixer.update(0.1)
    blended = reads._fade = reads._fadeRate = 0
    for (let f = 0; f < 100; f++) mixer.update(1 / 60)
    assert.deepEqual([blended, reads], [0, { _fade: 0, _fadeRate: 0 }], 'plain again')
  } finally {
    Blends.prototype.write = write
    richUpdate.fetch = null
  }
})
