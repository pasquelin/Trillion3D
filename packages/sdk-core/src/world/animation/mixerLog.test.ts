import test from 'node:test'
import assert from 'node:assert/strict'
// What the updates made while the mixers' update of layers, masks and root motion is on its way
// (`mixerRich.ts`) log for it (`Mixer._log`): once it arrived it walks them update by update, each
// one's root motion blended by the weights it had and their moves summed, as Unreal sums its ticks'
// root motion; the ends they reached told after the events their clocks passed.
import { animation } from './family.ts'
import { Mixer } from './mixer.ts'
import { installRich } from './mixerRich.ts'
import { Object3D } from '../object/object3d.ts'
import { onItsWay } from './mixerSeek.fixture.ts'

const close = (actual: number, expected: number, what: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} ≠ ${expected}`)

/** A root whose bone `Root` two one-second clips slide along x, the walk 1.5 m a second and the run
 *  4, each telling its start at 0.1 s and its end at 0.9 s, their actions taking root motion and
 *  the mixer moving the root by it; what was told. The rich update on its way (`late`) or there. */
function slides(late: boolean) {
  if (late) onItsWay()
  else installRich()
  const root = new Object3D(),
    mixer = new Mixer(root),
    told: string[] = []
  root.add(Object.assign(new Object3D(), { name: 'Root' }))
  mixer.rootBone = 'Root'
  mixer.applyRootMotion = true
  const slide = (name: string, speed: number) => {
    const moves = animation.vectorTrack('Root.position', [0, 1], [0, 0, 0, speed, 0, 0]),
      events = [
        { time: 0.1, name: `${name} start` },
        { time: 0.9, name: `${name} end` },
      ],
      action = mixer.clipAction(animation.clip(name, 1, [moves], { events }))
    action.rootMotion = true
    action.onEvent = (event) => told.push(event)
    return action
  }
  return { root, mixer, told, walk: slide('walk', 1.5), run: slide('run', 4) }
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
  const logged = late.mixer._log?.length
  late.run.timeScale = 0
  late.mixer.update(0.1)
  assert.equal(late.mixer._log?.length, logged, 'an update that moves no clock logs nothing')
  late.run.timeScale = 1
  installRich()
  late.mixer.update(0)
  const loaded = slides(false)
  steps(loaded)
  close(loaded.root.position.x, 5.5, 'a world that had it all along: the walk, then the run')
  close(late.root.position.x, 5.5, 'the same, not the mean of the two')
  close(late.mixer.rootMotion.position.x, 5.5, 'the updates missed published with its own')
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
  close(late.root.position.x, loaded.root.position.x, 'its move')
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
    close(s.run.time, 1.5, `the repeat's clock, ${world}`)
  }
})
