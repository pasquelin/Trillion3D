import test from 'node:test'
import assert from 'node:assert/strict'
// What the updates and seeks made while the mixers' update of layers, masks and root motion is on
// its way (`mixerRich.ts`) log for it (`Mixer._log`, `mixerLog.ts`): once it arrived it walks them
// in the order they were made, update by update as it would have walked them — the fade outs' ends
// first, then each action the lowest layer first, its events then its end —, each one's root
// motion blended by the weights it had and their moves summed, as Unreal sums its ticks' root
// motion.
import { animation } from './family.ts'
import { installRich } from './mixerRich.ts'
import type { Track } from './clip.ts'
import { near } from '../../../../math/src/float/near.fixture.ts'
import {
  lateAndLoadedOf,
  logged,
  onItsWay,
  slideAction,
  slideRoot,
  type SlideRoot,
} from './mixerSeek.fixture.ts'

/** A root whose bone `Root` two one-second clips slide along x, the walk 1.5 m a second and the run
 *  4, each telling its start at 0.1 s and its end at 0.9 s, their actions taking root motion and
 *  the mixer moving the root by it; what was told. The rich update on its way (`late`) or there. */
function slides(late: boolean) {
  if (late) onItsWay()
  else installRich()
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

test("the updates logged are walked one by one once the rich update arrived: each one's root motion blended by its own weights, their moves summed, as Unreal sums its ticks", () => {
  const steps = (s: Slides) => {
    s.walk.play()
    for (let f = 0; f < 10; f++) s.mixer.update(0.1)
    s.walk.stop()
    s.run.play()
    for (let f = 0; f < 10; f++) s.mixer.update(0.1)
  }
  const late = slides(true)
  steps(late)
  assert.equal(late.root.position.x, 0, 'nothing moved before it arrived')
  const before = logged(late.mixer)
  late.run.timeScale = 0
  late.mixer.update(0.1)
  assert.equal(logged(late.mixer), before, 'an update that moves no clock logs nothing')
  late.run.timeScale = 1
  installRich()
  late.mixer.update(0)
  const loaded = slides(false)
  steps(loaded)
  near(loaded.root.position.x, 5.5, 'a world that had it all along: the walk, then the run')
  near(late.root.position.x, 5.5, 'the same, not the mean of the two')
  near(late.mixer.rootMotion.position.x, 5.5, 'the updates missed published with its own')
  assert.deepEqual(loaded.told, ['walk start', 'walk end', 'run start', 'run end'])
  assert.deepEqual(late.told, loaded.told, 'in the order the clocks passed them')
  assert.deepEqual([late.mixer._log, late.mixer._pending], [undefined, false], 'nothing left')
})

test('a fade out that ends while the rich update is on its way stops its action there, and is told once it arrived, after the events its clock passed before it', () => {
  const play = (s: Slides) => {
    s.walk.onFinished = () => s.told.push('walk finished')
    s.walk.play()
    s.mixer.update(0.5)
    s.walk.fadeOut(0.1)
    s.mixer.update(0.1)
  }
  const late = slides(true)
  play(late)
  assert.deepEqual([late.walk.playingNow, late.told], [false, []], 'stopped, nothing told yet')
  installRich()
  late.mixer.update(0)
  const loaded = slides(false)
  play(loaded)
  assert.deepEqual(loaded.told, ['walk start', 'walk finished'])
  assert.deepEqual(late.told, loaded.told, 'its end after the events')
  near(late.root.position.x, loaded.root.position.x, 'its move')
})

test("a clock that lands on a 'once' action's end ends it, told once, a lone listener of its end too; a repeat's that passes its end plays on — the rich update on its way as there", () => {
  for (const late of [true, false]) {
    const s = slides(late),
      world = late ? 'on its way' : 'there',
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
    s.mixer.update(0.5)
    s.mixer.update(0.5)
    const playing = [s.walk.playingNow, wave.playingNow, s.run.playingNow]
    assert.deepEqual(playing, [false, false, true], `at their end exactly, ${world}`)
    s.mixer.update(0.5)
    assert.equal(s.run.playingNow, true, `the repeat into its next lap, ${world}`)
    installRich()
    s.mixer.update(0)
    assert.deepEqual(ended, ['walk', 'wave'], `each told once, ${world}`)
    near(s.run.time, 1.5, `the repeat's clock, ${world}`)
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
