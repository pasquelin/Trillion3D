import test from 'node:test'
import assert from 'node:assert/strict'
// Where a move of an action's clock ends, as Unreal's `FAnimMontageInstance::Advance` steps a
// montage while it plays alone: a listener's stop ends the whole move — no lap told after it, no
// root motion taken past the stretch it stopped in —; a once action its listener plays again at
// its end plays on, told no end; a pause between two updates closes the windows its action held
// open, as Unreal ends a paused montage's notify states; a move or a seek onto a lap's seam stands
// in the lap its pose reads.
import { animation } from './family.ts'
import { Mixer } from './mixer.ts'
import { Object3D } from '../object/object3d.ts'
import { installRich } from './mixerRich.ts'
import { heard } from './mixerEvents.fixture.ts'

// The update of layers, masks, fades, events and root motion, as its family installs it.
installRich()

test("a listener's stop ends the whole move: no lap told after it, no root motion past it", () => {
  for (const seconds of [1.05, 2.5]) {
    const { mixer, action, told } = heard([{ name: 'stop', time: 0.1 }])
    action.onEvent = (name) => {
      told.push(name)
      action.stop()
    }
    action.play()
    mixer.update(seconds)
    assert.deepEqual(told, ['stop'], `${seconds} s`)
  }
  // Played backward, from the second lap's three quarters past the first lap's.
  const back = heard([{ name: 'stop', time: 0.5 }])
  back.action.onEvent = (name) => {
    back.told.push(name)
    back.action.stop()
  }
  back.action.time = 1.75
  back.action.timeScale = -1
  back.action.play()
  back.mixer.update(1.5)
  assert.deepEqual(back.told, ['stop'], 'backward')
  // A walk of one second carrying the hips from z 0 to z 2, stopped by its listener at its middle:
  // the lap it stopped in taken whole, as Unreal takes a step's root motion before its events.
  const walk = animation.clip(
    'walk',
    1,
    [animation.vectorTrack('hips.position', [0, 0.5, 1], [0, 1, 0, 0.5, 1, 1, 0, 1, 2])],
    { events: [{ name: 'stop', time: 0.5 }] },
  )
  const walked = (seconds: number) => {
    const root = new Object3D(),
      hips = new Object3D()
    hips.name = 'hips'
    root.add(hips)
    const mixer = new Mixer(root)
    mixer.rootBone = 'hips'
    const action = mixer.play(walk)
    action.rootMotion = true
    action.onEvent = () => action.stop()
    mixer.update(seconds)
    return mixer.rootMotion.position.toArray()
  }
  const lap = walked(1)
  assert.ok(Math.abs(lap[2] - 2) < 1e-9, `the lap it stopped in taken whole: ${lap[2]}`)
  assert.deepEqual(walked(2.5), lap, 'nothing after')
})

test('a once action its listener plays again at its end plays on from its start, told no end', () => {
  const { mixer, action, told } = heard([{ name: 'again', time: 1 }])
  action.loop = 'once'
  action.onEvent = (name) => {
    told.push(name)
    action.stop().play()
  }
  action.play()
  mixer.update(1.5)
  assert.deepEqual([told, action.playingNow, action.time], [['again'], true, 0])
})

test("a pause between two updates closes the windows its action held open, by its mixer's next", () => {
  const { mixer, action, told } = heard()
  action.play()
  mixer.update(0.5)
  action.playingNow = false
  mixer.update(0.1)
  assert.deepEqual([told, action._opened], [['swing', '/swing'], 0])
})

test('a move or a seek onto a seam stands in the lap its pose reads: its window held, no lap more', () => {
  // A third of a second, three of which make 1: `Math.floor(to / third)` is 3 where the pose
  // (`clipTime`) stands at the end of the lap of rank 2.
  const third = 1 / 3,
    to = 1 - Number.EPSILON / 2
  const seam = () => {
    const mixer = new Mixer(new Object3D()),
      track = animation.numberTrack('.renderOrder', [0, third], [0, 40]),
      events = [{ name: 'w', time: 0.25, duration: 1 }],
      action = mixer.clipAction(animation.clip('seam', third, [track], { events })),
      told: string[] = []
    action.onEvent = (name) => told.push(name)
    action.onEventEnd = (name) => told.push(`/${name}`)
    action.onLoop = () => told.push('loop')
    action.play()
    return { mixer, action, told }
  }
  const moved = seam()
  moved.mixer.update(to)
  assert.ok(moved.action.clipTime() > 0.25, 'its pose in the window, at the end of its lap')
  assert.deepEqual([moved.told, moved.action._opened], [['w', 'loop', 'loop'], 1], 'moved there')
  const sought = seam()
  sought.mixer.update(0.3)
  sought.action.seek(to)
  assert.deepEqual([sought.told, sought.action._opened], [['w'], 1], 'sought there')
})
