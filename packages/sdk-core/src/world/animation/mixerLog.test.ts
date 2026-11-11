import test from 'node:test'
import assert from 'node:assert/strict'
// What the updates and seeks made while the mixers' update of layers, masks and root motion is on
// its way (`mixerRich.ts`) log for it (`Mixer._log`, `mixerLog.ts`): once it arrived it walks them
// in the order they were made, update by update as it would have walked them — the fade outs' ends
// first, then each action the lowest layer first, its events then its end —, each one's root
// motion blended by the weights it had and their moves summed, as Unreal sums its ticks' root
// motion.
import { animation } from './family.ts'
import type { Track } from './clip.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'
import {
  drained,
  lateAndLoadedOf,
  logged,
  slideAction,
  slideRoot,
  type SlideRoot,
} from './mixerSeek.fixture.ts'

/** A root whose bone `Root` two one-second clips slide along x, the walk 1.5 m a second and the run
 *  4, each telling its start at 0.1 s and its end at 0.9 s, their actions taking root motion and
 *  the mixer moving the root by it; what was told. */
function slides() {
  const on = slideRoot(),
    events = (name: string) => [
      { time: 0.1, name: `${name} start` },
      { time: 0.9, name: `${name} end` },
    ]
  return {
    ...on,
    walk: slideAction(on, 'walk', 1.5, events('walk')),
    run: slideAction(on, 'run', 4, events('run')),
  }
}
type Slides = ReturnType<typeof slides>

/** The root's x and the root motion published, what was told, what is logged and whether nothing
 *  is left to the rich update (`drained`). */
const reading = (s: Slides) => ({
  x: s.root.position.x,
  motion: s.mixer.rootMotion.position.x,
  told: [...s.told],
  log: logged(s.mixer),
  drained: drained(s.mixer),
})

test("the updates logged are walked one by one once the rich update arrived: each one's root motion blended by its own weights, their moves summed, as Unreal sums its ticks", () => {
  const { late, loaded } = lateAndLoadedOf(
    slides,
    reading,
    [
      (s) => {
        s.walk.play()
        for (let f = 0; f < 10; f++) s.mixer.update(0.1)
        s.walk.stop()
        s.run.play()
        for (let f = 0; f < 10; f++) s.mixer.update(0.1)
      },
      (s) => {
        s.run.timeScale = 0
        s.mixer.update(0.1)
        s.run.timeScale = 1
      },
      (s) => void s.mixer.update(0),
    ],
    2,
  )
  assert.equal(late[0].x, 0, 'nothing moved before it arrived')
  assert.equal(late[1].log, late[0].log, 'an update that moves no clock logs nothing')
  near(loaded[2].x, 5.5, 'a world that had it all along: the walk, then the run')
  near(late[2].x, 5.5, 'the same, not the mean of the two')
  near(late[2].motion, 5.5, 'the updates missed published with its own')
  assert.deepEqual(loaded[2].told, ['walk start', 'walk end', 'run start', 'run end'])
  assert.deepEqual(late[2].told, loaded[2].told, 'in the order the clocks passed them')
  assert.ok(late[2].drained, 'nothing left')
})

test("the moves walked once the rich update arrived on a seek are the next update's to publish, as Unreal's SetPosition consumes no root motion: read after each update, they sum as in a world that had it all along", () => {
  type Summing = Slides & { sum: number }
  const update = (s: Summing) => {
    s.mixer.update(0.1)
    s.sum += s.mixer.rootMotion.position.x
  }
  const { late, loaded } = lateAndLoadedOf(
    (): Summing => ({ ...slides(), sum: 0 }),
    (s) => [s.sum, s.root.position.x],
    [(s) => void s.walk.play(), update, update, update, (s) => void s.walk.seek(0.5), update],
    4,
  )
  near(loaded[5], [0.6, 0.6], 'four updates of 0.15 m')
  near(late[5], loaded[5], 'the three missed published by the update after the seek')
})

test('a fade out that ends while the rich update is on its way stops its action there, and is told once it arrived, after the events its clock passed before it', () => {
  const { late, loaded } = lateAndLoadedOf(
    slides,
    (s) => ({ ...reading(s), playing: s.walk.playingNow }),
    [
      (s) => {
        s.walk.onFinished = () => s.told.push('walk finished')
        s.walk.play()
        s.mixer.update(0.5)
        s.walk.fadeOut(0.1)
        s.mixer.update(0.1)
      },
      (s) => void s.mixer.update(0),
    ],
    1,
  )
  assert.deepEqual([late[0].playing, late[0].told], [false, []], 'stopped, nothing told yet')
  assert.deepEqual(loaded[1].told, ['walk start', 'walk finished'])
  assert.deepEqual(late[1].told, loaded[1].told, 'its end after the events')
  near(late[1].x, loaded[1].x, 'its move')
})

test("a clock that lands on a 'once' action's end ends it, told once, a lone listener of its end too; a repeat's that passes its end plays on — the rich update on its way as there", () => {
  const ending = () => {
    const s = slides(),
      ended: string[] = [],
      wave = s.mixer.clipAction(
        animation.clip('wave', 1, [animation.numberTrack('.renderOrder', [0, 1], [0, 10])]),
      )
    for (const action of [s.walk, wave]) {
      action.loop = 'once'
      action.onFinished = () => ended.push(action.clip.name)
      action.play()
    }
    s.run.play()
    return { ...s, wave, ended }
  }
  const { late, loaded } = lateAndLoadedOf(
    ending,
    (s) => ({
      playing: [s.walk.playingNow, s.wave.playingNow, s.run.playingNow],
      ended: [...s.ended],
      time: s.run.time,
    }),
    [
      ({ mixer }) => {
        mixer.update(0.5)
        mixer.update(0.5)
      },
      ({ mixer }) => void mixer.update(0.5),
      ({ mixer }) => void mixer.update(0),
    ],
    2,
  )
  for (const [world, reads] of [
    ['on its way', late],
    ['there', loaded],
  ] as const) {
    assert.deepEqual(reads[0].playing, [false, false, true], `at their end exactly, ${world}`)
    assert.equal(reads[1].playing[2], true, `the repeat into its next lap, ${world}`)
    assert.deepEqual(reads[2].ended, ['walk', 'wave'], `each told once, ${world}`)
    near(reads[2].time, 1.5, `the repeat's clock, ${world}`)
  }
})

/** A slide of `on` in `layer`, with `tracks` more, telling its event at 0.2 s, its name, with the
 *  root's `renderOrder` as it stands then. */
function telling(on: SlideRoot, name: string, layer: number, ...tracks: Track[]) {
  const action = slideAction(on, name, 1, [{ time: 0.2, name }], ...tracks)
  action.layer = layer
  action.onEvent = (event) => on.told.push(`${event} at ${on.root.renderOrder}`)
  return action
}

test("an event of an update made before a seek is told before that seek's pose, as the update told it before the seek was made", () => {
  const order = animation.numberTrack('.renderOrder', [0, 1], [100, 110])
  const { late, loaded } = lateAndLoadedOf(
    () => {
      const on = slideRoot()
      return { on, walk: telling(on, 'walk', 0), over: telling(on, 'over', 1, order) }
    },
    ({ on }) => [...on.told, on.root.renderOrder],
    [
      (w) => void w.walk.play(),
      (w) => void w.on.mixer.update(0.3),
      (w) => void w.over.seek(0.5),
      (w) => void w.on.mixer.update(0),
    ],
    3,
  )
  assert.deepEqual(loaded[3], ['walk at 0', 105])
  assert.deepEqual(
    late[3],
    loaded[3],
    'the seek a layer waited on posed after the update before it',
  )
})

test("an update's fade outs' ends are told first, then each action's events the lowest layer first, as the rich update tells them", () => {
  const { late, loaded } = lateAndLoadedOf(
    () => {
      const on = slideRoot(),
        over = telling(on, 'over', 1),
        walk = telling(on, 'walk', 0),
        out = telling(on, 'out', 1)
      out.onFinished = () => on.told.push('out finished')
      return { on, actions: [over, walk, out] }
    },
    ({ on }) => [...on.told],
    [
      ({ actions }) => {
        for (const action of actions) action.play()
        actions[2].fadeOut(0.1)
      },
      ({ on }) => void on.mixer.update(0.3),
      ({ on }) => void on.mixer.update(0),
    ],
    2,
  )
  assert.deepEqual(loaded[2], ['out finished', 'walk at 0', 'over at 0'])
  assert.deepEqual(late[2], loaded[2], 'once it arrived')
})

test('a stretch logged is walked as its action and its mixer stood when it was logged: listeners set, root motion, its bone and its move of the root turned off later change none of it', () => {
  const blink = animation.clip('blink', 1, [animation.numberTrack('.renderOrder', [0, 1], [0, 10])])
  const { late, loaded } = lateAndLoadedOf(
    () => {
      const on = slideRoot(),
        walk = slideAction(on, 'walk', 1, [{ time: 0.05, name: 'early' }]),
        wave = Object.assign(on.mixer.clipAction(blink), { loop: 'once', time: 0.95 })
      walk.onEvent = null
      wave.onLoop = () => undefined
      return { on, walk, wave }
    },
    ({ on }) => ({ told: [...on.told], x: on.root.position.x }),
    [
      ({ on, walk, wave }) => {
        walk.play()
        wave.play()
        for (let f = 0; f < 3; f++) on.mixer.update(0.4)
      },
      ({ on, walk, wave }) => {
        walk.onEvent = (name) => on.told.push(name)
        walk.onLoop = () => on.told.push('lap')
        wave.onFinished = () => on.told.push('wave finished')
        walk.rootMotion = false
        on.mixer.rootBone = null
        on.mixer.applyRootMotion = false
      },
      ({ on }) => void on.mixer.update(0),
    ],
    2,
  )
  assert.deepEqual(loaded[2].told, [], 'nothing heard before its listener was set')
  near(loaded[2].x, 1.2, 'the root moved as the updates took it, across a lap')
  assert.deepEqual(late[2].told, loaded[2].told, 'nor once it arrived')
  near(late[2].x, loaded[2].x, 'moved by the bone, the take and the flag it had')
})

test("a stretch is walked by the loop its action had: a montage of a repeat's clip that takes its action while the rich update is on its way leaves the laps it passed told", () => {
  const { late, loaded } = lateAndLoadedOf(
    () => {
      const on = slideRoot(),
        walk = slideAction(on, 'walk', 1, [{ time: 0.5, name: 'mid' }])
      walk.onLoop = () => on.told.push('lap')
      return { on, walk }
    },
    ({ on }) => [...on.told],
    [
      ({ on, walk }) => {
        walk.play()
        for (let f = 0; f < 12; f++) on.mixer.update(0.1)
      },
      ({ on, walk }) => void on.mixer.playMontage(walk.clip),
      ({ on }) => void on.mixer.update(0),
    ],
    2,
  )
  assert.deepEqual(loaded[2], ['mid', 'lap'])
  assert.deepEqual(late[2], loaded[2], 'a repeat, as it was, not the once the montage made it')
})
